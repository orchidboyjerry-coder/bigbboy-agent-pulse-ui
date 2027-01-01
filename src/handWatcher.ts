import {eventTime,type LogSink} from "./evidenceLedger";
import type { App, TFile } from "obsidian";
import type { CodexJellyfishSignal } from "./codexJellyfish";
import { desktopModule } from "./desktop";
import { verifiedVaultPaths } from "./codexRuntime";
import { plan } from "./pulseKernel";
import { isPathProtected } from "./types";
import { getRuntimeStrings } from "./i18n";
import { cx } from "./codexI18n";

type Info = { path: string; mtime: number; size: number; fileKey: string };
type Tool = { name: string; query?: string; fields?:RecordValue };
type Cursor = {
  task: string; fileKey: string; size: number; mtime: number; offset: number;
  cwd: string; boundary?:string; session?:string;turn?:string;pending: Map<string, Tool>; last?: string;
};
type RecordValue = Record<string, unknown>;
type State = CodexJellyfishSignal["state"];

const fs = () => desktopModule<typeof import("node:fs")>("node:fs").promises;
const paths = () => desktopModule<typeof import("node:path")>("node:path");
const MAX_BYTES = 256 * 1024;
const MAX_TRACKED = 12;
const FILES: Record<string, RegExp> = {
  "claude-code": /\.jsonl$/i,
  "gemini-cli": /^session-[^/\\]+\.jsonl?$/i,
  cursor: /\.(?:jsonl?|txt)$/i,
  windsurf: /(?:session|trajectory|events?|cascade).*\.(?:jsonl?|log|txt)$/i,
  opencode: /(?:^ses_|^msg_|session|events?|opencode).*\.(?:jsonl?|log)$/i,
  copilot: /^(?:events|session|transcript|timeline).*\.(?:jsonl?|log)$/i,
  aider: /^\.aider\.chat\.history\.md$/i,
};

function supported(id: string, dir: string, file: string, depth: number): boolean {
  if (/^(?:\.|config\.|auth\.|credentials?\.|settings\.|history\.|keys?\.|secrets?\.)/i.test(file)) return false;
  if (!FILES[id].test(file)) return false;
  if (id === "cursor" && !/(?:^|[\\/])chats(?:[\\/]|$)/i.test(dir)) {
    return /(?:^|[\\/])agent-transcripts(?:[\\/]|$)/i.test(dir)
      || (depth === 0 && /^(?:session-|[a-f0-9]{8}-)/i.test(file));
  }
  return id !== "gemini-cli" || depth === 0 || paths().basename(dir) === "chats";
}

async function candidates(id: string, directory: string, limit: number, live: () => boolean): Promise<Info[]> {
  if (!directory || !Object.prototype.hasOwnProperty.call(FILES, id) || !live()) return [];
  const fileSystem = fs(), path = paths(), found: Info[] = [];
  if (!path.isAbsolute(directory)) return [];
  if(id==="aider"){
    const file=path.join(directory,".aider.chat.history.md"),stat=await fileSystem.lstat(file).catch(()=>undefined);
    return stat?.isFile()&&stat.size?[{path:file,mtime:stat.mtimeMs,size:stat.size,fileKey:[stat.dev,stat.ino,stat.birthtimeMs].join(":")}]:[];
  }
  const dirs = [{dir: directory, depth: 0}];
  let budget = 256;
  for (let i = 0; i < dirs.length && live() && budget; i++) {
    const {dir, depth} = dirs[i];
    try {
      const entries = await fileSystem.opendir(dir);
      let left = 1024;
      for await (const entry of entries) {
        if (!live() || !budget || --left < 0) break;
        if (entry.isSymbolicLink() || entry.name.startsWith(".") || entry.name === "node_modules") continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (depth === 1 && id === "gemini-cli" && entry.name !== "chats") continue;
          if (depth === 1 && id === "cursor" && !dir.includes("agent-transcripts") && entry.name !== "agent-transcripts") continue;
          if (depth < 4 && dirs.length < 128) dirs.push({dir:file, depth:depth + 1});
          continue;
        }
        if (!entry.isFile() || !supported(id, dir, entry.name, depth)) continue;
        budget--;
        const st = await fileSystem.lstat(file).catch(() => null);
        if (st?.isFile() && st.size > 0) {
          found.push({path:file, size:st.size, mtime:st.mtimeMs, fileKey:[st.dev,st.ino,st.birthtimeMs].join(":")});
        }
      }
    } catch { /* Session trees may disappear while the host closes. */ }
  }
  return found.sort((a,b) => b.mtime - a.mtime).slice(0,limit);
}

/** Metadata discovery only. A blank directory or a settings file is not a session. */
export async function findHandSessions(id: string, directory: string, limit = MAX_TRACKED): Promise<string[]> {
  try {
    return (await candidates(id, directory, Math.max(0,limit), () => true)).map(f => f.path);
  } catch { return []; }
}

const object = (x: unknown): RecordValue => typeof x === "object" && x !== null && !Array.isArray(x) ? x as RecordValue : {};
const word = (x: unknown) => typeof x === "string" && /^[a-z0-9_:-]{1,64}$/i.test(x) ? x.toLowerCase() : "";
const asId = (x: unknown) => typeof x === "string" && x.length <= 160 ? x : "";
const items = (x: unknown): unknown[] => Array.isArray(x) ? x : [];

function classify(kind: string, tool = "", status = "", stop = "") {
  return plan<State | "">("hand-event", [kind,tool,status,stop]);
}

/** Invoked by the plugin's shared tick. Never persist a transcript or send one to the kernel. */
export class HandWatcher {
  private id = "";
  private name = "";
  private directory = "";
  private epoch = 0;
  private lastScan = 0;
  private serial = 0;
  private cold = true;
  private work?: Promise<void>;
  private tracked = new Map<string, Cursor>();

  constructor(
    private app: App,
    private emit: (signal: CodexJellyfishSignal) => void,
    private protectedPaths: () => string[],
    private language: () => string,
    private trace?:LogSink,
  ) {}

  configure(id: string, name: string, directory: string): void {
    if (this.directory === directory && this.id === id && this.name === name) return;
    this.stop();
    if (!directory || !Object.prototype.hasOwnProperty.call(FILES,id)) return;
    this.id = id;
    this.name = name;
    this.directory = directory;
  }

  stop(): void {
    this.epoch++;
    this.id = this.name = this.directory = "";
    this.work = undefined;
    this.tracked.clear();
    this.cold = true;
  }

  tick(): Promise<void> {
    if (!this.directory) return Promise.resolve();
    if (!this.work) {
      const epoch = this.epoch;
      this.work = this.advance(epoch).finally(() => {
        if (epoch === this.epoch) this.work = undefined;
      });
    }
    return this.work;
  }

  private async advance(epoch: number): Promise<void> {
    const live = () => epoch === this.epoch;
    const now = Date.now();
    const files = await candidates(this.id, this.directory, MAX_TRACKED, live).catch(() => []);
    if (!live()) return;
    const first = this.cold;
    const since = this.lastScan;
    this.lastScan = now;
    this.cold = false;
    const names = new Set(files.map(f => f.path));
    for (const file of this.tracked.keys()) if (!names.has(file)) this.tracked.delete(file);
    for (const info of files.reverse()) {
      if (!live()) return;
      let cur = this.tracked.get(info.path);
      if (!cur || cur.fileKey !== info.fileKey || info.size < cur.size) {
        const skip = first || info.mtime < since;
        cur = {fileKey:info.fileKey, task:this.id + ":" + ++this.serial, mtime:skip ? info.mtime : 0,
          size:skip ? info.size : 0, offset:skip ? info.size : 0, cwd:"", pending:new Map()};
        this.tracked.set(info.path, cur);
      }
      if (info.size === cur.size && info.mtime === cur.mtime) continue;
      try {
        if (/\.(txt|md|log)$/i.test(info.path) || (/\.json$/i.test(info.path) && info.size > MAX_BYTES)) {
          // Plain text and very large snapshots only report the fact of a change.
          this.signal(cur, "thinking");
        } else {
          await this.readChanges(info, cur, live);
        }
        cur.size = info.size;
        cur.mtime = info.mtime;
      } catch { /* Keep the last committed offset on sharing violations. */ }
    }
  }

  private async readChanges(info: Info, cur: Cursor, live: () => boolean) {
    const stream = /\.jsonl$/i.test(info.path);
    let at = stream ? Math.max(cur.offset, info.size - MAX_BYTES) : 0;
    if (!info.size)return;
    const handle = await fs().open(info.path, "r");
    try {
      const stat = await handle.stat();
      if (!live() || !stat.isFile() || [stat.dev,stat.ino,stat.birthtimeMs].join(":") !== info.fileKey) throw Error("session changed");
      const signature=async(end:number)=>{
        const length=Math.min(end,48),buf=Buffer.alloc(length);
        if((await handle.read(buf,0,length,end-length)).bytesRead!==length)return "";
        return desktopModule<typeof import("node:crypto")>("node:crypto").createHash("sha256").update(buf).digest("hex");
      };
      if(stream&&cur.offset&&cur.boundary&&await signature(cur.offset)!==cur.boundary){
        cur.offset=0;cur.pending.clear();cur.cwd="";cur.turn=cur.session=undefined;
        at=Math.max(info.size-MAX_BYTES,0);
      }
      if(at>=info.size)return;
      const bytes = new Uint8Array(info.size - at);
      const {bytesRead} = await handle.read(bytes,0,bytes.length,at);
      if (!live() || bytesRead !== bytes.length) throw Error("incomplete session update");
      const start = at > cur.offset ? bytes.indexOf(10) + 1 : 0;
      const end = stream ? bytes.lastIndexOf(10) + 1 : bytesRead;
      if (!stream || (end > start && (at === cur.offset || start > 0))) {
        const decoded = new TextDecoder().decode(bytes.subarray(start,end));
        const rows = stream ? decoded.split(/\r?\n/) : [decoded];
        for (const raw of rows.slice(-129)) {
          if (!live()) return;
          if (!raw.trim()) continue;
          try { this.process(object(JSON.parse(raw)), cur, !stream); } catch { /* Incomplete or unsupported record. */ }
        }
      }
      // For JSONL retain only the offset of an incomplete UTF-8 line.
      if (stream && end){cur.offset = at + end;cur.boundary=await signature(cur.offset)}
    } finally { await handle.close().catch(()=>{}); }
  }

  private target(input: RecordValue, cwd: string): string | undefined {
    const adapter = this.app.vault.adapter as {getBasePath?:()=>string};
    const base = adapter?.getBasePath?.();
    if (!base) return;
    const paths = [input.file_path,input.filePath,input.path,input.target_file,input.absolute_path];
    return verifiedVaultPaths(paths,base,cwd,p=>{
      const f = this.app.vault.getAbstractFileByPath(p) as TFile | null;
      return f?.path === p && f.extension === "md";
    })[0];
  }

  private process(raw: RecordValue, cur: Cursor, snapshot: boolean) {
    const messages = items(raw.messages);
    const entry = snapshot ? object(messages[messages.length - 1] ?? raw) : raw;
    const msg = object(entry.message);
    const dir = entry.cwd ?? raw.cwd ?? items(raw.directories)[0] ?? items(object(raw.$set).directories)[0];
    if (typeof dir === "string" && dir.length < 4096 && paths().isAbsolute(dir)) cur.cwd = dir;
    const kind = word(entry.type || entry.role || msg.role);
    const toolCalls = items(entry.toolCalls || entry.tool_calls || msg.tool_calls || object(entry.$patch).toolCalls);
    const blocks = items(msg.content ?? entry.content).filter(c=>["tool_use","tool_result"].includes(word(object(c).type)));
    if (kind === "tool_use" || kind === "tool_result" || kind === "tool") blocks.push(entry);
    if (snapshot) {
      const signature = [asId(entry.id),asId(entry.timestamp),kind,
        ...toolCalls.map(t=>asId(object(t).id)+":"+word(object(t).status))].join("|");
      if (cur.last === signature) return;
      cur.last = signature;
    }
    const stamp=eventTime(entry.timestamp??raw.timestamp);
    cur.session=asId(entry.sessionId??raw.sessionId??entry.session_id??raw.session_id??entry.conversation_id)||cur.session||cur.task;
    cur.turn=asId(entry.turnId??entry.turn_id??entry.generation_id??entry.prompt_id)||cur.turn;
    const scope={actor:this.id,via:"session" as const,session:cur.session,turn:cur.turn,at:stamp,cwd:cur.cwd,
      child:asId(entry.agentId??entry.agent_id),parent:asId(entry.parentAgentId??entry.parent_session_id)};
    let used = false;
    for (const value of [...blocks, ...toolCalls].slice(-32)) {
      const block = object(value);
      const result = ["tool_result","tool"].includes(word(block.type ?? block.role));
      const call = asId(block.tool_use_id ?? block.tool_call_id ?? block.id);
      const name = word(block.name ?? object(block.function).name);
      const action = result && call ? cur.pending.get(call) : undefined;
      const rawArgs=block.input??block.args??block.arguments??object(block.function).arguments;
      let args=object(rawArgs);
      if(typeof rawArgs==="string"&&rawArgs.length<=65536)try{args=object(JSON.parse(rawArgs))}catch{}
      const fields:RecordValue={};
      for(const k of ["file_path","filePath","path","target_file","absolute_path","destination","from","to","old_path","new_path","skill","name","run_in_background"]){
        const v=args[k];if((typeof v==="string"&&v.length<=2048)||typeof v==="boolean")fields[k]=v;
      }
      const tool = action ?? {name, query:this.target(args, cur.cwd), fields};
      const succeeded = result && (block.is_error === false || (this.id === "claude-code" && !!entry.toolUseResult));
      const status = block.is_error === true ? "error" : word(block.status) || (succeeded ? "success" : "");
      if(this.trace&&tool.name){
        const event=block.is_error===true?"postToolUseFailure":status&&status!=="pending"?"postToolUse":"preToolUse";
        if(!result||status)this.trace({hook_event_name:event,tool_name:tool.name,tool_input:action?.fields??args,
          tool_use_id:call,status,tool_response:entry.toolUseResult??block.result,model:msg.model??entry.model,
          duration_ms:block.duration_ms,readOnlyHint:block.readOnlyHint},scope);
      }
      if (result && call) cur.pending.delete(call);
      if (!result && call && !status && tool.name) {
        if (cur.pending.size >= 32) cur.pending.delete(cur.pending.keys().next().value!);
        cur.pending.set(call, tool);
      }
      const state = classify("tool",tool.name,status);
      if (state&&(!this.trace||Math.abs(Date.now()-stamp)<30000)) this.signal(cur,state,this.trace?undefined:tool.query);
      used = true;
    }
    if (!used) {
      const state = classify(kind,"",word(entry.status),word(msg.stop_reason ?? entry.stop_reason));
      if (state){
        if(state==="complete"||state==="cancelled"||state==="error"||kind==="start"||kind==="task_started")
          this.trace?.({type:state==="complete"?"turn_completed":kind,status:entry.status},scope);
        if(!this.trace||Math.abs(Date.now()-stamp)<30000)this.signal(cur,state);
      }
    }
  }

  private signal(cur: Cursor, state: State, query?: string) {
    if (!this.id) return;
    const rt = getRuntimeStrings(this.language());
    const labels = {
      reading:rt.jellyCardReading, writing:rt.jellyCardWriting, thinking:rt.jellyCardThinking,
      command:rt.jellyCardCommand, waiting:rt.jellyCardWaiting, error:rt.jellyCardError,
      complete:rt.jellyCardComplete, cancelled:cx(this.language(),"cancelled"),
    };
    const confirmed = state === "reading" || state === "writing";
    const protectedHit = !!query && state === "writing" && isPathProtected(query,this.protectedPaths());
    this.emit({
      observerName:this.name, taskId:cur.task, threadId:cur.task,
      state, label:labels[state], terminal:state === "complete" || state === "cancelled",
      targets:confirmed && query ? [{query,mode:protectedHit?"error":state==="writing"?"write":"read",protectedHit}] : [],
      isTest:false, protectedHit, ttlMs:12000,
    });
  }
}
