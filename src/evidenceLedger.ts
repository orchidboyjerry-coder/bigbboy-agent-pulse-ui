import { plan } from "./pulseKernel";

type EyeAction={target:boolean;interrupt:boolean};
const noteActions=new WeakMap<Operation,EyeAction>();
export function eyeAction(row:Operation){
  let result=noteActions.get(row);
  if(!result){result=plan<EyeAction>("trace-eye-action",row);noteActions.set(row,result)}
  return result;
}
const verbs=new Map<string,boolean>();
const running=new Map<string,boolean>();
export function isWrite(op:string){if(!verbs.has(op))verbs.set(op,plan<{write:boolean}>("trace-flags",{op}).write);return verbs.get(op)!}
export const DAY = 86400000;
export const HANDS = ["codex", "claude-code", "cursor", "gemini-cli", "windsurf", "opencode", "aider", "copilot"];
export type Evidence = "direct" | "correlated" | "declared" | "inferred" | "unknown";
export type Origin = "gateway" | "vault" | "config" | "editor" | "codex" | "session" | "hook" | "otel" | "report" | "mcp" | "rest" | "uri" | "status" | "inventory" | "signature" | "alert" | "daemon";
export type RowState = "limited" | "paused" | "intent" | "waiting" | "running" | "success" | "failed" | "refused" | "interrupted" | "unknown";
export type TraceData = Record<string, unknown>;
export interface SourceInfo {principal?:string;caller?:string;device?:string;collaborator?:string;automation?:string;location?:"local"|"other"}
export interface Hunk {oldLine:number;newLine:number;before:number;after:number;kind:"add"|"delete"|"modify"}
export type Failure={reasonKey?:string;exitCode?:number;httpStatus?:number;errorCode?:number|string};
export interface Operation extends SourceInfo,Failure {
  beforeHash?:string;afterHash?:string;hunks?:Hunk[];linksAdded?:number;linksRemoved?:number;truncated?:boolean;
  remainingPercent?:number;windowMinutes?:number;server?:string;parentSession?:string;parentTurn?:string;
  peer?:string; peerName?:string; peerKind?:"report"|"plugin"|"mcp"; brain?:string; connection?:string;
  mcpPeer?:string;mcpName?:string;reported?:boolean;
  id: string; at: number; actor: string; via: Origin; state: RowState; evidence: Evidence; op: string;
  path?: string; previous?: string; joined?: string; applied?: boolean; ambiguous?: boolean; candidates?: number;
  session?: string; turn?: string; call?: string; request?: string; parent?: string; child?: string; trigger?: string; origin?: string;
  tool?: string; plugin?: string; skill?: string; agent?: string; client?: string; protocol?: string; model?: string;
  handoff?: string; delegator?: string; executor?: string; task?: string; batch?: string; project?: string;
  tokens?: number; input?: number; outputTokens?: number; context?: number; window?: number; load?: number;
  tier?: string; effort?: string; quota?: string; used?: number; limited?: boolean; remaining?: number; reset?: number;
  duration?: number; added?: number; removed?: number; properties?: number; links?: number; tags?: number;
  readOnlyHint?: boolean; cost?: number; currency?: string; goal?: string; kind?: string; miss?: boolean; count?: number;
  reviewer?: string; policy?: string; began?: number; background?: boolean; metric?: string; lines?: number;
  phase?: string; reason?: string; past?: boolean; version?: string; indirect?: boolean; strict?: boolean;
}
export interface TraceUsage {
  total:number|null;cost:number|null;actors:Record<string,number>;models:Record<string,number>;
  heat:Record<string,(number|null)[]>;points:{day:number;actor:string;model:string;tokens?:number;cost?:number}[];
}
export interface TraceAlert extends Failure {tool?:string;via?:string;caller?:string;otherName?:string;op?:string;otherOp?:string;declared?:boolean;prior?:string; id:string;at:number;actor:string;path:string;kind:string;other:string }
export interface TraceSummary {
  dashboard:import("./panelViews").Dashboard;matches:string[];unknownChanges?:number;
  usage:TraceUsage;
  report:{reported:Record<string,Record<string,number>>;top:{actor:string;path:string;n:number;declared:boolean}[]};
  transfers:{id:string;source:string;target:string;actions:string[]}[];
  actors:Record<string,Record<string,number>>; files:Record<string,Record<string,number>>; models:Record<string,number>;
  total:Record<string,number>; daily:Record<string,Record<string,number>>; claims:Record<string,number>;
  hours:number[];sessions:number;children:number;peak:number[];alerts:TraceAlert[];alertsTotal:number;
  attributedLines:number;handoffs:string[];visible:string[];
}
export interface TraceScope extends SourceInfo {
  actor:string; via:Origin; at?:number; session?:string; turn?:string; call?:string; cwd?:string;
  parent?:string; parentSession?:string;parentTurn?:string;child?:string;trigger?:string;agent?:string;model?:string;effort?:string;tier?:string;project?:string;seq?:string;
  past?:boolean; local?:boolean; checkin?:boolean;projected?:boolean;
}
export type LogSink = (raw: TraceData, context: TraceScope) => void;
export function pending(e:Operation){
  if(!running.has(e.state))running.set(e.state,plan<{pending:boolean}>("trace-flags",{state:e.state}).pending);
  return running.get(e.state)!;
}
export const productName = (id: string) => ({
  codex:"Codex","claude-code":"Claude Code",cursor:"Cursor","gemini-cli":"Gemini CLI",grok:"Grok Bot",
  chatgpt:"ChatGPT",claude:"Claude",opencode:"OpenCode",windsurf:"Windsurf",copilot:"GitHub Copilot",aider:"Aider",
} as Record<string,string>)[id] ?? id;
export function eventTime(raw: unknown, fallback=Date.now()):number {
  const value=typeof raw==="string"?Date.parse(raw):raw;
  return plan<number>("trace-time",{value,now:fallback});
}
export function validRow(row:Operation,count=1){
  return plan<boolean>("trace-valid",{row,count,now:Date.now()});
}

// IndexedDB belongs to the local Obsidian profile. It is never written into
// a synced note, the plugin settings, or an AI's own storage.
class LocalJournal {
  private db?: IDBDatabase;
  private closed=false;
  failure=false;
  private writeBuffer=new Map<string,Operation|null>();
  private immutable=new Map<string,Receipt|null>();
  private timer?:number;
  async open(scope:string, accept:(row:Operation)=>void,restore:(row:Receipt)=>void) {
    try {
      if (!scope || typeof indexedDB==="undefined" || !globalThis.crypto?.subtle) {this.failure=true;return}
      const id=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(scope));
      const name=Array.from(new Uint8Array(id),n=>n.toString(16).padStart(2,"0")).join("");
      if (this.closed)return;
      await new Promise<void>((done,fail)=>{
        const req=indexedDB.open("bigbboy-pulse-"+name,2);
        req.onupgradeneeded=()=>{
          for(const [key,primary] of [["operations","id"],["receipts","receiptId"]]){
            if(req.result.objectStoreNames.contains(key))continue;
            req.result.createObjectStore(key,{keyPath:primary}).createIndex("at","at");
          }
        };
        req.onblocked=req.onerror=()=>fail();
        req.onsuccess=()=>{
          const db=req.result;
          if(this.closed){db.close();done();return}
          this.db=db;
          db.onversionchange=()=>{db.close();this.failure=true;};
          const t=db.transaction(["operations","receipts"],"readwrite");
          for(const name of ["operations","receipts"]){
            const query=t.objectStore(name).index("at").openCursor(null,"prev");
            let n=0;
            query.onsuccess=()=>{
              const cursor=query.result;
              if(!cursor)return;
              const r=cursor.value;
              if(!validRow(r,++n))cursor.delete();
              else if(name==="operations")accept(r);else restore(r);
              cursor.continue();
            };
          }
          t.onabort=t.onerror=()=>fail();
          t.oncomplete=()=>{done();this.flush();};
        };
      });
    } catch {this.failure=true;}
  }
  append(id:string,row:Receipt|null){
    if(this.closed||this.failure)return;
    this.immutable.set(id,row);
    if(this.timer===undefined)this.timer=window.setTimeout(()=>this.flush(),180);
  }
  enqueue(id:string,row:Operation|null){
    if(this.closed||this.failure)return;
    this.writeBuffer.set(id,row);
    if(this.timer===undefined) this.timer=window.setTimeout(()=>this.flush(),180);
  }
  flush(){
    if(this.timer!==undefined)window.clearTimeout(this.timer);
    this.timer=undefined;
    if(!this.db||(!this.writeBuffer.size&&!this.immutable.size))return;
    try{
      const tx=this.db.transaction(["operations","receipts"],"readwrite");
      const store=tx.objectStore("operations");
      for(const [id,row]of this.writeBuffer) {if(row)store.put(row);else store.delete(id)}
      const log=tx.objectStore("receipts");
      for(const [id,row] of this.immutable){
        if(!row){log.delete(id);continue}
        log.add(row).onerror=event=>{
          if((event.target as IDBRequest).error?.name==="ConstraintError"){
            event.preventDefault();event.stopPropagation();
          }
        };
      }
      this.immutable.clear();this.writeBuffer.clear();
      tx.onabort=tx.onerror=()=>{this.failure=true;};
    }catch{this.failure=true;}
  }
  stop(){this.flush();this.closed=true;this.db?.close();this.db=undefined;this.writeBuffer.clear();this.immutable.clear()}
}
export interface Receipt extends Operation {receiptId:string}
type ReceiptUpdate={edits:Operation[];append:Receipt[];drop:string[];forget:string[];clipped:boolean};
export interface JournalFilter {now?:number;hours?:number;path?:string;actor?:string;principal?:string;peer?:string;q?:string;note?:string;changes?:boolean;panel?:boolean}
/** These maps hold JS references for the overlay and the native IndexedDB
 * adapter. All event identity, matching and query decisions belong to Rust. */
export class EvidenceLedger {
  private trail=new Map<string,Receipt>();
  private rows=new Map<string,Operation>();
  private journal=new LocalJournal();
  private peerRows=new Map<string,Operation>();
  private peerRevision=0;
  private subscribers=new Set<()=>void>();
  private book=plan<number>("trace-book",{cmd:"new",now:Date.now()});
  private serial=0;
  private generation=Math.random().toString(36).slice(2);
  private closed=false;
  private dirty=false;
  private notifyTimer?:number;
  private changedIds=new Set<string>();
  private liveRows:Operation[]=[];
  private lastLiveCheck=0;
  private cached?:Operation[];
  private lastPrune=0;
  clipped=false;
  restored:Promise<void>=Promise.resolve();
  constructor(readonly root:string, readonly config:string, readonly win:boolean, private watch:()=>string[]=()=>[]) {}
  private run<T>(cmd:string,data:object={}):T{
    return plan<T>("trace-book",{book:this.book,cmd,now:Date.now(),...data});
  }
  get memoryOnly(){return this.journal.failure}
  get size(){return this.rows.size}
  get peersVersion(){return this.peerRevision}
  get(id:string){return this.rows.get(id)}
  reports(){return Array.from(this.peerRows.values())}
  stars(){return new Map(Object.entries(this.run<Record<string,number>>("stars")))}
  titles(){return this.run<Record<string,string>>("titles")}
  list(){
    if(this.closed)return [];
    this.cached??=this.run<string[]>("list").map(id=>this.rows.get(id)!);
    return this.cached.slice();
  }
  receipts(f:JournalFilter={}){
    const rows=[...this.trail.values()];
    const indices=plan<number[]>("trace-rows",{rows,hours:168,now:Date.now(),...f});
    return indices.map(i=>rows[i]);
  }
  latest(actor:string,op?:string){
    return this.rows.get(this.run<string>("latest",{actor,op}));
  }
  conflicts(changes:Operation[],now=Date.now()){
    return this.run<TraceAlert[]>("warnings",{changes:changes.map(r=>r.id),now});
  }
  private put(row:Operation){
    this.rows.set(row.id,row);this.cached=undefined;
    if(row.peer){this.peerRows.set(row.id,row);this.peerRevision++}
  }
  private commit(updates:ReceiptUpdate){
    if(!updates||this.closed)return [];
    for(const e of updates.edits){
      this.put(e);this.journal.enqueue(e.id,e);this.changedIds.add(e.id);
    }
    for(const receipt of updates.append){
      this.trail.set(receipt.receiptId,Object.freeze(receipt));
      this.journal.append(receipt.receiptId,receipt);
    }
    for(const id of updates.drop){
      this.rows.delete(id);this.cached=undefined;if(this.peerRows.delete(id))this.peerRevision++;
      this.journal.enqueue(id,null);
    }
    for(const id of updates.forget){this.trail.delete(id);this.journal.append(id,null)}
    this.clipped||=updates.clipped;
    if(updates.edits.length||updates.drop.length||updates.forget.length)this.emit();
    return updates.edits;
  }
  load(scope:string){
    return this.restored=this.openJournal(scope);
  }
  private async openJournal(scope:string){
    const records:Operation[]=[],receipts:Receipt[]=[];
    const restore=()=>{
      if(this.closed)return;
      this.commit(this.run("restore",{records,receipts}));
      records.length=0;receipts.length=0;
    };
    await this.journal.open(scope,row=>{
      if(this.closed||this.rows.has(row.id))return;
      const old={...row,past:true};this.put(old);records.push(old);
      if(records.length>=128)restore();
    },row=>{
      if(this.closed||this.trail.has(row.receiptId))return;
      const old={...row,past:true};this.trail.set(row.receiptId,Object.freeze(old));
      receipts.push(old);
      if(receipts.length>=128)restore();
    });
    if(!this.closed){restore();this.emit()}
  }
  listen(fn:()=>void){this.subscribers.add(fn);return ()=>{this.subscribers.delete(fn)}}
  private emit(){
    if(this.closed)return;
    this.dirty=true;
    if(this.notifyTimer!==undefined)return;
    this.notifyTimer=window.setTimeout(()=>{
      this.notifyTimer=undefined;this.live();
      for(const fn of this.subscribers)fn();
      this.changedIds.clear();
    },55);
  }
  changed(){return Array.from(this.changedIds,id=>this.rows.get(id)!).filter(r=>r&&!r.joined)}
  private scope(context:TraceScope){
    return {...context,root:this.root,config:this.config,win:this.win,seq:context.seq||this.generation+"-"+ ++this.serial};
  }
  ingest(context:TraceScope,raw:unknown){return this.apply(context.projected?[raw as Operation]:this.project(context,raw))}
  project(context:TraceScope,raw:unknown):Operation[]{
    if(this.closed)return [];
    return this.run<Operation[]>("project",{scope:this.scope(context),raw});
  }
  checkIn(actor:string,items:unknown[],binding:SourceInfo={}):number{
    if(this.closed)return -1;
    const scope=this.scope({...binding,actor,via:"report",local:true,checkin:true});
    const times=items.map(v=>{const e=v as TraceData|null;return eventTime(e?.at??e?.timestamp)});
    const rows=this.run<Operation[]|null>("checkin",{scope,items,times});
    if(!rows)return -1;
    this.apply(rows);return items.length;
  }
  apply(rows:Operation[]):Operation[]{
    return this.closed||!rows.length?[]:this.commit(this.run("apply",{rows}));
  }
  enrichEffect(id:string,delta:Partial<Operation>,manual:boolean){
    if(!this.closed)this.commit(this.run("effect",{id,delta,manual}));
  }
  signatures(path:string,summary:unknown){
    if(!this.closed)this.apply(this.run("signals",{path,summary,scope:this.scope({actor:"unknown",via:"signature"})}));
  }
  contribution<T>(path:string,summary:object):T{return this.run("contribution",{path,...summary})}
  live(now=Date.now()):readonly Operation[]{
    if(this.closed)return [];
    if(!this.dirty&&now-this.lastLiveCheck<1000)return this.liveRows;
    this.dirty=false;this.lastLiveCheck=now;
    return this.liveRows=this.run<Operation[]>("live",{now});
  }
  release(actor:string,now=Date.now()){
    if(!this.closed)this.commit(this.run("release",{actor,now}));
  }
  summary(hours=168,path="",actor="",now=Date.now(),peer="",principal="",options:JournalFilter={}):TraceSummary {
    const day=new Date(now);day.setHours(0,0,0,0);
    return this.run<TraceSummary>("summary",{hours,now,path,actor,peer,principal,watch:this.watch(),
       day:day.valueOf(),offset:-new Date(now).getTimezoneOffset()*60000,...options});
  }
  report(now:number){
    const day=new Date(now);day.setHours(0,0,0,0);
    return this.run<{alerts:TraceAlert[];timeline:Operation[];top:{path:string}[]}>("report",{
      now,watch:this.watch(),day:day.valueOf(),offset:-new Date(now).getTimezoneOffset()*60000});
  }
  prune(now=Date.now(),overflow=false){
    if(this.closed||!overflow&&now-this.lastPrune<60000)return;
    this.lastPrune=now;
    this.commit(this.run("prune",{now}));
  }
  close(){
    if(this.closed)return;
    if(this.notifyTimer!==undefined)window.clearTimeout(this.notifyTimer);
    this.closed=true;this.run("close");this.subscribers.clear();this.journal.stop();
    this.trail.clear();this.rows.clear();this.peerRows.clear();this.liveRows=[];this.cached=undefined;
  }
}
