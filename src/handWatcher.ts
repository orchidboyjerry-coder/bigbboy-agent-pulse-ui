import type {LogSink,TraceData} from "./evidenceLedger";
import type { App, TFile } from "obsidian";
import type { CodexJellyfishSignal } from "./codexJellyfish";
import { desktopModule } from "./desktop";
import { plan } from "./pulseKernel";
import { isPathProtected } from "./types";
import { getRuntimeStrings } from "./i18n";
import { cx } from "./codexI18n";

type Info = { path: string; mtime: number; size: number; fileKey: string };
type Cursor = {
  task:string;fileKey:string;size:number;mtime:number;offset:number;boundary?:string;
  meta?:TraceData;revisions?:string[];backlog?:boolean;skipping?:boolean;
};
type ReadResult={meta:TraceData;revisions:string[];incomplete?:boolean;records:TraceData[];signals:{state:State;path?:string}[]};
type State = CodexJellyfishSignal["state"];

const fs = () => desktopModule<typeof import("node:fs")>("node:fs").promises;
const paths = () => desktopModule<typeof import("node:path")>("node:path");
const MAX_BYTES = 256 * 1024;
const MAX_TRACKED = 12;
const PRODUCTS = new Set(["claude-code","gemini-cli","cursor","windsurf","opencode","copilot","aider"]);
function supported(host:string,dir:string,name:string,depth:number){
  return plan<boolean>("trace-hand-file",{host,dir,name,depth});
}

async function candidates(id: string, directory: string, limit: number, live: () => boolean): Promise<Info[]> {
  if (!directory || !PRODUCTS.has(id) || !live()) return [];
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

/** The shared host tick reads bounded byte ranges. Rust retains only structured metadata. */
export class HandWatcher {
  private id = "";
  private name = "";
  private directory = "";
  private epoch = 0;
  private lastScan = 0;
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
    if (!directory || !PRODUCTS.has(id)) return;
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
        cur = {fileKey:info.fileKey, task:this.id + ":" + desktopModule<typeof import("node:crypto")>("node:crypto").createHash("sha256").update(info.path).digest("hex").slice(0,16), mtime:skip ? info.mtime : 0,
          size:skip ? info.size : 0, offset:skip ? info.size : 0};
        this.tracked.set(info.path, cur);
        if(skip&&/\.jsonl?$/i.test(info.path))await this.readChanges(info,cur,live,true).catch(()=>{});
        if(!live())return;
      }
      if (!cur.backlog&&info.size === cur.size && info.mtime === cur.mtime) continue;
      cur.backlog=false;
      try {
        if (/\.(txt|md|log)$/i.test(info.path) || (/\.json$/i.test(info.path) && info.size > 8*1024*1024)) {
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

  private async readChanges(info: Info, cur: Cursor, live: () => boolean, prime=false) {
    const stream=/\.jsonl$/i.test(info.path);
    if(!info.size||!stream&&info.size>8*1024*1024)return;
    const handle=await fs().open(info.path,"r");
    try{
      const stat=await handle.stat();
      if(!live()||!stat.isFile()||[stat.dev,stat.ino,stat.birthtimeMs].join(":")!==info.fileKey)throw Error("session changed");
      const hash=(x:string|Buffer)=>desktopModule<typeof import("node:crypto")>("node:crypto").createHash("sha256").update(x).digest("hex");
      const signature=async(end:number)=>{
        const size=Math.min(end,64),buf=Buffer.alloc(size);
        if((await handle.read(buf,0,size,end-size)).bytesRead!==size)throw Error("session changed");
        return hash(buf);
      };
      if(stream&&prime){
        const n=Math.min(info.size,MAX_BYTES),tail=Buffer.alloc(n);
        if((await handle.read(tail,0,n,info.size-n)).bytesRead!==n)throw Error("session changed");
        const end=tail.lastIndexOf(10)+1;
        cur.offset=end?info.size-n+end:Math.max(0,info.size-n);
        cur.boundary=await signature(cur.offset);
        this.dispatch(cur,tail.subarray(0,end).toString("utf8"),true,info.size-n,true);
        tail.fill(0);return;
      }
      if(stream&&cur.offset&&cur.boundary&&(info.size===cur.size&&info.mtime!==cur.mtime||await signature(cur.offset)!==cur.boundary)){
        cur.offset=0;cur.meta=undefined;cur.skipping=false;
      }
      const at=stream?cur.offset:0;
      if(at>=info.size)return;
      let length=stream?Math.min(info.size-at,MAX_BYTES):info.size;
      let bytes:Buffer;
      for(;;){
        bytes=Buffer.alloc(length);
        if((await handle.read(bytes,0,length,at)).bytesRead!==length||!live())throw Error("session changed");
        if(!stream||bytes.includes(10)||at+length>=info.size||length>=4*1024*1024)break;
        length=Math.min(info.size-at,length*2);
      }
      if(!stream){
        this.dispatch(cur,bytes.toString("utf8"),false,at,prime);
        cur.offset=info.size;bytes.fill(0);return;
      }
      const end=bytes.lastIndexOf(10)+1;
      if(!end){
        if(length>=4*1024*1024){cur.skipping=true;cur.offset+=length;cur.boundary=await signature(cur.offset)}
        return;
      }
      const start=cur.skipping?bytes.indexOf(10)+1:0;
      cur.skipping=false;
      this.dispatch(cur,bytes.subarray(start,end).toString("utf8"),true,at+start,prime);
      cur.offset=at+end;cur.boundary=await signature(cur.offset);bytes.fill(0);
      cur.backlog=at+length<info.size;
    }finally{await handle.close().catch(()=>{})}
  }

  private dispatch(cur:Cursor,text:string,stream:boolean,offset:number,prime:boolean){
    const adapter=this.app.vault.adapter as {getBasePath?:()=>string};
    const out=plan<ReadResult>("trace-hand-data",{host:this.id,task:cur.task,meta:cur.meta,revisions:cur.revisions,
      stream,offset,prime,text,now:Date.now(),tracking:!!this.trace,root:adapter.getBasePath?.()??"",config:this.app.vault.configDir,
      win:process.platform==="win32"});
    if(out.incomplete)throw Error("incomplete snapshot");
    cur.meta=out.meta;cur.revisions=out.revisions;
    for(const record of out.records)this.trace?.(record,{actor:this.id,via:"session",session:record.session as string,projected:true});
    for(const action of out.signals){
      const f=action.path&&this.app.vault.getAbstractFileByPath(action.path) as TFile|null;
      this.signal(cur,action.state,f&&f.extension==="md"&&f.path===action.path?action.path:undefined);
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
