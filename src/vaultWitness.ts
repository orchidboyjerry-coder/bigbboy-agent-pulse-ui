/// <reference lib="es2021.weakref" />
import {isSyncConflictName} from "./vaultHealth";
import { MarkdownView,TFile, type App, type TAbstractFile } from "obsidian";
import { plan } from "./pulseKernel";
import { desktopModule } from "./desktop";
import type { EvidenceLedger, TraceData, Operation, Hunk } from "./evidenceLedger";
import { observeNote, invalidateObservation, scanState } from "./scanReads";
import { detectSecretRisk } from "./nodeTelemetry";

interface Block {start:number;end:number;actor:string;chars:number}
interface Pair {minus?:string[];plus?:string[]}
export interface Contribution {
  total:number;blocks:Block[];agentAuthored:boolean;tagSource?:string;
  list:{actor:string;evidence:string;share:number;chars:number}[];
}
interface Summary {
  blocks:Block[];widths:number[];agentAuthored:boolean;tagSource?:string;
  hash:string; rows:string[]; properties:string[]; tags:string[]; links:string[]; signatures:string[]; cut:boolean;
}
const witness=<T>(op:string,args:object)=>plan<T>("trace-witness",{op,...args});
const limits=()=>witness<{bytes:number;lines:number;notes:number;previews:number}>("limits",{});
const digest=(body:string)=>plan<Summary>("trace-digest",body.replace(/\r\n/g,"\n"));
const disk=()=>desktopModule<typeof import("node:fs")>("node:fs");
const paths=()=>desktopModule<typeof import("node:path")>("node:path");

/** Never patch adapter methods. Consume actual Obsidian notifications and reuse the health scan. */
export class VaultWitness {
  private cap=limits();
  private snapshots=new Map<string,Summary>();
  private lines=0;
  private editor?:{path:string;at:number;hash?:string};
  private current=new Map<string,number>();
  private stamp=0;
  private closed=false;
  private watcher?:import("node:fs").FSWatcher;
  private queue=new Set<string>();
  private timer?:number;
  private configs=new Map<string,string>();
  configAvailable=false;
  private recentText=new Map<string,WeakRef<{request:Promise<string>}>>();
  private previews=new Map<string,{at:number;pairs:Pair[]}>();
  private signatures=new Map<string,string>();
  constructor(private app:App,private book:EvidenceLedger,private pluginsChanged?:()=>void,private protectedPath:(p:string)=>boolean=()=>false){}
  trustInput(e:Event){
    this.editor=undefined;
    if(!(e instanceof InputEvent)||!(e.target instanceof Element))return;
    const pane=e.target.closest(".markdown-source-view");
    const view=this.app.workspace.getActiveViewOfType(MarkdownView);
    const focused=!!pane&&!!e.target.closest(".cm-content,textarea")&&!!view?.containerEl.contains(pane);
    if(!view?.file||!witness<boolean>("input",{trusted:e.isTrusted,focused,inputType:e.inputType}))return;
    this.editor={path:view.file.path,at:Date.now()};
  }
  editorChange(path:string|undefined,getText:()=>string){
    const mark=this.editor;
    if(!mark||path!==mark.path)return;
    const text=getText();
    if(witness<boolean>("edit",{mark,path,len:text.length,now:Date.now()}))mark.hash=digest(text).hash;
    else this.editor=undefined;
  }
  private forget(path:string){
    const old=this.snapshots.get(path);
    if(old)this.lines-=old.rows.length;
    this.recentText.delete(path);
    this.snapshots.delete(path);
    return old;
  }
  private remember(path:string,d:Summary,file?:TFile){
    this.forget(path);this.snapshots.set(path,d);this.lines+=d.rows.length;
    const entry=file&&scanState(this.app).entries.get(file);
    if(entry&&!this.protectedPath(path)&&typeof WeakRef!=="undefined")this.recentText.set(path,new WeakRef(entry));
    while(this.lines>this.cap.lines||this.snapshots.size>this.cap.notes)this.forget(this.snapshots.keys().next().value!);
    const stamp=witness<{key:string;changed:boolean}>("signature",{prior:this.signatures.get(path),
      tag:d.agentAuthored,tagSource:d.tagSource,signatures:d.signatures});
    if(!stamp.changed)return;
    if(stamp.key)this.signatures.set(path,stamp.key);else this.signatures.delete(path);
    void this.book.restored.then(()=>{
      if(this.closed||this.snapshots.get(path)!==d)return;
      this.book.signatures(path,{signatures:d.signatures,agentAuthored:d.agentAuthored,tagSource:d.tagSource});
    });
  }
  baseline(file:TFile,body:string){
    if(this.closed||this.current.has(file.path)||this.snapshots.has(file.path)||body.length>this.cap.bytes)return;
    this.remember(file.path,digest(body),file);
  }
  async contribution(path:string):Promise<Contribution|undefined>{
    const file=this.app.vault.getAbstractFileByPath(path);
    if(this.closed||!(file instanceof TFile)||file.extension!=="md"||file.stat.size>this.cap.bytes)return;
    if(!this.snapshots.has(path)&&!this.current.has(path)){
      const body=await observeNote(this.app,file).catch(()=>undefined);
      if(body!==undefined&&file.path===path)this.baseline(file,body);
    }
    const d=this.snapshots.get(path);
    if(!d||d.cut||this.current.has(path)||this.closed)return;
    return this.book.contribution<Contribution>(path,{hash:d.hash,widths:d.widths,blocks:d.blocks,
      agentAuthored:d.agentAuthored,tagSource:d.tagSource});
  }
  preview(e:Operation){
    if(!e.path||this.protectedPath(e.path)||!witness<boolean>("retain",{now:Date.now(),at:e.at,known:!!this.book.get(e.id)}))return;
    return this.previews.get(e.id)?.pairs;
  }
  private async makePreview(e:Operation,hunks:Hunk[],d:Summary|undefined,prior:Promise<string>|undefined,body:string){
    if(!e.path||!hunks.length||this.protectedPath(e.path)||detectSecretRisk(body))return;
    const old=await prior?.catch(()=>undefined);
    if(this.closed||this.protectedPath(e.path)||old&&detectSecretRisk(old))return;
    const pairs=plan<Pair[]>("trace-preview",{old:old?.replace(/\r\n/g,"\n")??"",hash:d?.hash,new:body.replace(/\r\n/g,"\n"),hunks});
    this.previews.set(e.id,{at:e.at,pairs});
    while(this.previews.size>this.cap.previews)this.previews.delete(this.previews.keys().next().value!);
  }
  prune(now:number){
    for(const [id,v]of this.previews)if(!witness<boolean>("retain",{now,at:v.at,known:!!this.book.get(id)}))this.previews.delete(id);
  }
  view(file:TFile|null){
    if(this.closed||!file)return;
    const op=witness<string>("view",{extension:file.extension});
    this.book.ingest({via:"vault",actor:"unknown"},{op,path:file.path});
    if(file.extension==="md"&&file.stat.size<=this.cap.bytes&&!this.snapshots.has(file.path))
      void observeNote(this.app,file).then(body=>this.baseline(file,body)).catch(()=>{});
  }
  private delta(before:Summary,after:Summary){
    return plan<Partial<Operation>>("trace-delta",[before,after]);
  }
  change(file:TAbstractFile,op:"create"|"modify"|"delete"|"move",previous?:string){
    if(this.closed||!(file instanceof TFile))return;
    const p=file.path,at=Date.now(),snap:TraceData={op,path:p,previous};
    if(p.startsWith(this.app.vault.configDir+"/"))return;
    const path=previous||p;
    const prior=this.recentText.get(path)?.deref()?.request??scanState(this.app).entries.get(file)?.request;
    const row=()=>this.book.ingest({via:"vault",actor:"unknown",at},snap)
      .find(r=>r.via==="vault"&&r.path===p&&r.at===at);
    if(op==="delete"||op==="move"){
      const prev=this.forget(path);
      this.current.delete(path);this.signatures.delete(path);
      const seen=row();
      if(op==="move"){
        if(prev)this.remember(p,prev,file);
        if(seen)this.book.enrichEffect(seen.id,{added:0,removed:0},false);
      }else if(prev&&seen){
        const d=this.delta(prev,digest(""));
        this.book.enrichEffect(seen.id,d,false);
        if(d.hunks)void this.makePreview(seen,d.hunks,prev,prior,"").catch(()=>{});
      }
      return;
    }
    if(file.extension!=="md"||file.stat?.size>this.cap.bytes){
      this.forget(p);this.current.delete(p);row();
      return;
    }
    const seq=++this.stamp;
    this.current.set(p,seq);
    const before=this.snapshots.get(p)??(op==="create"?digest(""):undefined);
    const mark=this.editor?.path===p?this.editor:undefined;
    invalidateObservation(this.app,file);
    const seen=row();
    void observeNote(this.app,file).then(body=>{
      if(this.closed||this.current.get(p)!==seq||body.length>this.cap.bytes)return;
      const after=digest(body);
      const delta:Partial<Operation>=before?this.delta(before,after):{afterHash:after.hash};
      const human=witness<boolean>("save",{mark,hash:after.hash,path:p,now:at});
      if(this.editor===mark)this.editor=undefined;
      if(seen){
        this.book.enrichEffect(seen.id,delta,!!human);
        if(delta.hunks)void this.makePreview(seen,delta.hunks,before,prior,body).catch(()=>{});
      }
      this.remember(p,after,file);
      if(detectSecretRisk(body))this.book.ingest({via:"alert",actor:"unknown",at},{op:"risk",path:p});
      if(isSyncConflictName(file.basename)){
        this.book.ingest({via:"alert",actor:"unknown",at},{op:"conflict",path:p});
      }
    }).catch(()=>{}).finally(()=>{if(this.current.get(p)===seq)this.current.delete(p)});
  }
  // Only the configuration folder is watched on disk. Vault data continues
  // to flow through its native callbacks, without a second file-tree scan.
  async configWatch(){
    if(!this.book.root||this.closed)return;
    const fs=disk(),path=paths(),base=path.join(this.book.root,this.book.config);
    try{
      if(!(await fs.promises.lstat(base)).isDirectory())return;
      const start=async(dir:string)=>{
        const items=await fs.promises.readdir(path.join(base,dir),{withFileTypes:true}).catch(()=>[]);
        for(const item of items){
          if(this.closed)return;
          const p=dir?dir+"/"+item.name:item.name;
          if(!this.accept(p))continue;
          if(item.isDirectory()&&(p==="plugins"||/^plugins\/[^/]+$/.test(p)))await start(p);
          else if(item.isFile())await this.configFile(base,p,true);
        }
      };
      await start("");
      if(this.closed)return;
      this.watcher=fs.watch(base,{recursive:true,persistent:false},(_,name)=>{
        if(!name||this.closed)return;
        let p=String(name).replace(/\\/g,"/");
        if(!this.accept(p))return;
        if(/^plugins\/[^/]+$/.test(p))p+="/manifest.json";
        this.queue.add(p);
        if(this.timer===undefined)this.timer=window.setTimeout(()=>{
          this.timer=undefined;
          const files=Array.from(this.queue);this.queue.clear();
          if(files.some(f=>f==="community-plugins.json"||/^plugins\/[^/]+\/(?:main\.js|manifest\.json)$/.test(f)))this.pluginsChanged?.();
          for(const file of files)void this.configFile(base,file,false).catch(()=>{});
        },240);
      });
      this.configAvailable=true;
      this.watcher.on("error",()=>{this.configAvailable=false;this.watcher?.close()});
    }catch{this.configAvailable=false}
  }
  private accept(path:string){return witness<boolean>("config",{path})}
  private async configFile(base:string,p:string,initial:boolean){
    const fs=disk().promises,full=paths().join(base,p),before=this.configs.get(p);
    const stat=await fs.lstat(full).catch(()=>undefined);
    if(this.closed||stat&&!stat.isFile())return;
    const manifest=/^plugins\/([^/]+)\/manifest\.json$/i.exec(p);
    const id=/^plugins\/([^/]+)/.exec(p)?.[1];
    let version="";
    if(manifest&&stat&&stat.size<65536){
      try{
        const real=await fs.realpath(full);
        if(paths().relative(base,real).startsWith("..")||paths().isAbsolute(paths().relative(base,real)))return;
        const v=JSON.parse(await fs.readFile(real,"utf8"));
        if(v.id===id&&typeof v.version==="string")version=v.version;
      }catch{return}
    }
    if(this.closed)return;
    const key=stat?[stat.mtimeMs,stat.size,version].join(":"):undefined;
    if(before===key)return;
    if(key)this.configs.set(p,key);else this.configs.delete(p);
    if(initial)return;
    const event=witness<TraceData>("configChange",{path:p,existing:!!before,deleted:!stat});
    this.book.ingest({actor:"unknown",via:"config"},{...event,path:this.book.config+"/"+p,plugin:id,version});
  }
  stop(){
    this.closed=true;
    this.configAvailable=false;this.watcher?.close();
    if(this.timer!==undefined)window.clearTimeout(this.timer);
    this.queue.clear();this.previews.clear();this.recentText.clear();this.configs.clear();this.signatures.clear();this.snapshots.clear();this.current.clear();this.editor=undefined;
  }
}
