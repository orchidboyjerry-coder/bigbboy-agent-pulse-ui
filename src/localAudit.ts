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
const humanName=(value:unknown):value is string=>typeof value==="string"&&/^[\p{L}\p{N} ._()-]{1,52}$/u.test(value)&&
  !/^(?:sk-|ghp_|bearer |eyJh|[a-f\d]{30})/i.test(value);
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
      this.grant.hands=config.hands===true;
      this.grant.revoked=handIds.filter(id=>Array.isArray(config.revoked)&&config.revoked.includes(id));
      this.grant.clients=[];
      for(const entry of Array.isArray(config.clients)?config.clients:[]){
        const {id,name,host,kind}=entry;
        if(!/^client-[0-9a-f-]{36}$/.test(id)||!humanName(name)||!principalHosts.includes(host)||!["mcp","local"].includes(kind))continue;
        this.grant.clients.push({id,name,host,kind});
        if(/^[0-9a-f]{64}$/.test(config.keys?.[id]))this.grant.keys[id]=config.keys[id];
      }
      for(const id of [...handIds,...brains])if(/^[0-9a-f]{64}$/.test(config.keys?.[id]))this.grant.keys[id]=config.keys[id];
    }catch{this.grantsReadable=false;this.grant={hands:false,keys:{}}}
  }
  get hands(){return this.grant.hands}
  get enabled(){return this.hands||Object.keys(this.grant.keys).length>0}
  get clients():readonly AuditClient[]{return this.grant.clients??[]}
  allowed(id:string){return !!this.grant.keys[id]}
  private label(id:string){return this.clients.find(e=>e.id===id)}
  issue(name:string,host:string,kind:"mcp"|"local"="mcp"){
    name=name.trim();
    if(!humanName(name)||!principalHosts.includes(host)||!["mcp","local"].includes(kind)||
      this.clients.some(c=>c.name.toLowerCase()===name.toLowerCase()&&this.allowed(c.id)))throw Error("invalid client");
    const id="client-"+cryptoAPI().randomUUID(),entry={id,name,host,kind};
    this.persist({...this.grant,keys:{...this.grant.keys,[id]:cryptoAPI().randomBytes(32).toString("hex")},clients:[...this.clients,entry]});
    this.changed();return id;
  }
  revoke(id:string){
    if(!this.allowed(id))return;
    const keys={...this.grant.keys};delete keys[id];
    const revoked=new Set(this.grant.revoked);
    if(handIds.includes(id))revoked.add(id);
    this.persist({...this.grant,keys,revoked:[...revoked]});
    if(handIds.includes(id))this.detach(id);
    this.states.delete(id);this.users.delete(id);this.telemetry.delete(id);this.changed();
  }
  setHand(id:string,on:boolean){
    if(!this.hands||!handIds.includes(id))throw Error("unapproved");
    if(!on)return this.revoke(id);
    if(this.allowed(id))return;
    this.persist({...this.grant,keys:{...this.grant.keys,[id]:cryptoAPI().randomBytes(32).toString("hex")},revoked:this.grant.revoked?.filter(name=>name!==id)});
    this.states.delete(id);this.reconcile();this.changed();
  }
  private binding(id:string){
    const client=this.label(id);
    return {actor:client?.host??id,principal:id,caller:client?.name??id};
  }
  refused(id:string|undefined,route:string,code:number){
    if(this.stopped)return;
    const binding=id&&this.allowed(id)?this.binding(id):{actor:"unknown"};
    this.ledger.ingest({...binding,via:"gateway"},{op:"access",status:code===403||code===401?"refused":"failed",reason:"http-"+code,
        protocol:route==="/audit/mcp"?"mcp":route==="/audit/rest"?"rest":"report"});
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
  setHands(enabled:boolean){
    const keys={...this.grant.keys};
    for(const id of handIds){
      if(enabled&&!this.grant.revoked?.includes(id))keys[id] ||= cryptoAPI().randomBytes(32).toString("hex");
      else delete keys[id];
    }
    this.persist({...this.grant,hands:enabled,keys});
    if(!enabled)for(const id of handIds)this.detach(id);
    else this.reconcile();
    this.changed();
  }
  setBrain(id:string,enabled:boolean){
    if(!brains.includes(id))throw Error("channel");
    const keys={...this.grant.keys};
    if(enabled)keys[id] ||= cryptoAPI().randomBytes(32).toString("hex");else delete keys[id];
    this.persist({...this.grant,keys});
    this.users.delete(id);this.states.delete(id);
    this.changed();
  }
  copy(id:string):Promise<void>{
    if(!this.allowed(id)||!this.bound)return Promise.reject(Error("offline"));
    return navigator.clipboard.writeText(this.grant.keys[id]);
  }
  credential(token:string){
    if(this.stopped||!this.port||token.length!==64)return;
    const given=Buffer.from(token,"utf8");
    for(const [id,key] of Object.entries(this.grant.keys)){
      if(handIds.includes(id)&&!this.hands)continue;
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
      if(!handIds.includes(h.id)||h.status==="searching"||!this.allowed(h.id))continue;
      if(!h.detected||!h.enabled){
        if(this.hooked.has(h.id))this.detach(h.id);
        continue;
      }
      if(this.hooked.has(h.id)||this.states.has(h.id))continue;
      const state=this.profiles.install(h.id,this.port,this.grant.keys[h.id]);
      this.states.set(h.id,state);this.mode.set(h.id,state);
      if(["hookOnly","waitingTrust"].includes(state))this.hooked.add(h.id);
    }
  }
  receive(id:string,route:string,input:Buffer,media:string):number{
    if(this.stopped||!this.grant.keys[id])return -2;
    const now=Date.now(),client=this.label(id),binding=this.binding(id);
    let accepted=0;
    const data=route.startsWith("/v1/")?undefined:json(input);
    if(route.startsWith("/v1/")){
      if(!["claude-code","gemini-cli"].includes(id)||!this.hooked.has(id)||this.needsTelemetry(id))return -2;
      if(route!=="/v1/logs")return 0;
      const items=logs(input,media);
      if(!Array.isArray(items))return -1;
      for(const x of items){
        const at=eventTime(x.at,now);
        accepted+=this.ledger.ingest({...binding,at,via:"otel",past:at<now-30000},x).length;
      }
      this.telemetry.add(id);
    }else if(handIds.includes(id)&&route==="/event"&&this.hooked.has(id)&&Array.isArray(data)&&data.every(r=>r?.via==="hook")){
      if(!this.hands)return -2;
      if(!Array.isArray(data)||data.length>256)return -1;
      const c={at:now,via:"hook",...binding,root:this.ledger.root,config:this.ledger.config,win:this.ledger.win,seq:cryptoAPI().randomUUID()};
      accepted=this.ledger.apply(plan<Operation[]>("trace-hook",[c,data])).length;
    }else{
      if(!client&&!this.brainEnabled(id)&&!handIds.includes(id))return -2;
      const x=data;
      let items=Array.isArray(x)?x:[x];
      if(!items.length||items.length>128||items.some(x=>!x||typeof x!=="object"||x.is_test||x.is_local_edit))return -1;
      items=items.map(original=>{
        const row={...original};
        for(const key of ["client","issuer","principal","caller","actor_id","delegator","credential","host","brain","bot_id","who","parent_host"])delete row[key];
        row.actor=binding.actor;
        if(client?.kind==="mcp"){row.channel=client.name;row.protocol="mcp";row.server=client.name}
        if(client?.kind==="local"){row.agent=client.name;row.client_id=client.name}
        return row;
      });
      const via:Origin=route==="/audit/mcp"?"mcp":route==="/audit/rest"?"rest":"report";
      if(route==="/check-in"){
        accepted=this.ledger.checkIn(binding.actor,items,binding);
        if(accepted<0)return accepted;
      }else {
       const validated:Operation[]=[];
       for(const item of items){
        // Caller-supplied paths and results remain declarations. No tool is executed here.
        const at=eventTime(item.at??item.timestamp,now);
        const event=via==="report"?item:{...item,protocol:via};
        if(via==="rest"&&typeof item.path==="string"&&item.path.startsWith("/vault/")){
          event.path=decodeURIComponent(item.path.slice(7));
        }
        const batch=this.ledger.project({...binding,via,at,local:true},event);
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
