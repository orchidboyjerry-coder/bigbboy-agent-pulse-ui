import { Modal, Notice, TFile, requireApiVersion, setIcon } from "obsidian";
import type BigBBoyAgentPulsePlugin from "./main";
import { type AgentProfile, pickPaletteColor, isPathProtected } from "./types";
import { binding, type Delivery, type GrokNote, routine } from "./grokBridge";
import { monitorString } from "./monitorI18n";
import { cx } from "./codexI18n";
import { describeMetrics } from "./codexView";
import { button as makeButton } from "./notePanels";
import { sourceStamp } from "./codexEvidence";
import { fileIdentity } from "./localNotes";
import { unsavedEdit } from "./vaultRepairEngine";
import { containsCredential } from "./v24Guard";
import { openKnowledgeReview } from "./knowledgeReview";
export { monitorTitle } from "./monitorI18n";

type Plugin=BigBBoyAgentPulsePlugin;
function button(parent:HTMLElement,text:string,run:()=>void,cta=false){
  return makeButton(parent,text,run,cta?"mod-cta":"");
}
function leadIcon(el:HTMLElement,name:string) {
  const icon=el.createSpan({cls:"t1p-watch-icon",attr:{"aria-hidden":"true"}});
  setIcon(icon,name);
  el.prepend(icon);
}
function stateIcon(state?:string){
  switch(state){
    case "failed":case "error":case "rejected":return "alert-triangle";
    case "expired":case "stalled":case "waiting":case "submitted":return "clock";
    case "done":case "completed":return "check-circle";
    case "cancelled":case "interrupted":return "stop-circle";
    case "reading":return "book-open";
    case "writing":return "pencil";
    case "reviewing":return "search";
    case "progress":case "started":case "running":return "activity";
    default:return "";
  }
}
function time(t:number){return t?new Date(t).toLocaleTimeString():"—"}
const elapsed=(start:number,end=Date.now())=>start?Math.max(0,Math.floor((end-start)/1000))+" s":"—";
function copy(text:string,lang:string){
  void navigator.clipboard.writeText(text).then(()=>new Notice("✓"),()=>new Notice(cx(lang,"copyFail")));
}
class Settings extends Modal {
  constructor(private plugin:Plugin,private selected?:string){super(plugin.app)}
  onOpen(){
    const p=this.plugin,lang=p.settings.language,w=(k:string)=>monitorString(lang,k);
    const root=this.contentEl;
    this.titleEl.setText(w("bind"));
    root.addClass("t1p-watch");
    if(!(requireApiVersion("1.11.4") && typeof p.app.secretStorage?.getSecret==="function" && typeof p.app.secretStorage?.setSecret==="function")){
      root.createEl("p",{text:"Obsidian ≥ 1.11.4 · SecretStorage · "+w("manual")});return
    }
    root.createEl("p",{text:w("guide")});
    button(root,w("routine"),()=>copy(routine,lang));
    const select=root.createEl("select");
    const roster=p.settings.agents;
    for(const b of roster)select.createEl("option",{value:b.id,text:b.name+" · "+b.id});
    for(const b of p.settings.grokProfiles||[])if(!roster.some(r=>r.id===b.bot))
      select.createEl("option",{value:b.bot,text:b.bot});
    select.createEl("option",{value:"",text:"+ Grok Bot"});
    select.value=this.selected||"";
    const input=(placeholder:string,secret=false)=>{
      const el=root.createEl("input",{attr:{type:secret?"password":"text",placeholder}});
      el.autocomplete="off";el.spellcheck=false;return el
    };
    const id=input("Bot ID"),url=input("Webhook URL · https://…",true),key=input("Bearer",true);
    id.value="grok-bot";
    const bar=root.createDiv({cls:"t1p-watch-actions"});
    const enable=button(bar,w("bind"),()=>void update(true),true);
    const disable=button(bar,w("unbind"),()=>void update(false));
    const refresh=()=>{
      id.hidden=!!select.value;url.value="";key.value="";
      disable.hidden=!p.grok.profile(select.value);
    };
    select.onchange=refresh;refresh();
    const update=async(connect:boolean)=>{
      const chosen=select.value||id.value.trim();
      try{
        if(!chosen||(!select.value&&(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,59}$/.test(chosen)||
          roster.some(a=>a.id.toLowerCase()===chosen.toLowerCase())||p.grok.profile(chosen)))||
          /^(codex|local-edit|constructor|prototype)$/i.test(chosen))throw Error();
        const cfg=connect?binding(url.value,key.value):null;
        enable.disabled=disable.disabled=true;
        const {color,rgb}=pickPaletteColor(roster.length);
        const next=connect&&!roster.some(b=>b.id===chosen)?roster.concat({
          id:chosen,name:chosen==="grok-bot"?"Grok Bot":chosen,avatarUrl:"",duty:"Grok Bot",color,accentRgb:rgb
        }):roster;
        await p.grok.configure(chosen,cfg,profiles=>p.saveData({...p.settings,agents:next,grokProfiles:profiles}));
        if(!p.grok.active)return;
        p.settings.agents=next;
        p.overlayManager.broadcastDomSync();
        this.close();p.openMonitor(chosen);
      }catch{new Notice(w("error"));enable.disabled=disable.disabled=false}
    };
  }
  onClose(){this.contentEl.empty()}
}

export async function captureNotes(p:Plugin,files:TFile[]){
  if(!files.length||files.length>64)throw Error("size");
  const sources=files.map(file=>({file,path:file.path,...fileIdentity(p.app,file)}));
  if(files.reduce((n,f)=>n+f.stat.size,0)>192*1024)throw Error("size");
  const check=()=>sources.forEach(s=>{
    const {file,path}=s;
    if(p.app.vault.getAbstractFileByPath(path)!==file||file.path!==path||file.extension!=="md"||
       isPathProtected(path,p.settings.protectedPaths||[]))throw Error("changed");
    const stamp=fileIdentity(p.app,file);
    if(stamp.key!==s.key||stamp.version!==s.version)throw Error("changed");
  });
  check();
  const read=async()=>{
    check();
    const notes:GrokNote[]=await Promise.all(sources.map(async({file,path})=>{
      const text=await p.app.vault.read(file);
      if(!text.trim()||containsCredential(text)||containsCredential(path)||unsavedEdit(p.app,file,text))throw Error("protected");
      return {path,text};
    }));
    check();
    return notes;
  };
  const notes=await read();
  return {notes,stamps:notes.map((n,i)=>sourceStamp(n.path,sources[i].key,n.text)),verify:async()=>{
    const now=await read();
    if(notes.some((n,i)=>now[i].text!==n.text))throw Error("changed");
    check();
  }};
}

export async function confirmGrok(p:Plugin,bot:AgentProfile,paths:string[]){
  const lang=p.settings.language,w=(k:string)=>monitorString(lang,k),bridge=p.grok;
  const cfg=bridge.read(bot.id);
  if(!cfg){new Settings(p,bot.id).open();return}
  try{
    const files=[...new Set(paths)].map(path=>{
      const f=p.overlayManager.codexFile(path);if(!f)throw Error();return f
    });
    const {notes,verify,stamps}=await captureNotes(p,files);
    if(!bridge.active||p.grok!==bridge)return;
    const modal=new Modal(p.app),root=modal.contentEl;
    modal.titleEl.setText(cx(lang,"preview")+" · "+bot.name+" · "+bot.id);
    root.addClass("t1p-watch");
    root.createEl("p",{text:w("export")+" · "+new URL(cfg.url).hostname});
    root.createEl("pre",{text:notes.map(n=>n.path+"\n"+n.text).join("\n\n")});
    const request=root.createEl("textarea",{placeholder:w("instruction")});
    const submit=button(root,cx(lang,"submit")+" → Grok Bot",()=>void send(),true);
    let open=true;
    modal.onClose=()=>{open=false;root.empty()};
    async function send(){
      if(!open||submit.disabled||!cfg)return;
      const instruction=request.value.trim();
      if(!instruction||containsCredential(instruction)){new Notice(instruction?cx(lang,"sensitive"):w("instruction"));return}
      submit.disabled=request.disabled=true;
      try{
        await verify();
        if(!open||!bridge.active||p.grok!==bridge)return;
        if(!p.settings.agents.includes(bot)){modal.close();new Notice(w("changed"));return}
        const pending=bridge.send(bot,notes,instruction,cfg,stamps);
        const result=await pending;
        if(!bridge.active||p.grok!==bridge)return;
        if(open)modal.close();
        if(result.http===200)p.overlayManager.triggerCrossPulse(bot.id,"dispatch",w("submitted"));
        new Notice(bot.name+" · "+w(result.status));
      }catch{if(open){submit.disabled=request.disabled=false;new Notice(w("error"))}}
    }
    modal.open();
  }catch{new Notice(w("error"))}
}

export class WorkMonitor extends Modal {
  private timer?:number;
  private live!:HTMLElement;
  private reports!:HTMLElement;
  private last="";
  private lastReport="";
  constructor(private p:Plugin,private selected?:string){super(p.app)}
  onOpen(){
    const p=this.p,lang=p.settings.language,w=(k:string)=>monitorString(lang,k);
    this.titleEl.setText(w("title"));
    const root=this.contentEl;root.addClass("t1p-watch");
    const bar=root.createDiv({cls:"t1p-watch-actions"});
    const action=(icon:string,label:string,run:()=>void,cta=false)=>{
      const b=button(bar,label,()=>{this.close();run()},cta);
      b.title=label;
      b.setAttribute("aria-label",label);
      leadIcon(b,icon);
    };
    action("inbox",cx(lang,"history"),()=>p.codexUI.history());
    action("book-open-check",w("review"),()=>openKnowledgeReview(p));
    action("plug",w("bind"),()=>new Settings(p,this.selected).open(),true);
    this.live=root.createDiv();this.reports=root.createDiv();
    this.redraw();this.timer=window.setInterval(()=>this.redraw(),1000);
  }
  private redraw(){
    const p=this.p,lang=p.settings.language,w=(k:string)=>monitorString(lang,k);
    const changes=p.overlayManager.changes,tasks=p.codexUI.tasks,status=p.codexWatcher.getStatus();
    const limits=tasks.verified?tasks.current?.limits?.filter(q=>Number.isFinite(q.usedPercent)&&q.usedPercent>=0&&q.usedPercent<=100):undefined;
    const data:Array<[title:string,text:string,state?:string,icon?:string,quota?:typeof limits]>=[];
    const sources=[["App Server",tasks.monitorSnapshot()],["JSONL",p.codexWatcher.monitorSnapshot()]] as const;
    for(const [origin,rows] of sources){
      const headline=origin==="JSONL"?(!status.enabled?w("disabled"):status.dirExists?String(status.watchedCount)+" · "+time(status.lastEventAt):"—"):
        "";
      data.push(["Codex · "+origin,[headline,rows.length?"":w("none")].filter(Boolean).join(" · "),undefined,origin==="JSONL"?"file-text":"terminal",origin==="App Server"?limits:undefined]);
      for(const t of [...rows].sort((a,b)=>+a.terminal-+b.terminal||b.updatedAt-a.updatedAt).slice(0,12)){
        data.push([t.label||t.state,[t.turnId||t.id,elapsed(t.startedAt,t.terminal?t.updatedAt:Date.now()),w("latest")+" "+time(t.updatedAt),
          describeMetrics(t.metrics,lang)].filter(Boolean).join(" · "),t.state]);
      }
    }
    for(const a of p.overlayManager.phase1.agents.recentOthers())data.push([a.agent+" · JSONL",a.state+" · "+time(a.at),a.state]);
    const list=[...p.overlayManager.getRealSessions().values()].filter(s=>!s.isTest&&!p.grok.profile(s.bot.id));
    data.push([w("source")+" · HTTP / JSONL",p.eventServer.isListening()?"127.0.0.1 · "+p.eventServer.getBoundPort():w("disabled"),undefined,"radio"]);
    for(const s of list)if(s.bot.id!=="local-edit")data.push([s.bot.name,[s.isStalled?w("stalled"):s.processLabel,s.toolName,s.workSummary,time(s.updatedAt)].filter(Boolean).join(" · "),s.state]);
    const local=list.find(s=>s.bot.id==="local-edit");
    if(local)data.push(["Obsidian",local.outputPath+" · "+time(local.updatedAt),local.state]);
    const last=changes&&[...changes.recent].at(-1);
    data.push([w("local"),p.settings.enableIdlePatrol===false?w("disabled"):[
      w("pending")+" "+(changes?.count||0),w("checked")+" "+(changes?.checks||0),last&&time(last[1].at)+" · "+last[0]].filter(Boolean).join(" · "),undefined,"radar"]);
    const key=JSON.stringify(data);
    if(key!==this.last){
      this.last=key;this.live.empty();
      for(const [title,text,state,icon,quota] of data){
        const card=this.live.createDiv({cls:state?"t1p-watch-row":"t1p-watch-head"});
        const head=card.createEl("strong",{text:title});
        const symbol=icon||stateIcon(state);
        if(symbol)leadIcon(head,symbol);
        if(text)card.createSpan({text});
        if(state)card.dataset.state=state;
        for(const q of quota||[]){
          const label=w("used")+" "+q.usedPercent+"%"+(q.windowDurationMins?" / "+q.windowDurationMins+" min":"");
          const row=card.createDiv({cls:"t1p-watch-quota"});
          row.createEl("meter",{attr:{min:"0",max:"100",value:String(q.usedPercent),"aria-label":label}});
          row.createSpan({text:label+(q.resetsAt?" ↻ "+new Date(q.resetsAt*1000).toLocaleString():"")});
        }
      }
    }
    const bound=p.settings.grokProfiles||[],rows=p.grok.rows;
    const rk=JSON.stringify([this.selected,p.grok.persistent,bound,rows.map(r=>[r.id,r.updated,r.status,r.http,this.state(r)])]);
    if(rk===this.lastReport)return;
    this.lastReport=rk;
    const expanded=new Set(Array.from(this.reports.querySelectorAll("details[open]"),el=>el.id));
    this.reports.empty();
    leadIcon(this.reports.createEl("h4",{text:"Grok Bot · Webhook"}),"webhook");
    if(!p.grok.persistent)this.reports.createEl("p",{text:w("storage")});
    if(!bound.length||this.selected&&!p.grok.profile(this.selected))this.reports.createDiv({text:(this.selected||"Grok Bot")+" · "+w("manual")});
    for(const b of bound){
      const card=this.reports.createDiv({cls:"t1p-watch-actions"});
      const latest=rows.reduce((last,r)=>r.profileKey===b.key&&r.seq?Math.max(r.updated,last):last,0);
      card.createSpan({text:b.bot+" · "+(!p.grok.read(b.bot)?w("changed"):latest?w("latest")+" "+time(latest):w("received"))});
      const configure=button(card,b.bot,()=>{this.close();new Settings(p,b.bot).open()});
      leadIcon(configure,"settings");
      configure.title=w("bind")+" · "+b.bot;
      configure.setAttribute("aria-label",configure.title);
    }
    for(const r of [...rows].sort((a,b)=>+(b.bot===this.selected)-+(a.bot===this.selected)||b.updated-a.updated)){
      const detail=this.reports.createEl("details");detail.id="bbp-"+r.id;detail.open=expanded.has(detail.id);
      const current=this.state(r),symbol=stateIcon(current||r.status);
      const summary=detail.createEl("summary",{text:[r.name,w(r.status),w(current),time(r.updated)].filter(Boolean).join(" · ")});
      if(symbol)leadIcon(summary,symbol);
      detail.createEl("small",{text:[r.id,r.http&&"HTTP "+r.http,"#"+r.seq,r.tool,r.handoff&&"→ "+r.handoff,r.retries!=null&&"↻ "+r.retries].filter(Boolean).join(" · ")});
      detail.createDiv({text:r.paths.join(" · ")});
      for(const ev of r.events)detail.createDiv({text:time(ev.at)+" · "+w(ev.stage)+" "+ev.text});
      if(r.result){
        detail.createEl("pre",{text:r.result});
        button(detail,cx(lang,"copy"),()=>copy(r.result!,lang));
      }
    }
    if(rows.some(r=>!r.keyHash||this.state(r)==="expired"))button(this.reports,w("delete"),()=>{
      if(window.confirm(w("delete")+"?"))p.grok.forget();
    });
  }
  private state(r:Delivery){
    if(!r.keyHash)return "";
    if(Date.now()-r.sent>=86400000)return "expired";
    return Date.now()-r.updated>(this.p.settings.stalledAfterSec||90)*1000?"stalled":"";
  }
  onClose(){if(this.timer!==undefined)window.clearInterval(this.timer);this.contentEl.empty()}
}
