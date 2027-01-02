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
const MAX_FILE=512*1024;
const image=/\.(png|jpe?g|gif|webp|bmp|avif|svg|tiff?)$/i;
const self="bigbboy-agent-pulse-ui";
const digest=(body:string)=>plan<Summary>("trace-digest",body.replace(/\r\n/g,"\n"));
const disk=()=>desktopModule<typeof import("node:fs")>("node:fs");
const paths=()=>desktopModule<typeof import("node:path")>("node:path");

/** Never patch adapter methods. Consume actual Obsidian notifications and reuse the health scan. */
export class VaultWitness {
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
    if(!e.isTrusted||!(e instanceof InputEvent)||!e.target||!(e.target instanceof Element)||
      !/^(insert(Text|CompositionText|LineBreak|Paragraph)|delete(Content|Word|SoftLine)(Backward|Forward))$/.test(e.inputType))return;
    const pane=e.target.closest(".markdown-source-view");
    const view=this.app.workspace.getActiveViewOfType(MarkdownView);
    if(!pane||!e.target.closest(".cm-content,textarea")||!view?.file||!view.containerEl.contains(pane))return;
    this.editor={path:view.file.path,at:Date.now()};
  }
  editorChange(path:string|undefined,getText:()=>string){
    const mark=this.editor;
    if(!mark||path!==mark.path)return;
    // Consume exactly one native beforeinput. Another programmatic transaction
    // invalidates it, even if it happened within the same save debounce.
    if(mark.hash||Date.now()-mark.at>800){this.editor=undefined;return}
    const text=getText();
    if(text.length<=MAX_FILE)mark.hash=digest(text).hash;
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
    while(this.lines>180000||this.snapshots.size>8000)this.forget(this.snapshots.keys().next().value!);
    const declarations=[...d.signatures];
    if(d.agentAuthored&&d.tagSource==="unknown")declarations.push("unknown");
    const key=declarations.join("|")+(d.agentAuthored?":tag":"");
    const previous=this.signatures.get(path);
    if(key===(previous??""))return;
    if(key)this.signatures.set(path,key);else this.signatures.delete(path);
    void this.book.restored.then(()=>{
      if(this.closed||this.snapshots.get(path)!==d)return;
      const existing=new Set<string>();
      for(const r of this.book.list()){
        if(r.op!=="signature"||r.path!==path)continue;
        if(r.phase==="removed")existing.delete(r.actor);else existing.add(r.actor);
      }
      for(const actor of existing)if(!declarations.includes(actor)){
        this.book.ingest({via:"signature",actor},{op:"signature",path,phase:"removed"});
      }
      for(const actor of declarations)if(!existing.has(actor)){
        this.book.ingest({via:"signature",actor},{op:"signature",path,phase:"declared"});
      }
    });
  }
  baseline(file:TFile,body:string){
    if(this.closed||this.current.has(file.path)||this.snapshots.has(file.path)||body.length>MAX_FILE)return;
    this.remember(file.path,digest(body),file);
  }
  async contribution(path:string):Promise<Contribution|undefined>{
    const file=this.app.vault.getAbstractFileByPath(path);
    if(this.closed||!(file instanceof TFile)||file.extension!=="md"||file.stat.size>MAX_FILE)return;
    if(!this.snapshots.has(path)&&!this.current.has(path)){
      const body=await observeNote(this.app,file).catch(()=>undefined);
      if(body!==undefined&&file.path===path)this.baseline(file,body);
    }
    const d=this.snapshots.get(path);
    if(!d||d.cut||this.current.has(path)||this.closed)return;
    let current=path;
    const history=this.book.list().reverse().filter(row=>{
      if(!row.applied||row.path!==current||row.state!=="success")return false;
      if(row.previous&&(row.op==="move"||row.op==="rename"))current=row.previous;
      return true;
    }).reverse();
    return plan<Contribution>("trace-contribution",{path,hash:d.hash,widths:d.widths,blocks:d.blocks,
      agentAuthored:d.agentAuthored,tagSource:d.tagSource,history});
  }
  preview(e:Operation){
    if(!e.path||this.protectedPath(e.path)||Date.now()-e.at>7*86400000)return;
    return this.previews.get(e.id)?.pairs;
  }
  private async makePreview(e:Operation,hunks:Hunk[],d:Summary|undefined,prior:Promise<string>|undefined,body:string){
    if(!e.path||!hunks.length||this.protectedPath(e.path)||detectSecretRisk(body))return;
    const old=await prior?.catch(()=>undefined);
    if(this.closed||this.protectedPath(e.path)||old&&detectSecretRisk(old))return;
    const original=old!=null&&digest(old).hash===d?.hash;
    const pairs=plan<Pair[]>("trace-preview",{old:original?old.replace(/\r\n/g,"\n"):"",original,new:body.replace(/\r\n/g,"\n"),hunks:hunks.slice(0,24)});
    this.previews.set(e.id,{at:e.at,pairs});
    while(this.previews.size>24)this.previews.delete(this.previews.keys().next().value!);
  }
  prune(now:number){
    for(const [id,v]of this.previews)if(now-v.at>7*86400000||!this.book.get(id))this.previews.delete(id);
  }
  view(file:TFile|null){
    if(this.closed||!file)return;
    const op=image.test(file.path)?"image":"open";
    this.book.ingest({via:"vault",actor:"unknown"},{op,path:file.path});
    if(file.extension==="md"&&file.stat.size<=MAX_FILE&&!this.snapshots.has(file.path))
      void observeNote(this.app,file).then(body=>this.baseline(file,body)).catch(()=>{});
  }
  private delta(before:Summary,after:Summary){
    const d=plan<Partial<Operation>>("trace-delta",[before,after]);
    if(d.hunks&&d.hunks.length>256){d.truncated=true;d.hunks=d.hunks.slice(0,256)}
    d.beforeHash=before.hash;d.afterHash=after.hash;
    return d;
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
    if(file.extension!=="md"||file.stat?.size>MAX_FILE){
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
      if(this.closed||this.current.get(p)!==seq||body.length>MAX_FILE)return;
      const after=digest(body);
      const delta:Partial<Operation>=before?this.delta(before,after):{afterHash:after.hash};
      const human=mark&&mark.hash===after.hash&&mark.at<=at&&at-mark.at<30000;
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
  private accept(p:string){
    return !!p&&!p.split("/").some(k=>!k||k.startsWith(".")||k==="node_modules"||k.includes(":"))&&
      p!=="plugins/"+self&&!p.startsWith("plugins/"+self+"/")&&!/(?:^|\/)(?:workspace(-mobile)?\.json|cache|logs?)(?:\/|$)|(?:\.tmp|\.swp|~)$/i.test(p);
  }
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
    const op=manifest?(!stat?"uninstall":!before?"install":"update"):p.endsWith("/main.js")?"update":"config";
    this.book.ingest({actor:"unknown",via:"config"},{op,path:this.book.config+"/"+p,plugin:id,version,phase:stat?before?"modified":"created":"deleted"});
  }
  stop(){
    this.closed=true;
    this.configAvailable=false;this.watcher?.close();
    if(this.timer!==undefined)window.clearTimeout(this.timer);
    this.queue.clear();this.previews.clear();this.recentText.clear();this.configs.clear();this.signatures.clear();this.snapshots.clear();this.current.clear();this.editor=undefined;
  }
}
