import { type EvidenceLedger, type Operation, type TraceData, type Origin, eventTime } from "./evidenceLedger";
import { byteBuffer,kernel,plan } from "./pulseKernel";
import { ProfileManager, replaceLocal, handIds, type LinkState } from "./hostProfiles";
import { desktopModule } from "./desktop";
import type { LocalChannel } from "./eventServer";
import type { HostSnapshot } from "./hostModel";
const disk=()=>desktopModule<typeof import("node:fs")>("node:fs");
const cryptoAPI=()=>desktopModule<typeof import("node:crypto")>("node:crypto");
const brains=["grok","chatgpt","claude"];
export type AuditClient={ id:string;host:string;name:string;kind:"mcp"|"local" };
type Grant={hands:boolean;keys:Record<string,string>;clients?:AuditClient[];revoked?:string[]};
type GrantView={enabled:string[];revoked?:string[];clients?:AuditClient[];hands:boolean;detach:string[];reset:string[];reconcile:boolean};
type Binding={actor:string;principal?:string;caller?:string};
type Decision={mode:"deny"|"invalid"|"discard"|"otel"|"hook"|"checkin"|"declarations";binding:Binding;via:Origin;items:TraceData[]};
export const principalHosts=[...brains,...handIds];
function json(body:Buffer):unknown {return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(body))}
function logs(data:Buffer,media:string):TraceData[] {
  if(media==="application/json")return plan<TraceData[]>("trace-otel",json(data));
  if(media!=="application/x-protobuf")throw Error("media");
  const mod=kernel();byteBuffer(data.length).set(data);
  const size=mod.trace_otlp(data.length),result=new Uint8Array(mod.memory.buffer,mod.result(),size);
  try{return JSON.parse(new TextDecoder().decode(result))}finally{result.fill(0)}
}

// No public listener, vault adapter or command invocation on this interface.
// A credential identifies the channel, not the person or model behind it.
export class LocalAudit implements LocalChannel{
  private grant:Grant={hands:false,keys:{}};
  private states=new Map<string,LinkState>();
  private file:string;
  private prior?:string;
  private port=0;
  private stopped=false;
  private readonly hooked=new Set<string>();
  private users=new Set<string>();
  private telemetry=new Set<string>();
  private mode=new Map<string,LinkState>();
  private grantsReadable=true;
  constructor(private ledger:EvidenceLedger,private hosts:()=>readonly HostSnapshot[],private changed:()=>void,
    private profiles=new ProfileManager(ledger.root,ledger.config)){
    this.file=desktopModule<typeof import("node:path")>("node:path").join(profiles.directory,"channels.json");
    try{
      if(!disk().existsSync(this.file))return;
      if(!disk().lstatSync(this.file).isFile())throw Error("profile");
      this.prior=disk().readFileSync(this.file,"utf8");
      const config=JSON.parse(this.prior);
      const enabled=Object.keys(config.keys??{}).filter(id=>/^[0-9a-f]{64}$/.test(config.keys[id]));
      const state=plan<GrantView>("trace-grant",{action:"read",enabled,hands:config.hands,revoked:config.revoked,clients:config.clients});
      this.grant={hands:state.hands,revoked:state.revoked,clients:state.clients,
        keys:Object.fromEntries(state.enabled.map(id=>[id,config.keys[id]]))};
    }catch{this.grantsReadable=false;this.grant={hands:false,keys:{}}}
  }
  get hands(){return this.grant.hands}
  get enabled(){return this.hands||Object.keys(this.grant.keys).length>0}
  get clients():readonly AuditClient[]{return this.grant.clients??[]}
  allowed(id:string){return !!this.grant.keys[id]}
  // No key bytes are sent to the policy engine. Persist key changes before
  // notifying listeners or modifying any owned integration.
  private change(action:string,payload:object){
    const update=plan<GrantView|null>("trace-grant",{action,hands:this.hands,clients:this.clients,
      enabled:Object.keys(this.grant.keys),revoked:this.grant.revoked,...payload});
    if(!update)throw Error("invalid channel");
    const keys=Object.fromEntries(update.enabled.map(id=>[id,this.grant.keys[id]??cryptoAPI().randomBytes(32).toString("hex")]));
    this.persist({keys,clients:update.clients,revoked:update.revoked,hands:update.hands});
    for(const id of update.reset){this.states.delete(id);this.telemetry.delete(id);this.users.delete(id)}
    for(const id of update.detach)this.detach(id);
    if(update.reconcile)this.reconcile();
    this.changed();
  }
  issue(name:string,host:string,kind:"mcp"|"local"="mcp"){
    const id="client-"+cryptoAPI().randomUUID();
    this.change("issue",{id,entry:{id,name,host,kind}});return id;
  }
  revoke(id:string){this.change("revoke",{id})}
  setHand(id:string,on:boolean){this.change("hand",{id,on})}
  setHands(on:boolean){this.change("hands",{on})}
  setBrain(id:string,on:boolean){this.change("brain",{id,on})}
  refused(id:string|undefined,route:string,code:number){
    if(this.stopped)return;
    const {binding,event}=plan<{binding:Binding;event:TraceData}>("trace-denied",{id,clients:this.clients,allowed:!!id&&this.allowed(id),route,code});
    this.ledger.ingest({...binding,via:"gateway"},event);
  }
  get bound(){return this.port}
  get profileReady(){return this.grantsReadable}
  brainEnabled(id:string){return brains.includes(id)&&!!this.grant.keys[id]}
  state(id:string):LinkState{return this.states.get(id)??(this.brainEnabled(id)?"ready":"off")}
  needsTelemetry(id:string){return this.mode.get(id)==="hookOnly"}
  hasTelemetry(id:string){return this.telemetry.has(id)}
  connected(id:string){return this.users.has(id)}
  private persist(next:Grant){
    if(!this.grantsReadable)throw Error("profile");
    const d=this.profiles.directory;
    disk().mkdirSync(d,{recursive:true,mode:0o700});
    if(!disk().lstatSync(d).isDirectory())throw Error("profile");
    const text=JSON.stringify(next);
    replaceLocal(this.file,this.prior,text);
    this.grant=next;this.prior=text;
  }
  copy(id:string):Promise<void>{
    if(!this.allowed(id)||!this.bound)return Promise.reject(Error("offline"));
    return navigator.clipboard.writeText(this.grant.keys[id]);
  }
  credential(token:string){
    if(this.stopped||!this.port||token.length!==64)return;
    const given=Buffer.from(token,"utf8");
    for(const [id,key] of Object.entries(this.grant.keys)){
      if(given.length===key.length&&cryptoAPI().timingSafeEqual(given,Buffer.from(key)))return id;
    }
    return;
  }
  online(port:number){
    if(this.stopped)return;
    if(this.port!==port){
      for(const id of this.hooked)this.detach(id);
      this.port=port;
    }
    this.reconcile();this.changed();
  }
  private detach(id:string){
    this.users.delete(id);this.mode.delete(id);this.hooked.delete(id);this.telemetry.delete(id);
    if(!this.profiles.remove(id))this.states.set(id,"conflict");else this.states.delete(id);
  }
  reconcile(){
    if(this.stopped||!this.port||!this.hands)return;
    for(const h of this.hosts()){
      const action=plan<string>("trace-link",{id:h.id,enabled:h.enabled,detected:h.detected,status:h.status,
        allowed:this.allowed(h.id),hooked:this.hooked.has(h.id),configured:this.states.has(h.id)});
      if(action==="detach")this.detach(h.id);
      if(action!=="install")continue;
      const state=this.profiles.install(h.id,this.port,this.grant.keys[h.id]);
      this.states.set(h.id,state);this.mode.set(h.id,state);
      if(["hookOnly","waitingTrust"].includes(state))this.hooked.add(h.id);
    }
  }
  receive(id:string,route:string,input:Buffer,media:string):number{
    if(this.stopped||!this.grant.keys[id])return -2;
    const now=Date.now();
    let accepted=0;
    const data=route.startsWith("/v1/")?undefined:json(input);
    const {mode,binding,items,via}=plan<Decision>("trace-authorize",{id,clients:this.clients,allowed:this.allowed(id),
      hands:this.hands,hooked:this.hooked.has(id),hookOnly:this.needsTelemetry(id),route,data});
    if(mode==="deny")return -2;
    if(mode==="invalid")return -1;
    if(mode==="discard")return 0;
    if(mode==="otel"){
      const items=logs(input,media);
      if(!Array.isArray(items))return -1;
      for(const x of items){
        const at=eventTime(x.at,now);
        accepted+=this.ledger.ingest({...binding,at,via:"otel",past:at<now-30000},x).length;
      }
      this.telemetry.add(id);
    }else if(mode==="hook"){
      const c={at:now,via:"hook",...binding,root:this.ledger.root,config:this.ledger.config,win:this.ledger.win,seq:cryptoAPI().randomUUID()};
      accepted=this.ledger.apply(plan<Operation[]>("trace-hook",[c,data])).length;
    }else{
      if(mode==="checkin"){
        accepted=this.ledger.checkIn(binding.actor,items,binding);
        if(accepted<0)return accepted;
      }else {
       const validated:Operation[]=[];
       for(const item of items){
        // Caller-supplied paths and results remain declarations. No tool is executed here.
        const at=eventTime(item.at??item.timestamp,now);
        const batch=this.ledger.project({...binding,via,at,local:true},item);
        if(!batch.length)return -1;
        validated.push(...batch);
       }
       this.ledger.apply(validated);accepted=items.length;
      }
    }
    this.users.add(id);this.states.set(id,"receiving");this.changed();
    return accepted;
  }
  stop(){
    this.stopped=true;
    for(const id of [...this.hooked])this.detach(id);
    this.port=0;
  }
}
