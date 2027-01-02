import type { LogSink,TraceData } from "./evidenceLedger";
import type * as fs from "node:fs";
import { desktopModule } from "./desktop";

import type { App } from "obsidian";
import type { CodexJellyfishSignal } from "./codexJellyfish";
import { basenameOf, isPathProtected } from "./types";
import { getRuntimeStrings } from "./i18n";
import { cx } from "./codexI18n";
import { verifiedVaultPaths, type CodexSnapshot } from "./codexRuntime";
import { kernel, plan, lineWindow, textPrefix } from "./pulseKernel";
import { extractVaultNotes, inferCommandMode } from "./codexNoteExtract";
export { extractVaultNotes, inferCommandMode };

interface TurnHead {
  current?:string; at:number; retired:string[]; items:[string,string][];
  snapshot?:CodexSnapshot;completed?:string[];
}
interface FrameResult{
  meta:{session:string;cwd?:string;running?:boolean;presenceAt?:number};
  records:TraceData[];
  frame:{thread:string;turn?:string;mode?:string;exit?:number;tool?:string;write?:boolean;paths?:string[];hint?:string};
}
interface FrameUpdate{head:TurnHead;state?:CodexJellyfishSignal["state"];mode:string;ttl:number;draw:boolean}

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
  meta?:FrameResult["meta"];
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
    const head: TurnHead = this.heads.get(thread) || { at: 0, retired: [], items: [] };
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

  // Source is the existing, read-only sessions watcher. Removed or archived
  // files leave the cursors at discovery, even if a terminal event was missed.
  public openSessions():string[] {
    if(!this.enabled)return [];
    const entries=[] as {session:string;running:boolean;at:number}[];
    for(const set of [this.tracked,this.cursors])for(const tr of set.values()){
      const m=tr.meta;
      if(m?.session)entries.push({session:m.session,running:!!m.running,at:m.presenceAt??0});
    }
    return plan<string[]>("trace-open-sessions",{entries,now:Date.now()});
  }

  public monitorSnapshot(): CodexSnapshot[] {
    const rows: CodexSnapshot[] = [];
    if (!this.enabled) return rows;
    for(const head of this.heads.values()){
      const r=head.snapshot;
      if(r?.threadId&&!this.ownsThread(r.threadId,r.turnId))rows.push(r);
    }
    return plan<CodexSnapshot[]>("trace-snapshots",{entries:rows,now:Date.now(),unknown:cx(this.getLanguage(),"unknown")});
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
        if (full && e.isDirectory() && e.name!=="archived_sessions") await visit(f, depth + 1);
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
        polled: 0,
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
          if(!tr.boundary&&tr.offset&&this.trace&&now-item.mtimeMs<3600000){
            // Prime only the metadata for a session already open at startup.
            // Do not turn a historical tool, message or pending job into work.
            const length=Math.min(tr.offset,item===recent[0]?1572864:196608);
            const tail=Buffer.alloc(length);
            const got=await fh.read(tail,0,length,tr.offset-length);
            if(!this.enabled||gen!==this.scanGeneration)return;
            const end=tail.lastIndexOf(10,got.bytesRead-1)+1;
            const start=tr.offset>length?tail.indexOf(10)+1:0;
            if(end>start){
              const text=tail.subarray(start,end).toString("utf8");
              this.processLines(tr,plan<string[]>("trace-prime",{text}),vaultNotes,true);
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
  private processLines(tr:TrackedSessionFile,lines:string[],scanNotes?:()=>string[],prime=false){
    const root=this.getVaultBasePath(),language=this.getLanguage(),rt=getRuntimeStrings(language);
    let notes:string[]|undefined;
    const files=scanNotes??(()=>notes??=this.app.vault.getMarkdownFiles().map(f=>f.path));
    const blocked=(value:string)=>isPathProtected(textPrefix(value,4096),this.getProtectedPaths());
    for(const line of lines){
      if(!line)continue;
      const current=plan<FrameResult|null>("trace-codex-frame",{line,prime,tracking:!!this.trace,meta:tr.meta,
        session:tr.sessionId,cwd:tr.cwd,root,config:this.app.vault.configDir,win:process.platform==="win32",now:Date.now()});
      if(!current)continue;
      tr.meta=current.meta;tr.sessionId=current.meta.session;tr.cwd=current.meta.cwd??"";
      for(const r of current.records)this.trace?.(r,{actor:"codex",via:"codex",session:r.session as string,projected:true});
      const frame=current.frame;if(!frame)continue;
      const thread=frame.thread,head=this.head(thread);
      const owner=this.ownsThread(thread,frame.turn||head.current);
      const targets:CodexJellyfishSignal["targets"]=[];
      if(frame.paths){
        for(const query of verifiedVaultPaths(frame.paths,root,tr.cwd,q=>files().includes(q))){
          const protectedHit=blocked(query);
          targets.push({query,mode:protectedHit?"error":frame.write?"write":"read",protectedHit});
        }
      }
      const folder=tr.cwd.replace(/\\/g,"/").split("/").filter(Boolean).pop()||"";
      const protectedHit=!!frame.hint&&blocked(frame.hint)||targets.some(t=>t.protectedHit);
      if(!this.trace&&frame.hint){
        for(const note of extractVaultNotes(frame.hint,root,files())){
          targets.push({query:note,mode:protectedHit?"error":"amber",dashed:true,label:basenameOf(note),protectedHit});
        }
      }
      const external=targets.length===0;
      if(!this.trace&&tr.cwd&&external&&(frame.hint||frame.mode==="reasoning")){
        const anchor=plan<string|null>("trace-anchor",{cwd:tr.cwd,notes:files()});
        if(anchor)targets.push({query:anchor,mode:protectedHit?"error":"amber",dashed:true,
          label:frame.hint?folder+" ("+rt.extRepoTag+")":basenameOf(anchor),protectedHit});
      }
      const result=plan<FrameUpdate>("trace-codex-step",{frame,head,targets,protected:protectedHit,
        owned:owner,all:owner&&this.ownsThread(thread),now:Date.now()});
      this.heads.set(thread,result.head);
      const row=result.head.snapshot;
      if(!row)continue;
      if(!result.state){if(row.label==="unknown")row.label=cx(language,"unknown");continue}
      const {state,mode}=result;
      let label:string,alertReason:string|undefined;
      switch(mode){
        case "started":label=rt.watcherReasoning("Codex");break;
        case "reasoning":label=rt.watcherReasoning(folder||"Codex");break;
        case "generating":label=cx(language,"generating");break;
        case "waiting":label=rt.watcherWaitingLabel;alertReason=rt.watcherWaitingAlert;break;
        case "complete":label=rt.watcherCompleteLabel;break;
        case "cancelled":label=cx(language,"cancelled");break;
        case "toolFailed":
          label=frame.exit==null?cx(language,"failed"):rt.watcherExitLabel(String(frame.exit));
          alertReason=frame.exit==null?label:rt.watcherExitAlert(String(frame.exit));break;
        case "returned":label=protectedHit?rt.jellyProtectedAlert:cx(language,state==="thinking"?"running":frame.write?"saved":"reading");break;
        case "reading":case "command":label=textPrefix((frame.tool||"codex")+" · "+(folder||"Vault"),52);break;
        default:label=cx(language,"failed");
      }
      row.label=label;this.lastEventAt=Date.now();
      if(!result.draw)continue;
      if(!this.trace&&!row.terminal&&!targets.length&&this.linkedNodes)
        for(const query of this.linkedNodes(thread))targets.push({query,mode:"amber",dashed:true});
      this.onSignal({state,label,alertReason,targets:this.trace?[]:targets,observerName:"Codex · JSONL",threadId:thread,taskId:row.id,
        terminal:row.terminal,ttlMs:result.ttl,contextLoad:row.metrics?.contextLoad,protectedHit,isTest:false,
        ...(frame.hint?{cwd:tr.cwd,isExternalRepo:external}:{})});
    }
  }
}
