import { plan } from "./pulseKernel";

export const isWrite=(op:string)=>["write","modify","create","delete","move","rename","copy","install","update","uninstall","config"].includes(op);
export const DAY = 86400000;
export const HANDS = ["codex", "claude-code", "cursor", "gemini-cli", "windsurf", "opencode", "aider", "copilot"];
export type Evidence = "direct" | "correlated" | "declared" | "inferred" | "unknown";
export type Origin = "vault" | "config" | "editor" | "codex" | "session" | "hook" | "otel" | "report" | "mcp" | "rest" | "uri" | "status" | "inventory" | "signature" | "alert" | "daemon";
export type RowState = "intent" | "waiting" | "running" | "success" | "failed" | "refused" | "interrupted" | "unknown";
export type TraceData = Record<string, unknown>;
export interface Operation {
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
export interface TraceAlert { id:string;at:number;actor:string;path:string;kind:string;other:string }
export interface TraceSummary {
  actors:Record<string,Record<string,number>>; files:Record<string,Record<string,number>>; models:Record<string,number>;
  total:Record<string,number>; daily:Record<string,Record<string,number>>; claims:Record<string,number>;
  hours:number[];sessions:number;children:number;peak:number[];alerts:TraceAlert[];alertsTotal:number;
  attributedLines:number;handoffs:string[];visible:string[];
}
export interface TraceScope {
  actor:string; via:Origin; at?:number; session?:string; turn?:string; call?:string; cwd?:string;
  parent?:string; child?:string; trigger?:string; agent?:string; project?:string; seq?:string;
  past?:boolean; local?:boolean; checkin?:boolean;
}
export type LogSink = (raw: TraceData, context: TraceScope) => void;
export const pending = (e: Operation) => ["running","waiting","intent"].includes(e.state);
export const productName = (id: string) => ({
  codex:"Codex","claude-code":"Claude Code",cursor:"Cursor","gemini-cli":"Gemini CLI",grok:"Grok Bot",
  chatgpt:"ChatGPT",claude:"Claude",opencode:"OpenCode",windsurf:"Windsurf",copilot:"GitHub Copilot",aider:"Aider",
} as Record<string,string>)[id] ?? id;
export function eventTime(raw: unknown, fallback=Date.now()):number {
  const n=typeof raw==="number" ? raw<1e11?raw*1000:raw : typeof raw==="string"?Date.parse(raw):NaN;
  return Number.isFinite(n) && n>0 ? Math.floor(n) : fallback;
}
export function validRow(e:Operation){
  return e && /^[a-f0-9]{16}$/.test(e.id) && Number.isSafeInteger(e.at) && typeof e.op==="string" &&
    typeof e.actor==="string" && typeof e.state==="string" && typeof e.evidence==="string";
}

// IndexedDB belongs to the local Obsidian profile. It is never written into
// a synced note, the plugin settings, or an AI's own storage.
class LocalJournal {
  private db?: IDBDatabase;
  private closed=false;
  failure=false;
  private writeBuffer=new Map<string,Operation|null>();
  private timer?:number;
  async open(scope:string, accept:(row:Operation)=>void,cut:number) {
    try {
      if (!scope || typeof indexedDB==="undefined" || !globalThis.crypto?.subtle) {this.failure=true;return}
      const id=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(scope));
      const name=Array.from(new Uint8Array(id),n=>n.toString(16).padStart(2,"0")).join("");
      if (this.closed)return;
      await new Promise<void>((done,fail)=>{
        const req=indexedDB.open("bigbboy-pulse-"+name,1);
        req.onupgradeneeded=()=>{
          const store=req.result.createObjectStore("operations",{keyPath:"id"});
          store.createIndex("at","at");
        };
        req.onblocked=req.onerror=()=>fail();
        req.onsuccess=()=>{
          const db=req.result;
          if(this.closed){db.close();done();return}
          this.db=db;
          db.onversionchange=()=>{db.close();this.failure=true;};
          const t=db.transaction("operations","readwrite");
          const query=t.objectStore("operations").index("at").openCursor(null,"prev");
          let n=0;
          query.onsuccess=()=>{
            const cursor=query.result;
            if(!cursor)return;
            const r=cursor.value as Operation;
            if(!validRow(r)||r.at<cut || r.at>Date.now()+5000 || ++n>MAX_ROWS)cursor.delete();
            else accept(r);
            cursor.continue();
          };
          t.onabort=t.onerror=()=>fail();
          t.oncomplete=()=>{done();this.flush();};
        };
      });
    } catch {this.failure=true;}
  }
  enqueue(id:string,row:Operation|null){
    if(this.closed||this.failure)return;
    this.writeBuffer.set(id,row);
    if(this.timer===undefined) this.timer=window.setTimeout(()=>this.flush(),180);
  }
  flush(){
    if(this.timer!==undefined)window.clearTimeout(this.timer);
    this.timer=undefined;
    if(!this.db||!this.writeBuffer.size)return;
    try{
      const tx=this.db.transaction("operations","readwrite");
      const store=tx.objectStore("operations");
      for(const [id,row]of this.writeBuffer) {if(row)store.put(row);else store.delete(id)}
      this.writeBuffer.clear();
      tx.onabort=tx.onerror=()=>{this.failure=true;};
    }catch{this.failure=true;}
  }
  stop(){this.flush();this.closed=true;this.db?.close();this.db=undefined;this.writeBuffer.clear()}
}
const MAX_ROWS=50000;
const RECENT=800;
export class EvidenceLedger {
  private rows=new Map<string,Operation>();
  private journal=new LocalJournal();
  private recent=new Map<string,Operation>();
  private peerRows=new Map<string,Operation>();
  private peerRevision=0;
  get peersVersion(){return this.peerRevision}
  reports(){return Array.from(this.peerRows.values())}
  private active=new Map<string,Operation>();
  private subscribers=new Set<()=>void>();
  private clock=0;
  private readonly openAt=Date.now();
  private serial=0;
  private generation=Math.random().toString(36).slice(2);
  private closed=false;
  private dirty=false;
  private notifyTimer?:number;
  private changedIds=new Set<string>();
  private liveRows:Operation[]=[];
  private lastLiveCheck=0;
  clipped=false;
  constructor(readonly root:string, readonly config:string, readonly win:boolean, private watch:()=>string[]=()=>[]) {}
  get memoryOnly(){return this.journal.failure}
  async load(scope:string){
    await this.journal.open(scope,row=>{
      if(!this.closed&&!this.rows.has(row.id)){
        const past={...row,past:true};this.rows.set(row.id,past);
        if(row.peer){this.peerRows.set(row.id,past);this.peerRevision++}
      }
    }, Date.now()-7*DAY);
    if(!this.closed){this.dirty=true;this.emit()}
  }
  listen(fn:()=>void){this.subscribers.add(fn);return ()=>{this.subscribers.delete(fn)}}
  get size(){return this.rows.size}
  get(id:string){return this.rows.get(id)}
  list(){return [...this.rows.values()].filter(r=>!r.joined).sort((a,b)=>a.at-b.at)}
  latest(actor:string,op?:string){
    let best:Operation|undefined;
    for(const e of this.rows.values())if(e.actor===actor&&(!op||e.op===op)&&!e.joined&&(!best||e.at>best.at))best=e;
    return best;
  }
  private emit(){
    if(this.closed)return;
    this.dirty=true;
    if(this.notifyTimer!==undefined)return;
    this.notifyTimer=window.setTimeout(()=>{
      this.notifyTimer=undefined;
      this.live();
      for(const fn of this.subscribers)fn();
      this.changedIds.clear();
    },55);
  }
  changed(){return Array.from(this.changedIds,id=>this.rows.get(id)!).filter(r=>r&&!r.joined)}
  ingest(context:TraceScope, x:unknown):Operation[]{
    return this.apply(this.project(context,x));
  }
  project(context:TraceScope, x:unknown):Operation[]{
    if(this.closed)return [];
    const now=Date.now(),at=context.at??now;
    if(at<now-7*DAY||at>now+5000)return [];
    const c={...context,at,root:this.root,config:this.config,win:this.win,
      past:context.past||at<this.openAt-2000,seq:context.seq||this.generation+"-"+ ++this.serial};
    const out=plan<Operation[]>("trace-parse",[c,x]);
    if(out.length>1){
      const batch=out[0].call||out[0].id;
      for(const r of out)r.batch ||= batch;
    }
    return out;
  }
  // A check-in is a declaration. It never goes to the vault adapter or a
  // command handler. Reject the entire batch before exposing a partial result.
  checkIn(actor:string,items:unknown[]):number{
    if(this.closed||!items.length||items.length>128)return -1;
    const batch:Operation[]=[];
    for(const raw of items){
      if(!raw||typeof raw!=="object"||Array.isArray(raw))return -1;
      const event=raw as TraceData;
      if(event.is_test||event.is_local_edit)return -1;
      const at=eventTime(event.at??event.timestamp);
      const out=this.project({actor,via:"report",at,local:true,checkin:true},event);
      if(!out.length||out.some(r=>!r.peer||r.evidence!=="declared"))return -1;
      batch.push(...out);
    }
    this.apply(batch);
    return items.length;
  }
  apply(out:Operation[]):Operation[]{
    if(this.closed)return [];
    const accepted:Operation[]=[];
    for(const r of out){
      if(!validRow(r)||r.at<Date.now()-7*DAY||r.at>Date.now()+5000)continue;
      const near=new Map<string,Operation>();
      const old=this.rows.get(r.id);if(old)near.set(old.id,old);
      const consider=(e:Operation)=>{
        if((r.call&&r.call===e.call) || (r.request&&r.request===e.request) ||
          (r.handoff&&r.handoff===e.handoff) ||
          (r.op==="turn"&&!pending(r)&&r.session===e.session&&pending(e)) ||
          (r.path&&(r.path===e.path||r.previous===e.path||e.previous===r.path)&&Math.abs(r.at-e.at)<125000))near.set(e.id,e);
      };
      for(const e of this.recent.values())consider(e);
      for(const e of this.active.values())consider(e);
      if(r.path){
        for(const e of near.values())if(e.previous)for(const x of this.recent.values()){
          if(x.path===e.previous&&Math.abs(x.at-e.at)<125000)near.set(x.id,x);
        }
      }
      if(r.handoff)for(const e of this.rows.values())if(e.handoff===r.handoff)consider(e);
      if(!r.call && r.session && r.via==="hook" && !pending(r)){
        // Some hook protocols omit an invocation id. A unique open
        // operation in that session can close, competing requests cannot.
        const matches=[...this.active.values()].filter(e=>e.actor===r.actor&&e.session===r.session&&!e.call&&
          e.path===r.path&&e.op===r.op&&e.tool===r.tool&&e.at<=r.at&&e.via===r.via);
        if(matches.length===1){r.id=matches[0].id;near.set(r.id,matches[0])}
      }
      const edits=plan<Operation[]>("trace-reconcile",[r,[...near.values()]]);
      for(const e of edits){
        if(!validRow(e))continue;
        this.rows.set(e.id,e);
        if(e.peer){this.peerRows.set(e.id,e);this.peerRevision++}
        this.recent.delete(e.id);this.recent.set(e.id,e);
        if(this.recent.size>RECENT)this.recent.delete(this.recent.keys().next().value!);
        if(pending(e)&&!e.past)this.active.set(e.id,e);else this.active.delete(e.id);
        this.journal.enqueue(e.id,e);
        this.changedIds.add(e.id);
        accepted.push(e);
      }
    }
    if(accepted.length){
      this.emit();
      if(this.rows.size>MAX_ROWS)this.prune(Date.now(),true);
    }
    return accepted;
  }

  enrichEffect(id:string,delta:Partial<Operation>,manual:boolean){
    const old=this.rows.get(id);
    if(!old||old.via!=="vault"||this.closed)return;
    const next:Operation={...old,...delta};
    if(manual&&old.evidence==="unknown"&&!old.ambiguous){
      next.actor="human";next.via="editor";next.evidence="correlated";
    }else if(manual&&old.actor!=="human"){
      next.actor="unknown";next.evidence="unknown";next.ambiguous=true;
    }
    this.rows.set(id,next);this.recent.set(id,next);
    this.journal.enqueue(id,next);this.changedIds.add(id);this.emit();
  }
  live(now=Date.now()):readonly Operation[]{
    if(!this.dirty&&now-this.lastLiveCheck<1000)return this.liveRows;
    this.dirty=false;this.lastLiveCheck=now;
    const pool=[...this.active.values()].sort((a,b)=>a.at-b.at);
    if(!pool.length)return this.liveRows=[];
    this.liveRows=plan<Operation[]>("trace-live",[pool,now]);
    return this.liveRows;
  }
  release(actor:string,now=Date.now()){
    for(const e of this.active.values()){
      if(e.actor!==actor)continue;
      this.active.delete(e.id);
      const ended={...e,state:"unknown" as const,at:now};
      this.rows.set(e.id,ended);this.recent.set(e.id,ended);this.journal.enqueue(e.id,ended);
    }
    this.emit();
  }
  summary(hours=168,path="",actor="",now=Date.now(),peer=""):TraceSummary {
    const day=new Date(now);day.setHours(0,0,0,0);
    const since=now-Math.max(1,Math.min(168,hours))*3600000;
    const rows=[...this.rows.values()].filter(e=>!e.joined&&e.at>=since);
    return plan<TraceSummary>("trace-stats",{rows,now,since,path,actor,peer,watch:this.watch(),
       day:day.valueOf(),offset:-new Date(now).getTimezoneOffset()*60000});
  }
  prune(now=Date.now(),overflow=false){
    if(!overflow&&now-this.clock<60000)return;
    this.clock=now;
    const expired=new Set<string>();
    for(const r of this.rows.values()){
      if(r.at<now-7*DAY)expired.add(r.id);
      else if(this.active.has(r.id)&&now-r.at>DAY)this.active.delete(r.id);
    }
    if(overflow&&this.rows.size-expired.size>MAX_ROWS){
      this.clipped=true;
      for(const r of [...this.rows.values()].sort((a,b)=>a.at-b.at).slice(0,this.rows.size-MAX_ROWS+500))expired.add(r.id);
    }
    for(const k of expired){
      if(this.peerRows.delete(k))this.peerRevision++;
      this.recent.delete(k);this.rows.delete(k);this.active.delete(k);this.journal.enqueue(k,null);
    }
    if(expired.size)this.emit();
  }
  close(){
    if(this.notifyTimer!==undefined)window.clearTimeout(this.notifyTimer);
    this.closed=true;
    this.subscribers.clear();this.journal.stop();this.rows.clear();this.peerRows.clear();this.recent.clear();this.active.clear();this.liveRows=[];
  }
}
