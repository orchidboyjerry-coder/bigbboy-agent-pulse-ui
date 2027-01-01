import type { App,TFile } from "obsidian";
import { isPathProtected, type ConstellationSettings } from "./types";
import { observeNote } from "./scanReads";
import { detectSecretRisk } from "./nodeTelemetry";
import { kernel } from "./pulseKernel";
import { healthScope } from "./healthScope";
import { patrolFormatIssue } from "./vaultHealth";

// Vault events outrank the next scheduled tour. One queue per vault, shared
// across graph views. Agent work can take the pupil without stopping checks.
export class ChangedNotes {
  private pending=new Map<TFile,number>();
  private sequence=0;
  private scheduled?:ReturnType<typeof setTimeout>;
  private running=false;
  private closed=false;
  private focus=new Set<string>();
  recent=new Map<string,{at:number;status:string}>();
  checks=0;
  constructor(private app:App,private settings:()=>ConstellationSettings){}
  get count(){return this.pending.size}
  private eligible(f:TFile){
    const s=this.settings();
    return !this.closed && s.enableIdlePatrol!==false && f.extension==="md" &&
      !healthScope(this.app).excludes(f.path) && this.app.vault.getAbstractFileByPath(f.path)===f && !isPathProtected(f.path,s.protectedPaths||[]);
  }
  queue(f:TFile|null,old?:string){
    if(old){
      this.focus.delete(old);this.recent.delete(old);
      for(const key of this.pending.keys())if(key.path===old)this.pending.delete(key);
    }
    if(!f)return;
    this.pending.delete(f);
    if(!this.eligible(f))return;
    this.pending.set(f,++this.sequence);
    this.recent.delete(f.path);
    this.schedule(450);
  }
  private schedule(delay:number){
    if(this.closed||this.running||!this.pending.size||this.scheduled!==undefined)return;
    this.scheduled=setTimeout(()=>{this.scheduled=undefined;void this.drain()},delay);
  }
  async drain(){
    if(this.running||this.closed)return;
    this.running=true;
    try{
      const batch:[TFile,number][]=[];
      for(const item of this.pending){batch.push(item);if(batch.length===5)break;}
      await Promise.all(batch.map(async ([file,rev])=>{
        const path=file.path;
        try{
          if(!this.eligible(file))return;
          const text=await observeNote(this.app,file).catch(()=>null);
          if(this.closed||file.path!==path||!this.eligible(file)||this.pending.get(file)!==rev)return;
          const missing=Object.values(this.app.metadataCache.unresolvedLinks?.[path]||{}).some(v=>v>0);
          const code=kernel().patrol_status(+(text!==null),+missing,+(!!text&&detectSecretRisk(text)),0,+!!patrolFormatIssue(text ?? ""));
          this.checks++;
          this.recent.set(path,{at:Date.now(),status:["issue","broken","orphan","healthy"][code]||"issue"});
          this.focus.add(path);
          while(this.recent.size>64)this.recent.delete(this.recent.keys().next().value!);
          while(this.focus.size>64)this.focus.delete(this.focus.values().next().value!);
        }finally{
          if(this.pending.get(file)===rev)this.pending.delete(file);
        }
      }));
    }finally{this.running=false;this.schedule(200)}
  }
  visible(coords:Map<string,unknown>){
    const paths:string[]=[];
    for(const p of this.focus)if(coords.has(p)){
      this.focus.delete(p);
      const f=this.app.vault.getAbstractFileByPath(p) as TFile|null;
      if(f&&this.eligible(f))paths.push(p);
      if(paths.length===3)break;
    }
    return paths;
  }
  close(){
    this.closed=true;clearTimeout(this.scheduled);
    this.pending.clear();this.focus.clear();this.recent.clear();
  }
}
