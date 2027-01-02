import {plan} from "./pulseKernel";
import {Notice} from "obsidian";
import {alertText} from "./operationReport";
import {BrainPeers} from "./brainPeers";
import type { App,TFile } from "obsidian";
import { EvidenceLedger,eventTime,HANDS,type LogSink,type Operation,type TraceData } from "./evidenceLedger";
import { LocalAudit } from "./localAudit";
import { VaultWitness } from "./vaultWitness";
import { HostSensors } from "./hostSensors";
import type { HostSnapshot } from "./hostModel";
import type { ConstellationSettings } from "./types";
import { isPathProtected } from "./types";
import { tr } from "./operationI18n";

export {isWrite} from "./evidenceLedger";
export type Participant={key:string;ports?:string[];host:string;kind:"thread"|"hand"|"role"|"brain"|"channel";peer?:string;channel?:string;title:string;glyph:string;state:"idle"|"read"|"write";mark:number;paths:string[]};
export type Owner=Pick<Participant,"key"|"mark"|"title">;
export type RailState={people:Participant[];owners:Record<string,Owner>};
export interface EyeWork {
  ongoing: readonly Operation[];
  completed?:Operation;
  until:number;
}
export class OperationMonitor {
  readonly book:EvidenceLedger;
  readonly witness:VaultWitness;
  readonly peers:BrainPeers;
  readonly audit?:LocalAudit;
  readonly sensors?:HostSensors;
  readonly eye:EyeWork={ongoing:[],until:0};
  rail:RailState={people:[],owners:{}};
  runningThreads:()=>string[]=()=>[];
  onRail?:()=>void;
  onPanel?:(active:boolean)=>void;
  private namedThreads="";
  private titles:Record<string,string>={};
  private titleRequest=0;
  private railSignature="";
  private namesAt=0;
  private syncRail(){
    if(this.ending)return;
    const now=Date.now(),threads=this.runningThreads();
    const hosts=this.hosts(),cx=hosts.find(h=>h.id==="codex"&&h.enabled&&h.detected);
    const signature=JSON.stringify([cx?.directory,threads]);
    if(signature!==this.namedThreads||now-this.namesAt>60000){
      if(signature!==this.namedThreads)this.titles={};
      this.namedThreads=signature;this.namesAt=now;
      const serial=++this.titleRequest;
      if(cx&&threads.length&&this.sensors)void this.sensors.titles(cx,threads).then(result=>{
        if(this.ending||serial!==this.titleRequest)return;
        this.titles=result;this.syncRail();
      }).catch(()=>{});
    }
    const view=this.peers.view;
    const rail=plan<RailState>("trace-rail",{
      scope:"graph",running:threads,now,titles:this.titles,local:threads.length?this.book.titles():{},
      hosts:hosts.map(h=>({id:h.id,enabled:h.enabled,detected:h.detected,name:h.name,role:h.role,roles:h.profile?.roles})),
      jobs:this.eye.ongoing,peers:view.peers,rays:view.rays
    });
    const next=JSON.stringify(rail);
    if(this.railSignature===next)return;
    this.railSignature=next;this.rail=rail;this.onRail?.();this.hostUpdated();
  }
  private ending=false;
  private surface?: (rows:Operation[])=>void;
  private openPanel?: (path?:string,peer?:string,principal?:string)=>void;
  private onError=false;
  private status="";
  private lastLive="";
  private unlisten:()=>void;
  private hostListeners=new Set<()=>void>();
  onHostsChanged(fn:()=>void){this.hostListeners.add(fn);return ()=>this.hostListeners.delete(fn)}
  private hostUpdated=()=>{if(!this.ending){for(const notify of this.hostListeners)notify()}};
  private settingsUpdated=()=>{this.onSettings();this.hostUpdated()};
  private lastProbe=0;
  private lastBad=new Set<string>();
  private lastScan?:string;
  constructor(private app:App,private prefs:()=>ConstellationSettings,desktop:boolean,
    private hosts:()=>readonly HostSnapshot[],private onSettings:()=>void){
    const adapter=app.vault.adapter as {getBasePath?:()=>string};
    const root=desktop?adapter?.getBasePath?.()??"":"";
    this.book=new EvidenceLedger(root,app.vault.configDir,desktop&&typeof process!=="undefined"&&process.platform==="win32",()=>prefs().watchPaths??[]);
    this.peers=new BrainPeers(app,this.book,hosts,()=>{
      this.syncRail();this.surface?.([]);this.settingsUpdated();
    });
    this.witness=new VaultWitness(app,this.book,()=>void this.peers.pluginsChanged().catch(()=>{}),p=>this.protected(p));
    if(desktop&&root){
      this.sensors=new HostSensors(this.book,this.settingsUpdated,()=>this.peers.logsChanged());
      this.audit=new LocalAudit(this.book,hosts,this.settingsUpdated);
    }
    this.unlisten=this.book.listen(()=>{this.peers.refresh();this.update(this.book.changed())});
  }
  start(changed:(rows:Operation[])=>void,open:(path?:string,peer?:string,principal?:string)=>void){
    this.surface=changed;this.openPanel=open;
    const ident=(this.app as unknown as {appId?:string}).appId;
    const key=this.book.root||(ident?ident+"|"+this.app.vault.getName():"");
    void this.book.load(key);
    void this.peers.pluginsChanged().catch(()=>{});
    if(this.sensors)void this.witness.configWatch();
  }
  open(path?:string,peer?:string,principal?:string){this.openPanel?.(path,peer,principal)}
  get hostList(){return this.hosts()}
  get language(){return this.prefs().language}
  label(key:string){return tr(this.prefs().language,key)}
  get degraded(){return this.onError||this.book.memoryOnly}
  get watched(){return this.prefs().watchPaths??[]}
  protected(p:string){return isPathProtected(p,this.prefs().protectedPaths)}
  readonly native:LogSink=(raw,scope)=>{
    if(this.ending)return;
    try{
      const wd=scope.cwd?.replace(/\\/g,"/").replace(/\/+$/,"");
      const project=wd?.split("/").pop();
      const updates=this.book.ingest({...scope,project,at:scope.at??Date.now()},raw);
      if(updates.length){
        this.lastProbe=Date.now();
        if(scope.actor==="codex")this.sensors?.noteSession(scope.session);
      }
    }catch{this.onError=true}
  };
  declared(row:unknown){
    if(this.ending||!row||typeof row!=="object")return;
    const raw=row as TraceData;
    this.book.ingest({actor:"external",via:"report",at:eventTime(raw.timestamp??raw.at),local:true},raw);
  }
  private update(changes:Operation[]){
    if(this.ending)return;
    const now=Date.now();
    if(changes.length){
      const alerts=this.book.conflicts(changes,now);
      if(alerts.length)new Notice(alerts.slice(-3).map(a=>this.label(a.kind)+" · "+alertText(this,a)+" · "+
         (this.protected(a.path)?this.label("missing"):a.path)).join("\n"),6500);
    }
    const known=new Set(this.hosts().filter(h=>h.enabled&&h.detected&&h.role==="hand"&&
      (h.evidence.includes("session")||!!h.process?.count||this.audit?.connected(h.id))).map(h=>h.id));
    const live=this.book.live(now).filter(r=>known.has(r.actor));
    const key=live.map(r=>r.id+"|"+r.state+"|"+r.path).join(",");
    const done=changes.filter(r=>known.has(r.actor)&&r.path&&!r.past&&r.state==="success"&&
      !r.ambiguous&&["direct","correlated"].includes(r.evidence)&&now-r.at<=20000&&r.op!=="delete"&&!r.joined).pop();
    const hadRecent=!!this.eye.completed;
    if(done){
      this.eye.completed=done;this.eye.until=now+3900;
    }else if(this.eye.completed&&(now>=this.eye.until||!known.has(this.eye.completed.actor)||
      changes.some(c=>c.id===this.eye.completed?.id&&c.ambiguous))){
      this.eye.completed=undefined;this.eye.until=0;
    }
    const changed=this.lastLive!==key;
    this.lastLive=key;
    this.eye.ongoing=live;
    this.syncRail();
    if(changes.length||changed||!!done||hadRecent!==!!this.eye.completed)this.surface?.(changes);
  }
  hostChange(){
    if(this.ending)return;
    this.hostUpdated();
    const all=this.hosts();
    if(!all.length||all.some(h=>h.status==="searching"))return;
    const mark=all.map(r=>[r.id,r.status,r.enabled,r.detectedAt,r.profile?.runs.length].join("-")).join("|");
    this.audit?.reconcile();this.peers.refresh();
    if(mark===this.status){this.syncRail();return}
    this.status=mark;
    for(const h of all)if(!h.enabled||!h.detected)this.book.release(h.id);
    if(this.sensors)void this.sensors.refresh(all,true).catch(()=>{this.onError=true});
    this.update([]);
  }
  baseline(file:TFile,text:string){this.witness.baseline(file,text)}
  health(records:{path:string;code:string}[]){
    const stamp=records.map(x=>x.code+"|"+x.path).join("\n");
    if(stamp===this.lastScan)return;
    this.lastScan=stamp;
    const next=new Set<string>();
    for(const r of records){
      const id=r.code+"|"+r.path;if(next.has(id))continue;next.add(id);
      if(!this.lastBad.has(id))this.book.ingest({actor:"unknown",via:"alert"},{op:"health",path:r.path,reason:r.code});
    }
    this.lastBad=next;
  }
  tick(){
    if(this.ending)return;
    const now=Date.now();
    this.book.prune(now);this.witness.prune(now);this.peers.refresh(false,now);
    if(this.eye.ongoing.length||this.eye.completed||now-this.lastProbe<20000)this.update([]);
    else this.syncRail();
    if(this.sensors)void this.sensors.refresh(this.hosts()).catch(()=>{this.onError=true});
  }
  stop(){
    this.ending=true;this.hostListeners.clear();this.unlisten();this.peers.stop();this.witness.stop();this.audit?.stop();this.sensors?.stop();this.book.close();
    this.surface=undefined;this.openPanel=undefined;this.onRail=this.onPanel=undefined;
    this.rail={people:[],owners:{}};this.titles={};this.titleRequest++;
  }
}
