import {isSyncConflictName} from "./vaultHealth";
import { TFile, type App, type TAbstractFile } from "obsidian";
import { plan } from "./pulseKernel";
import { desktopModule } from "./desktop";
import type { EvidenceLedger, TraceData } from "./evidenceLedger";
import { observeNote, invalidateObservation } from "./scanReads";
import { detectSecretRisk } from "./nodeTelemetry";

interface Summary {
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
  private signatures=new Map<string,string>();
  constructor(private app:App,private book:EvidenceLedger,private pluginsChanged?:()=>void){}
  trustInput(e:Event){
    if(!e.isTrusted || !(e.target instanceof Element) || !e.target.closest(".markdown-source-view .cm-content, .markdown-source-view textarea"))return;
    const file=this.app.workspace.getActiveFile();
    if(file)this.editor={path:file.path,at:Date.now()};
  }
  editorChange(path:string|undefined,getText:()=>string){
    const mark=this.editor;
    if(mark&&path===mark.path&&Date.now()-mark.at<1800){
      const t=getText();
      if(t.length<=MAX_FILE)mark.hash=digest(t).hash;
    }
  }
  private forget(path:string){
    const old=this.snapshots.get(path);
    if(old)this.lines-=old.rows.length;
    this.snapshots.delete(path);
    return old;
  }
  private remember(path:string,d:Summary){
    this.forget(path);this.snapshots.set(path,d);this.lines+=d.rows.length;
    while(this.lines>180000||this.snapshots.size>8000)this.forget(this.snapshots.keys().next().value!);
    const key=d.signatures.join("|");
    if(key && this.signatures.get(path)!==key){
      for(const actor of d.signatures){
        if(this.book.list().some(r=>r.op==="signature"&&r.actor===actor&&r.path===path))continue;
        this.book.ingest({via:"signature",actor},{op:"signature",path});
      }
    }
    if(key)this.signatures.set(path,key);else this.signatures.delete(path);
  }
  baseline(file:TFile,body:string){
    if(this.closed||this.current.has(file.path)||this.snapshots.has(file.path)||body.length>MAX_FILE)return;
    this.remember(file.path,digest(body));
  }
  view(file:TFile|null){
    if(this.closed||!file)return;
    const op=image.test(file.path)?"image":"open";
    this.book.ingest({via:"vault",actor:"unknown"},{op,path:file.path});
  }
  change(file:TAbstractFile,op:"create"|"modify"|"delete"|"move",previous?:string){
    if(this.closed||!(file instanceof TFile))return;
    const p=file.path,at=Date.now(),snap:TraceData={op,path:p,previous};
    if(p.startsWith(this.app.vault.configDir+"/"))return;
    if(op==="delete"||op==="move"){
      const old=previous||p,prev=this.forget(old);
      this.current.delete(old);this.signatures.delete(old);
      if(op==="move"&&prev)this.remember(p,prev);
      this.book.ingest({via:"vault",actor:"unknown",at},snap);
      return;
    }
    if(file.extension!=="md"||file.stat?.size>MAX_FILE){
      this.book.ingest({via:"vault",actor:"unknown",at},snap);
      return;
    }
    const seq=++this.stamp;
    this.current.set(p,seq);
    const before=this.snapshots.get(p);
    const mark=this.editor?.path===p?this.editor:undefined;
    invalidateObservation(this.app,file);
    // The notification is the file effect even if the file disappears before
    // it can be inspected. A later fingerprint enriches that same event.
    const [seen]=this.book.ingest({via:"vault",actor:"unknown",at},snap);
    void observeNote(this.app,file).then(body=>{
      if(this.closed||this.current.get(p)!==seq||body.length>MAX_FILE)return;
      const after=digest(body);
      const delta=before?plan<Partial<import("./evidenceLedger").Operation>>("trace-delta",[before,after]):
        op==="create"&&!after.cut?{added:after.rows.length}:{};
      this.remember(p,after);
      const human=mark&&mark.hash===after.hash&&mark.at<=at&&at-mark.at<30000;
      if(this.editor===mark)this.editor=undefined;
      if(seen)this.book.enrichEffect(seen.id,delta,!!human);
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
    this.queue.clear();this.configs.clear();this.signatures.clear();this.snapshots.clear();this.current.clear();this.editor=undefined;
  }
}
