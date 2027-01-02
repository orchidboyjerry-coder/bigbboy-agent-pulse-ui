import { eventTime, type LogSink } from "./evidenceLedger";
import type * as fs from "node:fs";
import { desktopModule } from "./desktop";

import type { App } from "obsidian";
import type { CodexJellyfishSignal } from "./codexJellyfish";
import { basenameOf, isPathProtected } from "./types";
import { getRuntimeStrings } from "./i18n";
import { cx } from "./codexI18n";
import { observe, verifiedVaultPaths, type CodexSnapshot } from "./codexRuntime";
import { kernel, plan, lineWindow, textPrefix } from "./pulseKernel";
import { extractVaultNotes, inferCommandMode } from "./codexNoteExtract";
export { extractVaultNotes, inferCommandMode };

interface TurnHead {
  current?: string;
  at: number;
  retired: string[];
  items: Map<string, string>;
  announced?: boolean;
  snapshot?: CodexSnapshot;
  completed?: Set<string>;
}

interface TrackedSessionFile {
  filePath: string;
  sessionId: string;
  offset: number;
  remainder?: Buffer;
  skipping?: boolean;
  fileKey?: string;
  boundary?: string;
  cwd: string;
  polled: number;
  lastMtimeMs: number;
  lastEmitAt: number;
  lastEmitKey: string;
  traceModel?:string;
  traceTier?:string;
  traceEffort?:string;
  traceAgent?:string;
  traceParentTurn?:string;
  traceTurn?:string;
  traceParent?:string;
  traceTrigger?:string;
}

export interface CodexWatcherStatus {
  enabled: boolean;
  sessionsDir: string;
  dirExists: boolean;
  watchedCount: number;
  lastEventAt: number;
}

const MAX_READ_BYTES = 32 * 1024;
const MAX_LINE_CHARS = 512 * 1024;
const MAX_THREAD_HEADS = 512;
const MAX_TAIL_PER_SCAN = 512 * 1024;
type LogInfo = { filePath: string; mtimeMs: number; size: number; key: string };

function normalizeSlash(p: string): string {
  return (p || "").replace(/\\/g, "/");
}

function truncateText(text: string, maxLen = 52): string {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${textPrefix(clean, maxLen - 1)}…` : clean;
}

function folderLabel(cwd: string): string {
  const clean = normalizeSlash(cwd).replace(/\/+$/, "");
  if (!clean) return "";
  const parts = clean.split("/");
  return parts[parts.length - 1] || "";
}

function matchProjectAnchor(cwd: string, vaultNotePaths: string[]): string | null {
  if (!cwd || vaultNotePaths.length === 0) return null;
  const folder = folderLabel(cwd).toLowerCase();
  if (!folder) return null;

  const projectNotes = vaultNotePaths.filter((p) => {
    const l = p.toLowerCase();
    return l.includes("projects/") || l.includes("进度快照") || l.includes("索引");
  });

  const tokens = folder.split(/[-_\s]+/).filter((t) => t.length >= 2);
  for (const pool of [projectNotes, vaultNotePaths]) {
    for (const note of pool) {
      if (note.toLowerCase().includes(folder)) return note;
    }
    for (const tok of tokens) {
      for (const note of pool) {
        if (note.toLowerCase().includes(tok)) return note;
      }
    }
  }
  return null;
}

function isProtectedHit(rawText: string, protectedPaths: string[]): boolean {
  return isPathProtected(textPrefix(rawText || "", 4096), protectedPaths);
}

export class CodexSessionWatcher {
  private app: App;
  private onSignal: (signal: CodexJellyfishSignal) => void;
  private getProtectedPaths: () => string[];
  private getLanguage: () => string;

  private enabled = false;
  private sessionsDir = "";
  private tracked = new Map<string, TrackedSessionFile>();
  private cursors = new Map<string, TrackedSessionFile>();
  // A physical cursor may be replaced on rotation. Keep the small ordering
  // record with the thread, independent of log names and byte offsets.
  private heads = new Map<string, TurnHead>();
  private head(thread: string): TurnHead {
    const head: TurnHead = this.heads.get(thread) || { at: 0, retired: [], items: new Map() };
    this.heads.delete(thread);
    this.heads.set(thread, head);
    if (this.heads.size > MAX_THREAD_HEADS) this.heads.delete(this.heads.keys().next().value!);
    return head;
  }
  private scanGeneration = 0;
  private initializedAt = 0;
  private lastDiscovery = 0;
  private recentDirs = new Set<string>();
  private scanTimer: number | null = null;
  private scanning = false;
  private lastEventAt = 0;

  constructor(
    app: App,
    onSignal: (signal: CodexJellyfishSignal) => void,
    getProtectedPaths: () => string[],
    getLanguage: () => string = () => "auto",
    private readonly ownsThread: (id: string, turnId?: string) => boolean = () => false,
    private readonly linkedNodes?: (id: string) => string[],
    private readonly trace?:LogSink,
  ) {
    this.app = app;
    this.onSignal = onSignal;
    this.getProtectedPaths = getProtectedPaths;
    this.getLanguage = getLanguage;
  }

  // Use the user's configured root before the platform's Codex home.
  public getDefaultSessionsDir(): string {
    try {
      const os = desktopModule<typeof import("node:os")>("node:os");
      const path = desktopModule<typeof import("node:path")>("node:path");
      const home = process.env.CODEX_HOME?.trim() || path.join(os.homedir(), ".codex");
      return path.join(home, "sessions");
    } catch { return ""; }
  }

  public isAvailable(): boolean {
    return !!this.sessionsDir;
  }

  public configure(enabled: boolean, customDir?: string, sharedClock = false): void {
    const path = desktopModule<typeof import("node:path")>("node:path");
    const files = desktopModule<typeof import("node:fs")>("node:fs");
    const configured = customDir?.trim() || this.getDefaultSessionsDir();
    let nextDir = "";
    try {
      if (path.isAbsolute(configured) && files.statSync(configured).isDirectory()) nextDir = configured;
    } catch { /* No local sessions. The graph and patrol run independently. */ }
    enabled = enabled && !!nextDir;
    if (this.enabled === enabled && this.sessionsDir === nextDir) return;
    const retained = this.sessionsDir === nextDir ? new Map(this.heads) : undefined;
    this.stop();
    if (retained) {
      // Keep only ordering/tombstone evidence when switching monitoring off.
      // A paused source must never present its previous task as still active.
      for (const h of retained.values()) { h.snapshot = undefined; h.completed = undefined; }
      this.heads = retained;
    }
    this.enabled = enabled;
    this.sessionsDir = nextDir;
    if (enabled && nextDir) {
      this.start(sharedClock);
    }
  }

  public monitorSnapshot(): CodexSnapshot[] {
    const rows: CodexSnapshot[] = [];
    if (!this.enabled) return rows;
    const now = Date.now();
    for (const head of this.heads.values()) {
      const r = head.snapshot;
      if (!r?.threadId || this.ownsThread(r.threadId, r.turnId)) continue;
      const stale = !r.terminal && now - r.updatedAt > 120_000;
      rows.push({
        ...r, metrics: r.metrics && { ...r.metrics },
        ...(stale ? { state: "unknown", label: cx(this.getLanguage(), "unknown") } : {}),
      });
    }
    return rows.sort((a,b) => b.updatedAt - a.updatedAt);
  }

  public getStatus(): CodexWatcherStatus {
    let exists = false;
    try {
      exists = Boolean(this.sessionsDir && desktopModule<typeof import("node:fs")>("node:fs").existsSync(this.sessionsDir));
    } catch {
      exists = false;
    }
    return {
      enabled: this.enabled,
      sessionsDir: this.sessionsDir,
      dirExists: exists,
      watchedCount: this.tracked.size + this.cursors.size,
      lastEventAt: this.lastEventAt,
    };
  }

  public tick(): Promise<void> {
    return this.discoverAndTail(false);
  }

  private start(sharedClock: boolean): void {
    void this.discoverAndTail(true);
    if (sharedClock) return;
    this.scanTimer = window.setInterval(() => {
      void this.discoverAndTail(false);
    }, 1800);
  }

  public stop(): void {
    this.enabled = false;
    this.sessionsDir = "";
    this.scanGeneration++;
    if (this.scanTimer !== null) {
      window.clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
    this.heads.clear();
    this.tracked.clear();
    this.cursors.clear();
    this.recentDirs.clear();
    this.lastDiscovery = 0;
    this.lastEventAt = 0;
    this.scanning = false;
  }

  private getVaultBasePath(): string {
    try {
      const adapter = this.app.vault.adapter as unknown as { getBasePath?: () => string };
      return typeof adapter.getBasePath === "function" ? adapter.getBasePath() : "";
    } catch {
      return "";
    }
  }

  private async collectRecentJsonl(rootDir: string, full: boolean): Promise<LogInfo[]> {
    const files = desktopModule<typeof import("node:fs")>("node:fs");
    const path = desktopModule<typeof import("node:path")>("node:path");
    const found: LogInfo[] = [];
    const seen = new Set<string>();
    const now = Date.now();
    const cutoff = now - 86400000;
    const record = async (filePath: string) => {
      if (seen.has(filePath)) return;
      seen.add(filePath);
      try {
        const st = await files.promises.stat(filePath);
        if (st.mtimeMs < cutoff || !st.isFile()) return;
        found.push({ filePath, mtimeMs: st.mtimeMs, size: st.size, key: [st.dev, st.ino, st.birthtimeMs].join(":") });
      } catch { /* file rotated */ }
    };
    const visit = async (dir: string, depth: number) => {
      if (depth > 4 || !this.enabled) return;
      let entries: fs.Dirent[];
      try { entries = await files.promises.readdir(dir, { withFileTypes: true }); }
      catch { return; }
      for (const e of entries) {
        if (!this.enabled) return;
        const f = path.join(dir, e.name);
        if (full && e.isDirectory()) await visit(f, depth + 1);
        else if (e.isFile() && e.name.toLowerCase().endsWith(".jsonl")) await record(f);
      }
    };
    if (full) await visit(rootDir, 0);
    else {
      // Official sessions use YYYY/MM/DD. Include recent custom subdirectories
      // and previously active files even if their creation date is much older.
      const day = new Date(now).toISOString().slice(0, 10).split("-");
      for (const dir of new Set([rootDir, path.join(rootDir, ...day), ...this.recentDirs])) await visit(dir, 0);
      for (const file of this.tracked.keys()) await record(file);
      for (const file of this.cursors.keys()) await record(file);
    }
    found.sort((a,b) => b.mtimeMs - a.mtimeMs);
    return found;
  }

  private async discoverAndTail(initial: boolean): Promise<void> {
    const files = desktopModule<typeof import("node:fs")>("node:fs");
    const path = desktopModule<typeof import("node:path")>("node:path");
    if (!this.enabled || !this.sessionsDir || this.scanning) return;
    const gen = this.scanGeneration;
    this.scanning = true;
    try {
      const now = Date.now();
      if (initial) this.initializedAt = now;
      const full = initial || !this.lastDiscovery || now - this.lastDiscovery > 1800000;
      const recent = await this.collectRecentJsonl(this.sessionsDir, full);
      if (!this.enabled || gen !== this.scanGeneration) return;
      if (full) {
        this.lastDiscovery = now;
        this.recentDirs = new Set(recent.slice(0, 12).map(item => path.dirname(item.filePath)));
      }
      // Keep a metadata cursor for each recently modified session. A hotter
      // stream must never permanently displace another concurrent turn.
      const names = new Set(recent.map(item => item.filePath));
      for (const [name, tr] of this.tracked) {
        if (names.has(name)) this.cursors.set(name, tr);
      }
      this.tracked.clear();
      for (const name of this.cursors.keys()) if (!names.has(name)) this.cursors.delete(name);
      const fresh = (item: LogInfo, offset: number): TrackedSessionFile => ({
        filePath: item.filePath, sessionId: path.basename(item.filePath, ".jsonl"),
        offset, fileKey: item.key, cwd: "", lastMtimeMs: item.mtimeMs,
        lastEmitAt: 0, lastEmitKey: "", polled: 0,
      });
      const pending: LogInfo[] = [];
      for (const item of recent) {
        const name = item.filePath;
        let tr = this.cursors.get(name);
        if (!tr) tr = fresh(item, initial || item.mtimeMs < this.initializedAt ? item.size : 0);
        else if (tr.fileKey !== item.key || item.size < tr.offset) tr = fresh(item, 0);
        this.cursors.set(name, tr);
        if (tr.offset !== item.size || tr.lastMtimeMs !== item.mtimeMs || (item.size && !tr.boundary)) {
          pending.push(item);
        } else if (item === recent[0]) {
          this.tracked.set(name, tr);
          this.cursors.delete(name);
        }
      }
      // Bound open calls and total bytes. Oldest-polled files go first under
      // sustained overload. Unread bytes carry over with the same line cursor.
      if (pending.length > 96) {
        pending.sort((a, b) => this.cursors.get(a.filePath)!.polled - this.cursors.get(b.filePath)!.polled);
        pending.length = 96;
      }
      let notes: string[] | undefined;
      const vaultNotes = () => notes ??= this.app.vault.getMarkdownFiles().map(f => f.path);
      let remaining = 3 * MAX_TAIL_PER_SCAN, waiting = pending.length;
      for (const item of pending) {
        if (!this.enabled || gen !== this.scanGeneration) return;
        const name = item.filePath;
        let tr = this.cursors.get(name)!;
        this.cursors.delete(name);
        this.tracked.set(name, tr);
        tr.polled = now;
        const budgetForFile = kernel().tail_budget(remaining, waiting--, MAX_TAIL_PER_SCAN);
        let fh: fs.promises.FileHandle | undefined;
        try {
          fh = await files.promises.open(name, "r");
          const signature = async (offset: number) => {
            const count = Math.min(offset, 48), buf = Buffer.alloc(count);
            const got = await fh!.read(buf, 0, count, offset - count);
            if (got.bytesRead !== count) throw Error("short read");
            return desktopModule<typeof import("node:crypto")>("node:crypto").createHash("sha256").update(buf).digest("hex");
          };
          if(!tr.boundary&&tr.offset&&this.trace&&recent.indexOf(item)<3&&now-item.mtimeMs<3600000){
            // Prime only the metadata for a session already open at startup.
            // Do not turn a historical tool, message or pending job into work.
            const length=Math.min(tr.offset,item===recent[0]?1572864:196608);
            const tail=Buffer.alloc(length);
            const got=await fh.read(tail,0,length,tr.offset-length);
            if(!this.enabled||gen!==this.scanGeneration)return;
            const end=tail.lastIndexOf(10,got.bytesRead-1)+1;
            const start=tr.offset>length?tail.indexOf(10)+1:0;
            if(end>start){
              const log=tail.subarray(start,end).toString("utf8").split(/\r?\n/);
              let quota="";
              for(const line of log){
                const prefix=line.slice(0,256);
                if(/"(?:task_started|turn_started|turn_context|session_meta|thread_settings_applied|token_usage_record)"/.test(prefix))
                  this.processLines(tr,[line],vaultNotes,true);
                if(/"token_count"/.test(prefix))quota=line;
              }
              if(quota)this.processLines(tr,[quota],vaultNotes,true);
            }
            if(got.bytesRead>end&&end)tr.remainder=Buffer.from(tail.subarray(end,got.bytesRead));
            tail.fill(0);
          }
          if (tr.boundary && tr.offset && (tr.offset===item.size&&tr.lastMtimeMs!==item.mtimeMs||(await signature(tr.offset)) !== tr.boundary)) {
            tr = fresh(item, 0); // in-place truncation followed by a larger write
            this.tracked.set(name, tr);
          }
          let budget = budgetForFile;
          while (tr.offset < item.size && budget > 0 && this.enabled && gen === this.scanGeneration) {
            const buf = Buffer.allocUnsafe(Math.min(MAX_READ_BYTES, budget, item.size - tr.offset));
            const {bytesRead} = await fh.read(buf, 0, buf.length, tr.offset);
            if (!bytesRead || !this.enabled || gen !== this.scanGeneration) break;
            const chunk = buf.subarray(0, bytesRead);
            // Only decode through a complete newline. Keep a partial UTF-8
            // character as bytes until the rest of its record arrives.
            const part = lineWindow(chunk, tr.skipping, tr.remainder?.length, MAX_LINE_CHARS * 4);
            if (part.end) {
              const segment = chunk.subarray(part.start, part.end);
              const data = tr.remainder ? Buffer.concat([tr.remainder, segment]) : segment;
              tr.remainder = undefined;
              if (data.length) this.processLines(tr, data.toString("utf8").split(/\r?\n/), vaultNotes);
            }
            tr.skipping = part.skip;
            const tail = chunk.subarray(part.end);
            if (part.skip) tr.remainder = undefined;
            else if (tail.length) tr.remainder = tr.remainder ? Buffer.concat([tr.remainder, tail]) : Buffer.from(tail);
            tr.offset += bytesRead;
            budget -= bytesRead;
            remaining -= bytesRead;
            tr.boundary = undefined;
          }
          tr.lastMtimeMs = item.mtimeMs;
          if (tr.offset) tr.boundary = await signature(tr.offset);
        } catch { /* Retry from the last consumed offset after a transient lock. */ }
        finally { if (fh) await fh.close().catch(() => {}); }
      }
    } finally {
      if (gen === this.scanGeneration) this.scanning = false;
    }
  }
  private processLines(tr: TrackedSessionFile, lines: string[], scanNotes?: () => string[], prime=false): void {
    // session_meta describes the original creator, not every future writer of the rollout.
    const suffix = tr.sessionId.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i)?.[0];
    if (suffix) tr.sessionId = suffix;
    const vaultBase = this.getVaultBasePath();
    let notes: string[] | undefined;
    const vaultNotes = scanNotes ?? (() => notes ??= this.app.vault.getMarkdownFiles().map(f => f.path));
    const protectedPaths = this.getProtectedPaths();

    for (const rawLine of lines) {
      const line = rawLine.trim();
      // Skip empty or giant base64/binary dump lines to prevent JSON.parse spikes
      if (!line || !line.startsWith("{") || line.length > MAX_LINE_CHARS) continue;
      let obj: Record<string, unknown>;
      try {
        obj = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }

      const payload = (obj.payload as Record<string, unknown> | undefined) || obj;
      const topType = String(obj.type || "").toLowerCase();
      const pType = String(payload.type || "").toLowerCase();
      if (topType === "session_meta") {
        if (typeof payload.id === "string") tr.sessionId = payload.id;
      }

      const thread = String(payload.thread_id || payload.threadId || obj.thread_id || obj.threadId || tr.sessionId);
      const head = this.head(thread);
      const item = payload.item as Record<string, unknown> | undefined;
      const ref = String(payload.call_id || payload.callId || payload.item_id || payload.itemId || item?.id || obj.item_id || "");
      const explicit = String(payload.turn_id || payload.turnId || obj.turn_id || obj.turnId || item?.turn_id || "");
      const turn = explicit || (ref && head.items.get(ref)) || undefined;
      // Read each incremental record once, before the legacy animation filter.
      // Older clients omit turn_id after a turn_context. A rewritten file has
      // a new cursor, so it never inherits the turn of its predecessor.
      if (typeof payload.cwd==="string")tr.cwd=payload.cwd;
      if(topType==="session_meta"){
        const source=payload.source as {subagent?:{thread_spawn?:Record<string,string>}};
        const spawn=source?.subagent?.thread_spawn;
        tr.traceParent=spawn?.parent_thread_id;
        tr.traceAgent=spawn?.agent_nickname||spawn?.agent_role||spawn?.agent_id;
        tr.traceParentTurn=spawn?.parent_turn_id;
      }
      if(["turn_context","task_started","turn_started"].includes(topType==="turn_context"?topType:pType)){
        if(explicit&&explicit!==tr.traceTurn){
          tr.traceTrigger=undefined;tr.traceEffort=undefined;tr.traceTurn=explicit;
        }
        const attribution=payload.turn_attribution as Record<string,unknown>|undefined;
        tr.traceTrigger=typeof attribution?.turn_trigger==="string"?attribution.turn_trigger:
          typeof payload.trigger_source==="string"?payload.trigger_source:
          typeof payload.turn_source==="string"?payload.turn_source:tr.traceTrigger;
      }
      const monitorType=pType||topType;
      const settings=payload.thread_settings as Record<string,unknown>|undefined;
      if(["turn_context","thread_settings_applied","token_usage_record","model_changed"].includes(monitorType)&&(!turn||!tr.traceTurn||tr.traceTurn===turn)){
        if(turn)tr.traceTurn=turn;
        const meta=settings??payload;
        if(typeof meta.model==="string")tr.traceModel=meta.model;
        if(typeof meta.service_tier==="string")tr.traceTier=meta.service_tier;
        const effort=meta.effort??meta.reasoning_effort;
        if(typeof effort==="string")tr.traceEffort=effort;
      }
      if(prime&&monitorType!=="token_count")continue;
      const link=!turn||!tr.traceTurn||tr.traceTurn===turn;
      const traceAt=eventTime(obj.timestamp??payload.timestamp),traceSequence=String(obj.ordinal??ref??"");
      const scope={actor:"codex",via:"codex" as const,session:thread,turn:turn||tr.traceTurn||head.current,cwd:tr.cwd,
        parentSession:tr.traceParent,parent:tr.traceParent,parentTurn:tr.traceParentTurn,agent:tr.traceAgent,
        ...(link?{model:tr.traceModel,trigger:tr.traceTrigger,effort:tr.traceEffort,tier:tr.traceTier}:{}),
        at:traceAt,seq:traceSequence,past:prime};
      if(!prime&&this.trace&&monitorType==="item_completed"&&item?.type==="UserMessage"){
        const items=Array.isArray(item.content)?item.content:[];
        for(const part of items){
          if(typeof part?.text!=="string"||!part.text.includes("$"))continue;
          for(const name of plan<string[]>("trace-skills",part.text.slice(0,65536)))
            this.trace({type:"skill_reference",name},{...scope,call:ref||undefined});
        }
      }
      const structured=monitorType!=="item_completed"&&monitorType!=="item_started"||
        /^(FileChange|CommandExecution|McpToolCall|SubAgentActivity|ImageView|Extension|ContextCompaction|WebSearch|Goal|DynamicToolCall|CollabAgentToolCall|SkillInvoked|SkillLoaded|SkillUsed|RequestUserInput|PermissionRequest|ApprovalRequest)$/i.test(String(item?.type??""));
      if(this.trace && structured && !["message","reasoning","agent_message","encrypted","user_message","agent_reasoning","additional_tools"].includes(monitorType)){
        const projection:Record<string,unknown>={...payload,type:monitorType};
        for(const field of ["encrypted_content","output","base_instructions","input_text","prompt","instructions","internal_chat_message_metadata_passthrough","user_instructions","developer_instructions","creator_user_id","creator_account_id","environment","local_image_paths"]){
          delete projection[field];
        }
        if(["custom_tool_call","function_call"].includes(monitorType)&&["exec","wait","js"].includes(String(payload.name))){
          delete projection.input;delete projection.arguments;
        }
        if(monitorType==="world_state"){
          const w=payload.state as {command_sessions?:unknown}|undefined;
          if(!w?.command_sessions)continue;
          projection.state={command_sessions:w.command_sessions};
        }
        if(prime){delete projection.info;delete projection.usage}
        this.trace(projection,{...scope,call:ref||undefined});
      }
      if(prime)continue;
      if(["turn_complete","turn_completed","task_complete","task_failed","turn_aborted"].includes(pType)&&
           (!explicit||explicit===tr.traceTurn)){tr.traceTurn=undefined;tr.traceTrigger=undefined}
      const toolOutput = pType === "function_call_output" || pType === "custom_tool_call_output";
      const outcome = /^(?:task|turn)[_/]/.test(pType)
        ? plan<"started" | "complete" | "error" | "cancelled" | "">("desktop-state", [pType,
          String(payload.status ?? (payload.error ? "failed" : "")).toLowerCase(), String(payload.reason ?? "").toLowerCase()])
        : "";
      const starts = outcome === "started";
      const finished = !!outcome && !starts;
      const id = turn || head.current;
      const owned = this.ownsThread(thread, id);
      const context = !!turn && (starts || topType === "turn_context");
      const stamp = obj.timestamp ?? payload.timestamp;
      const at = typeof stamp === "string" ? Date.parse(stamp) || 0 : 0;
      const other = !!head.current && !!id && head.current !== id;
      const closed = !!head.current && head.retired.includes(head.current);
      // Track a tool's owner even when the tool is already too old to draw.
      // An untagged output must not borrow the latest turn from its file.
      if (ref && id && !toolOutput && (explicit || !head.items.has(ref))) {
        head.items.set(ref, id);
        if (head.items.size > 96) head.items.delete(head.items.keys().next().value!);
      }
      const action = kernel().desktop_action(+(!!id && head.retired.includes(id)), +context, +other, +owned,
        +(other && owned && this.ownsThread(thread)), +(!!at && at < head.at), +finished, +closed, +!!turn, +!head.current, +toolOutput);
      if (id && (action & 1)) {
        if (other && head.current && !closed) head.retired.push(head.current);
        if (other) { head.announced = false; head.snapshot = undefined; head.completed = undefined; }
        head.current = id;
        head.at = Math.max(at, head.at);
      }
      if (id && (action & 2)) {
        head.retired.push(id);
        head.at = Math.max(at, head.at);
      }
      if (head.retired.length > 16) head.retired.shift();
      if (!(action & 4)) continue;
      if (starts && turn) {
        if (head.announced) continue;
        head.announced = true;
      }
      if (typeof payload.cwd === "string" && payload.cwd) tr.cwd = payload.cwd;
      const structuredEnd = ["exec_command_end", "patch_apply_end", "mcp_tool_call_end", "web_search_end", "collab_agent_spawn_end"].includes(pType);
      const toolCall = pType === "function_call" || pType === "custom_tool_call" || topType === "function_call";
      const approval = ["approval", "request_approval", "exec_approval_request", "apply_patch_approval_request",
        "request_permissions", "request_user_input"].includes(pType);
      const planUpdate = pType === "plan_update" || pType === "turn_plan_updated";
      const reasoning = pType === "reasoning" || pType === "agent_reasoning";
      const generating = pType === "agent_message" || (pType === "message" && payload.role === "assistant");
      if (!(starts || finished || toolCall || toolOutput || structuredEnd || approval || reasoning || generating ||
          planUpdate || pType === "token_count" || pType === "turn_diff" || pType === "error" || pType === "stream_error")) continue;

      const stampMs = at || Date.now();
      if (!head.snapshot || head.snapshot.turnId !== id) {
        head.completed = new Set();
        head.snapshot = {
          id: "desktop:" + (id || thread), threadId: thread, turnId: id,
          startedAt: starts ? stampMs : 0, updatedAt: stampMs, terminal: false,
          state: "unknown", label: cx(this.getLanguage(), "unknown"),
        };
      }
      const row = head.snapshot;
      row.updatedAt = Math.max(stampMs, row.updatedAt);
      if (starts) row.startedAt = stampMs;
      if (pType === "token_count") observe(row, "usage", payload.info);
      if (planUpdate) observe(row, "plan", payload.plan);
      if (pType === "turn_diff") observe(row, "diff", payload.unified_diff ?? payload.diff);
      if (approval) observe(row, "approval");
      if (pType === "error" || pType === "stream_error") observe(row, "error", payload.will_retry ?? payload.willRetry);
      const contextLoad = row.metrics?.contextLoad;
      let signal: CodexJellyfishSignal | null = null;
      const rt = getRuntimeStrings(this.getLanguage());
      if (starts) {
        row.state = "thinking";
        row.label = rt.watcherReasoning("Codex");
        signal = {
          state: "thinking", label: row.label, targets: [],
          contextLoad, isTest:false, ttlMs:60000,
        };
      } else if (structuredEnd || toolOutput) {
        if (ref && head.completed?.has(ref)) continue;
        if (ref) {
          head.completed?.add(ref);
          if (head.completed && head.completed.size > 128) head.completed.delete(head.completed.values().next().value!);
        }
        // Structured completion or the host's exit metadata. A filename
        // appearing in an argument or a tool response is never proof of I/O.
        const out = toolOutput ? textPrefix(String(payload.output || ""), 1024) : "";
        const exitMatch = out.match(/^(?:exit[_ ]code[:=\s]+|process exited with code )(-?\d+)(?:\s*\n|$)/i);
        const exit = typeof payload.exit_code === "number" ? payload.exit_code : exitMatch ? Number(exitMatch[1]) : undefined;
        const failed = (exit != null && exit !== 0) || payload.success === false || payload.status === "failed" || !!payload.error;
        const duration = payload.duration as {secs?:number; nanos?:number} | undefined;
        const durationMs = payload.duration_ms ?? (typeof duration?.secs === "number" && typeof duration.nanos === "number"
          ? Math.round(duration.secs * 1000 + duration.nanos / 1e6) : undefined);
        observe(row, "tool", {durationMs, failed,
          children: pType === "collab_agent_spawn_end" && !failed && payload.new_thread_id ? 1 : undefined});
        if (failed) {
          signal = {
            state: "error", targets: [], contextLoad, isTest: false, ttlMs: 15000,
            label: exit == null ? cx(this.getLanguage(), "failed") : rt.watcherExitLabel(String(exit)),
            alertReason: exit == null ? cx(this.getLanguage(), "failed") : rt.watcherExitAlert(String(exit)),
          };
        } else {
          const write = pType === "patch_apply_end" && (payload.success === true || payload.status === "completed");
          const read = pType === "exec_command_end" && exit === 0 && Array.isArray(payload.parsed_cmd ?? payload.parsed_command);
          const inputs = write && payload.changes && typeof payload.changes === "object" ? Object.keys(payload.changes) :
            read ? ((payload.parsed_cmd ?? payload.parsed_command) as {type?:string; path?:string}[])
              .filter(c => c?.type === "read").map(c => c.path) : [];
          const targets: CodexJellyfishSignal["targets"] = [];
          for (const query of verifiedVaultPaths(inputs, vaultBase, tr.cwd, q => vaultNotes().includes(q))) {
            const protectedHit = isProtectedHit(query, protectedPaths);
            targets.push({query, mode: protectedHit ? "error" : write ? "write" : "read", protectedHit});
          }
          if (targets.length) {
            const blocked = targets.some(t => t.protectedHit);
            signal = {
              state: blocked ? "error" : write ? "writing" : "reading", targets,
              label: blocked ? rt.jellyProtectedAlert : cx(this.getLanguage(), write ? "saved" : "reading"),
              protectedHit: blocked, contextLoad, isTest: false, ttlMs: 7000,
            };
          } else if (row.state === "waiting" || row.state === "command" || row.state === "reading") {
            signal = {state:"thinking", targets:[], label:cx(this.getLanguage(),"running"), contextLoad, isTest:false, ttlMs:11000};
          }
        }
      } else if (toolCall) {
        const toolName = String(payload.name || payload.tool_name || "").toLowerCase();
        const rawArgs =
          typeof payload.arguments === "string"
            ? payload.arguments
            : typeof payload.input === "string"
              ? payload.input
              : textPrefix(JSON.stringify(payload.arguments || payload.input || ""), 4096);

        const vaultHits = extractVaultNotes(rawArgs, vaultBase, vaultNotes());
        const protHit = isProtectedHit(rawArgs, protectedPaths);

        const state = /^(?:read|read_file)$/.test(toolName) ? "reading" : "command";
        const targets: CodexJellyfishSignal["targets"] = [];
        if (vaultHits.length > 0) {
          for (const note of vaultHits) {
            targets.push({
              query: note,
              mode: protHit ? "error" : "amber",
              dashed: true,
              label: basenameOf(note),
              protectedHit: protHit,
            });
          }
        } else if (tr.cwd) {
          const anchor = matchProjectAnchor(tr.cwd, vaultNotes());
          if (anchor) {
            targets.push({
              query: anchor,
              mode: protHit ? "error" : "amber",
              dashed: true,
              label: `${folderLabel(tr.cwd)} (${getRuntimeStrings(this.getLanguage()).extRepoTag})`,
              protectedHit: protHit,
            });
          }
        }

        signal = {
          state: protHit ? "error" : state,
          targets,
          contextLoad,
          label: truncateText(`${toolName || "codex"} · ${folderLabel(tr.cwd) || "Vault"}`),
          cwd: tr.cwd,
          isExternalRepo: vaultHits.length === 0,
          protectedHit: protHit,
          isTest: false,
          ttlMs: 11000,
        };
      } else if (pType === "error" || pType === "stream_error") {
        signal = {state:"error", targets:[], contextLoad, label:cx(this.getLanguage(),"failed"), isTest:false, ttlMs:15000};
      } else if (generating) {
        signal = {state:"thinking", targets:[], contextLoad, label:cx(this.getLanguage(),"generating"), isTest:false, ttlMs:11000};
      } else if (reasoning) {
        const anchor = matchProjectAnchor(tr.cwd, vaultNotes());
        signal = {
          state: "thinking",
          targets: anchor ? [{ query: anchor, mode: "amber", dashed: true, label: basenameOf(anchor) }] : [],
          contextLoad,
          label: getRuntimeStrings(this.getLanguage()).watcherReasoning(folderLabel(tr.cwd) || "Codex"),
          isTest: false,
          ttlMs: 9000,
        };
      } else if (approval) {
        signal = {
          state: "waiting",
          targets: [],
          contextLoad,
          label: getRuntimeStrings(this.getLanguage()).watcherWaitingLabel,
          alertReason: getRuntimeStrings(this.getLanguage()).watcherWaitingAlert,
          isTest: false,
          ttlMs: 60000,
        };
      } else if (finished) {
        const state = outcome === "cancelled" ? "cancelled" : outcome === "complete" ? "complete" : "error";
        signal = {
          state, terminal: true,
          targets: [],
          contextLoad,
          label: state === "complete" ? getRuntimeStrings(this.getLanguage()).watcherCompleteLabel :
            cx(this.getLanguage(), state === "cancelled" ? "cancelled" : "failed"),
          isTest: false,
          ttlMs: 5000,
        };
      }

      if (signal) {
        row.state = signal.state;
        row.label = signal.label || signal.state;
        row.terminal = finished;
      }
      this.lastEventAt = Date.now();
      if (!signal) continue;
      signal.observerName = "Codex · JSONL";
      signal.threadId = thread;
      signal.taskId = row.id;
      signal.terminal = finished;
      if (!finished && !signal.targets.length && this.linkedNodes) {
        signal.targets = this.linkedNodes(thread).map(query => ({ query, mode: "amber" as const, dashed: true }));
      }
      const key = `${thread}:${id || ""}:${signal.state}:${signal.targets.map((t) => t.query).join(",")}:${signal.label}`;
      const now = Date.now();
      if (key === tr.lastEmitKey && now - tr.lastEmitAt < 450) continue;
      tr.lastEmitKey = key;
      tr.lastEmitAt = now;
      // The operation ledger supplies verified targets. The compatibility
      // animation can still express waiting/errors, never guessed note links.
      if(this.trace){
        signal.targets=[];
        if(at && Math.abs(Date.now()-at)>30000)continue;
      }
      this.onSignal(signal);
    }
  }
}
