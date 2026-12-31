import { App, Modal, Notice, TFile, requireApiVersion } from "obsidian";
import type BigBBoyAgentPulsePlugin from "./main";
import { plan } from "./pulseKernel";
import { fileKey, reviewLeaf } from "./localNotes";
import { isPathProtected, applyReviewedLink, undoLastRepair, unsavedEdit, type ReviewedFile } from "./vaultRepairEngine";
import { detectSecretRisk } from "./nodeTelemetry";
import { observeNote, invalidateObservation } from "./scanReads";
import { hashId } from "./codexRuntime";
import { button } from "./notePanels";
import { cx } from "./codexI18n";
import { monitorString } from "./monitorI18n";
import { reviewLabel, type ReviewKey } from "./knowledgeI18n";

interface Suggestion { index:number; target:string; mention:[number,string]|null; tags:string[] }
type Host = BigBBoyAgentPulsePlugin;

export function reviewIndex(host: Host) {
  const files = host.app.vault.getMarkdownFiles().filter(f => !isPathProtected(f.path,host.settings.protectedPaths || []));
  const orphans = host.overlayManager.getOrphanNodeIds();
  const groups = plan<number[][]>("knowledge-review",["groups", files.map(f => f.basename)]);
  return {
    islands: files.filter(f => orphans.has(f.path)),
    names: groups.map(g => g.map(i => files[i]).sort((a,b) => a.path.localeCompare(b.path))),
  };
}

function descriptor(app: App, file: TFile) {
  const cache=app.metadataCache.getFileCache(file);
  const tags = (cache?.tags || []).map(t=>t.tag);
  const fm = cache?.frontmatter?.tags;
  if (Array.isArray(fm)) tags.push(...fm.filter(v=>typeof v==="string"));
  else if (typeof fm==="string") tags.push(...fm.split(/[,\s]+/));
  return [file.path,file.basename,tags];
}

// Inspect one indexed note on request. Do not read the rest of the vault.
export async function inspectNoteForReview(host:Host,file:TFile): Promise<ReviewedFile> {
  const {app}=host, path=file.path;
  if (isPathProtected(path,host.settings.protectedPaths||[]) || app.vault.getAbstractFileByPath(path)!==file) throw Error();
  const key=fileKey(app,file),body=await observeNote(app,file);
  if (file.path!==path || app.vault.getAbstractFileByPath(path)!==file || key!==fileKey(app,file) ||
      unsavedEdit(app,file,body) || isPathProtected(path,host.settings.protectedPaths||[]) || detectSecretRisk(body)) throw Error();
  return {file,path,key,body};
}

export function suggestLinks(host:Host,from:ReviewedFile) {
  const {app}=host;
  if (!host.overlayManager.getOrphanNodeIds().has(from.path)) return [];
  const files=app.vault.getMarkdownFiles().filter(f=>!isPathProtected(f.path,host.settings.protectedPaths||[]));
  const rows=files.map(f=>descriptor(app,f));
  const matches=plan<Suggestion[]>("knowledge-review",["links",rows,descriptor(app,from.file),from.body]);
  return matches.filter(m=>app.metadataCache.getFirstLinkpathDest(m.target,from.path)===files[m.index])
    .map(m=>({...m,file:files[m.index]}));
}

// Path order must not change a decision. Store only a digest, never the two
// bodies. A replaced, renamed or edited note invalidates the previous answer.
export function pairDecision(a:ReviewedFile,b:ReviewedFile) {
  const pair=[a,b].sort((x,y)=>x.path<y.path?-1:1);
  return {
    key:"bigbboy-agent-pulse-ui:pair:"+hashId(JSON.stringify(pair.map(x=>x.path))),
    value:hashId(JSON.stringify(pair.map(x=>[x.key,hashId(x.body)]))),
  };
}

// Older desktop hosts share localStorage across vaults. Never use a vault's
// display name as a namespace, since two vaults can have the same name.
const sessionMarks=new WeakMap<App,Map<string,string>>();
function pairMark(app:App,key:string,value?:string|null) {
  if(requireApiVersion("1.8.7")) {
    if(value===undefined)return app.loadLocalStorage(key);
    return app.saveLocalStorage(key,value);
  }
  const root=(app.vault.adapter as {getBasePath?:()=>string}).getBasePath?.();
  if(root) {
    const localKey=key+":"+hashId(root);
    if(value===undefined)return window.localStorage.getItem(localKey);
    if(value===null)return window.localStorage.removeItem(localKey);
    return window.localStorage.setItem(localKey,value);
  }
  // No stable vault identity. Keep the decision only while this app is open.
  let marks=sessionMarks.get(app);
  if(!marks)sessionMarks.set(app,marks=new Map());
  if(value===undefined)return marks.get(key);
  if(value===null)marks.delete(key);else marks.set(key,value);
}

const panels=new WeakMap<Host,KnowledgeReview>();
export function openKnowledgeReview(plugin:Host) {
  let panel=panels.get(plugin);
  if (!panel) {
    panel=new KnowledgeReview(plugin);
    panels.set(plugin,panel);
    plugin.register(()=>{panels.get(plugin)?.close();panels.delete(plugin)});
  }
  panel.open();
}

class KnowledgeReview extends Modal {
  private tab:"names"|"islands"="islands";
  private revision=0;
  private active=false;
  private busy=false;
  constructor(private host:Host) { super(host.app) }
  private s=(k:ReviewKey)=>reviewLabel(this.host.settings.language,k);
  private paths=()=>this.host.settings.protectedPaths || [];
  onOpen(){
    this.active=true;
    this.modalEl.addClass("t1p-cx-modal");
    this.contentEl.addClass("t1p-cx");
    this.list();
  }
  onClose(){this.active=false; this.revision++; this.contentEl.empty()}
  private valid(r:number){return this.active && r===this.revision}
  private list(){
    this.revision++;
    const root=this.contentEl, index=reviewIndex(this.host);
    root.empty();
    this.titleEl.setText(monitorString(this.host.settings.language||"auto","review"));
    const tabs=root.createDiv({cls:"t1p-cx-presets"});
    for(const key of ["islands","names"] as const){
      const tab=button(tabs,this.s(key)+" · "+index[key].length,()=>{this.tab=key;this.list()});
      tab.setAttribute("aria-pressed",String(key===this.tab));
    }
    const items=index[this.tab];
    const area=root.createDiv({cls:"t1p-inbox-group"});
    if(!items.length)area.createDiv({cls:"t1p-cx-empty",text:this.s("empty")});
    let pos=0;
    const next=()=>{
      for(const entry of items.slice(pos,pos+20)){
        const many=Array.isArray(entry);
        const label=many ? entry[0].basename+" × "+entry.length : entry.path;
        const row=button(area,label,()=>this.action(r=>many ? this.pair(r,entry) : this.orphan(r,entry)),"t1p-cx-row");
        if(many)row.createSpan({cls:"t1p-cx-meta",text:entry.slice(0,2).map(f=>f.path).join(" · ")});
      }
      pos+=20;
      if(pos<items.length){
        const more=button(area,cx(this.host.settings.language,"more"),()=>{more.remove();next()});
      }
    };
    next();
  }
  private action(run:(r:number)=>Promise<void>){
    if(this.busy||!this.active)return;
    const r=++this.revision;
    this.busy=true;
    void run(r).catch(()=>{if(this.valid(r))new Notice(this.s("failed"))}).finally(()=>{this.busy=false});
  }
  private detail(title:ReviewKey){
    const root=this.contentEl;
    root.empty();
    this.titleEl.setText(this.s(title));
    button(root.createDiv({cls:"t1p-cx-presets"}),"‹ "+this.s("back"),()=>this.list());
    return root;
  }
  private source(parent:HTMLElement,file:TFile) {
    button(parent,file.path,()=>this.action(async()=>{
      if(this.app.vault.getAbstractFileByPath(file.path)!==file)throw Error();
      await reviewLeaf(this.app).openFile(file);
    }),"t1p-link-open");
  }
  private async orphan(r:number,file:TFile){
    const from=await inspectNoteForReview(this.host,file);
    if(!this.valid(r))return;
    const matches=suggestLinks(this.host,from), root=this.detail("islands");
    this.source(root,from.file);
    if(!matches.length)root.createDiv({cls:"t1p-cx-empty",text:this.s("none")});
    for(const m of matches){
      const entry=root.createDiv({cls:"t1p-cx-preview"});
      this.source(entry,m.file);
      if(m.mention){
        entry.createDiv({cls:"t1p-cx-meta",text:this.s("title")+" · L"+m.mention[0]});
        entry.createEl("pre",{text:m.mention[1]});
      }
      if(m.tags.length)entry.createDiv({cls:"t1p-cx-meta",text:this.s("tags")+"  #"+m.tags.join("  #")});
      button(entry,this.s("preview"),()=>this.action(async rev=>{
        const to=await inspectNoteForReview(this.host,m.file);
        if(!this.valid(rev))return;
        if(to.path!==m.target+".md" || from.file.path!==from.path)throw Error();
        const change=plan<{edit:{inserted:string}}|null>("repair",[from.body,[{kind:"append-link",toTarget:m.target}]]);
        if(!change)throw Error();
        const page=this.detail("preview");
        this.source(page,from.file);
        const area=page.createDiv({cls:"t1p-cx-preview"});
        area.createEl("pre",{text:from.body.slice(-220)});
        area.createEl("code",{text:change.edit.inserted});
        this.source(page,to.file);
        button(page.createDiv({cls:"t1p-cx-actions"}),this.s("add"),
          ()=>this.action(id=>this.link(id,from,to)),"mod-cta");
      }));
    }
  }
  private async link(r:number,from:ReviewedFile,to:ReviewedFile) {
    if(!this.host.overlayManager.getOrphanNodeIds().has(from.path))throw Error();
    const result=await applyReviewedLink(this.app,from,to,this.paths);
    if(!result.ok||!result.undoSnapshot)throw Error();
    invalidateObservation(this.app,from.file);
    if(!this.valid(r))return;
    const root=this.detail("added");
    root.createDiv({cls:"t1p-cx-info",text:from.path+" → "+to.path});
    this.host.codexUI.graph?.highlight([from.path,to.path]);
    button(root.createDiv({cls:"t1p-cx-actions"}),this.s("undo"),()=>this.action(async id=>{
      const restored=await undoLastRepair(this.app,null,this.paths,undefined,result.undoSnapshot!);
      if(!restored)throw Error();
      invalidateObservation(this.app,from.file);
      if(this.valid(id)){new Notice(this.s("removed"));this.list()}
    }));
  }
  private async pair(r:number,group:TFile[],i=0,j=1){
    const pair=[group[i],group[j]];
    const [a,b]=await Promise.all(pair.map(f=>inspectNoteForReview(this.host,f)));
    if(!this.valid(r))return;
    if(a.file===b.file || a.file.basename.toLowerCase()!==b.file.basename.toLowerCase())throw Error();
    const decision=pairDecision(a,b);
    const marked=pairMark(this.app,decision.key)===decision.value;
    const page=this.detail("names");
    page.createDiv({cls:"t1p-cx-info",text:this.s(marked?"separate":a.body===b.body?"same":"different")});
    for(const [side,entry] of [a,b].entries()){
      const card=page.createDiv({cls:"t1p-cx-preview"});
      if(group.length>2) {
        const select=card.createEl("select",{attr:{"aria-label":entry.path}});
        group.forEach((f,k)=>{
          const opt=select.createEl("option",{text:f.path,value:String(k)});
          opt.selected=f===entry.file;
          opt.disabled=k===(side?i:j);
        });
        select.onchange=()=>this.action(rev=>this.pair(rev,group,side?i:+select.value,side?+select.value:j));
      }
      this.source(card,entry.file);
      card.createEl("pre",{text:entry.body.trim().slice(0,200)});
    }
    const bar=page.createDiv({cls:"t1p-cx-actions"});
    button(bar,cx(this.host.settings.language,"compare"),()=>this.host.codexUI.pair("compare",pair));
    button(bar,this.s(marked?"unmark":"mark"),()=>this.action(async rev=>{
      const now=await Promise.all(pair.map(async file=>{
        const body=await this.app.vault.read(file);
        if(isPathProtected(file.path,this.paths()) || this.app.vault.getAbstractFileByPath(file.path)!==file ||
            unsavedEdit(this.app,file,body))throw Error();
        return {file,path:file.path,key:fileKey(this.app,file),body};
      }));
      if(!this.valid(rev))return;
      const live=pairDecision(now[0],now[1]);
      if(live.key!==decision.key||live.value!==decision.value)throw Error();
      pairMark(this.app,live.key,marked?null:live.value);
      await this.pair(rev,group,i,j);
    }),marked?"":"mod-cta");
  }
}
