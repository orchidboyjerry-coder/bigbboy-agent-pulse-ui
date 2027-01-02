import { plan } from "./pulseKernel";

export const isWrite=(op:string)=>["write","modify","create","delete","move","rename","copy","install","update","uninstall","config"].includes(op);
export const DAY = 86400000;
export const HANDS = ["codex", "claude-code", "cursor", "gemini-cli", "windsurf", "opencode", "aider", "copilot"];
export type Evidence = "direct" | "correlated" | "declared" | "inferred" | "unknown";
export type Origin = "gateway" | "vault" | "config" | "editor" | "codex" | "session" | "hook" | "otel" | "report" | "mcp" | "rest" | "uri" | "status" | "inventory" | "signature" | "alert" | "daemon";
export type RowState = "limited" | "paused" | "intent" | "waiting" | "running" | "success" | "failed" | "refused" | "interrupted" | "unknown";
export type TraceData = Record<string, unknown>;
export interface SourceInfo {principal?:string;caller?:string;device?:string;collaborator?:string;automation?:string;location?:"local"|"other"}
export interface Hunk {oldLine:number;newLine:number;before:number;after:number;kind:"add"|"delete"|"modify"}
export interface Operation extends SourceInfo {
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
export interface TraceAlert {caller?:string;otherName?:string;op?:string;otherOp?:string;declared?:boolean;prior?:string; id:string;at:number;actor:string;path:string;kind:string;other:string }
export interface TraceSummary {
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
  private immutable=new Map<string,Receipt|null>();
  private timer?:number;
  async open(scope:string, accept:(row:Operation)=>void,restore:(row:Receipt)=>void,cut:number) {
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
              if(!validRow(r)||r.at<cut||r.at>Date.now()+5000||++n>MAX_ROWS)cursor.delete();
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
const MAX_ROWS=50000;
const RECENT=800;
export class EvidenceLedger {
  private trail=new Map<string,Receipt>();
  receipts(){return [...this.trail.values()].sort((a,b)=>a.at-b.at)}
  private append(e:Operation){
    if(e.joined||e.via==="status"||e.via==="inventory"||e.op==="open")return;
    const receiptId=[e.id,e.state,e.phase,e.principal,e.actor,e.evidence,e.op,e.at,e.model,e.tokens,e.duration,
      e.added,e.removed,e.afterHash,e.applied,e.delegator,e.ambiguous].join("|");
    if(this.trail.has(receiptId))return;
    const snapshot=Object.freeze({...e,receiptId});
    this.trail.set(receiptId,snapshot);this.journal.append(receiptId,snapshot);
  }
  private rows=new Map<string,Operation>();
  private journal=new LocalJournal();
  private recent=new Map<string,Operation>();
  private peerRows=new Map<string,Operation>();
  private peerRevision=0;
  get peersVersion(){return this.peerRevision}
  reports(){return Array.from(this.peerRows.values())}
  private turnInfo=new Map<string,Partial<Operation>>();
  private metadata(r:Operation){
    if(!r.session||!r.turn||r.evidence==="declared"||r.via==="vault")return;
    const id=[r.actor,r.session,r.turn].join("|"),context=this.turnInfo.get(id)??{};
    for(const key of ["model","trigger","effort","tier","parentSession","parentTurn"] as const){
      if(r[key]&&(r.op==="model"||r.op==="turn"||r.op==="usage"))context[key]=r[key];
      if(!r[key]&&context[key])r[key]=context[key];
    }
    if(Object.keys(context).length){
      this.turnInfo.set(id,context);
      if(this.turnInfo.size>1024)this.turnInfo.delete(this.turnInfo.keys().next().value!);
    }
  }
  private active=new Map<string,Operation>();
  private subscribers=new Set<()=>void>();
  private clock=0;
  private recentWarnings=new Map<string,number>();
  conflicts(changes:Operation[],now=Date.now()){
    const changed=new Set(changes.filter(r=>!r.past&&r.path&&r.state==="success"&&
      (r.op==="read"||r.op==="image"||isWrite(r.op))&&now-r.at<120000).map(r=>r.path));
    if(!changed.size)return [];
    const rows=[...this.rows.values()].filter(e=>!e.joined&&e.path&&changed.has(e.path)&&now-e.at<120000)
      .sort((a,b)=>a.at-b.at);
    const alerts=plan<TraceAlert[]>("trace-collisions",rows);
    for(const [k,at] of this.recentWarnings)if(now-at>120000)this.recentWarnings.delete(k);
    return alerts.filter(a=>{
      const key=a.id+"|"+a.kind+"|"+a.prior;
      if(this.recentWarnings.has(key)||!changes.some(v=>v.id===a.id||v.id===a.prior))return false;
      this.recentWarnings.set(key,a.at);return true;
    });
  }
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
  restored:Promise<void>=Promise.resolve();
  async load(scope:string){
    this.restored=this.journal.open(scope,row=>{
      if(!this.closed&&!this.rows.has(row.id)){
        const past={...row,past:true};this.rows.set(row.id,past);
        if(row.peer){this.peerRows.set(row.id,past);this.peerRevision++}
      }
    },row=>{
      if(!this.closed&&!this.trail.has(row.receiptId))this.trail.set(row.receiptId,Object.freeze({...row,past:true}));
    }, Date.now()-7*DAY);
    await this.restored;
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
  checkIn(actor:string,items:unknown[],binding:SourceInfo={}):number{
    if(this.closed||!items.length||items.length>128)return -1;
    const batch:Operation[]=[];
    for(const raw of items){
      if(!raw||typeof raw!=="object"||Array.isArray(raw))return -1;
      const event=raw as TraceData;
      if(event.is_test||event.is_local_edit)return -1;
      const at=eventTime(event.at??event.timestamp);
      const out=this.project({...binding,actor,via:"report",at,local:true,checkin:true},event);
      if(!out.length||out.some(r=>(!r.peer&&!r.principal)||r.evidence!=="declared"))return -1;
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
      this.metadata(r);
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
        this.append(e);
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
      if(this.rows.size>MAX_ROWS||this.trail.size>MAX_ROWS)this.prune(Date.now(),true);
    }
    return accepted;
  }

  enrichEffect(id:string,delta:Partial<Operation>,manual:boolean){
    const old=this.rows.get(id);
    if(!old||old.via!=="vault"||this.closed)return;
    const next:Operation={...old,...delta};
    if(manual&&old.evidence==="unknown"&&!old.ambiguous){
      next.actor="human";next.location="local";next.via="editor";next.evidence="correlated";
    }else if(manual&&old.actor!=="human"){
      next.actor="unknown";next.evidence="unknown";next.ambiguous=true;
    }
    this.append(next);this.rows.set(id,next);this.recent.set(id,next);
    this.journal.enqueue(id,next);this.changedIds.add(id);this.emit();
    if(next.joined&&(next.op==="create"||next.op==="delete")){
      const motion=this.rows.get(next.joined);
      if(motion&&(motion.op==="move"||motion.op==="rename")&&!motion.afterHash)this.apply([motion]);
    }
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
      this.append(ended);this.rows.set(e.id,ended);this.recent.set(e.id,ended);this.journal.enqueue(e.id,ended);
    }
    this.emit();
  }
  summary(hours=168,path="",actor="",now=Date.now(),peer="",principal=""):TraceSummary {
    const day=new Date(now);day.setHours(0,0,0,0);
    const since=now-Math.max(1,Math.min(168,hours))*3600000;
    const rows=[...this.rows.values()].filter(e=>!e.joined&&e.at>=since&&(!principal||e.principal===principal));
    return plan<TraceSummary>("trace-stats",{rows,now,since,path,actor,peer,watch:this.watch(),
       day:day.valueOf(),offset:-new Date(now).getTimezoneOffset()*60000});
  }
  prune(now=Date.now(),overflow=false){
    if(!overflow&&now-this.clock<60000)return;
    this.clock=now;
    const drop=(id:string)=>{this.trail.delete(id);this.journal.append(id,null)};
    for(const [key,row] of this.trail)if(row.at<now-7*DAY)drop(key);
    if(this.trail.size>MAX_ROWS){
      this.clipped=true;
      for(const row of this.receipts().slice(0,this.trail.size-MAX_ROWS+500))drop(row.receiptId);
    }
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
    this.subscribers.clear();this.journal.stop();this.trail.clear();this.turnInfo.clear();this.recentWarnings.clear();this.rows.clear();this.peerRows.clear();this.recent.clear();this.active.clear();this.liveRows=[];
  }
}
