import { ButtonComponent, Modal, Notice, TFile } from "obsidian";
import type { CodexUI } from "./codexView";
import { errorKey, type Task } from "./codexTasks";
import { CodexError, hashId } from "./codexRuntime";
import { artifactBody, artifactPath, openEditor } from "./codexEvidence";
import { compareLines, fileIdentity, fileKey, indexVersion, linkPath, reviewLeaf } from "./localNotes";
import { isPathProtected } from "./types";
import { textPrefix } from "./pulseKernel";

export function button(el: HTMLElement, label: string, onClick: () => void, cls = "") {
  const b = new ButtonComponent(el).setButtonText(label).onClick(onClick).buttonEl;
  b.type = "button";
  if (cls) b.addClasses(cls.split(" "));
  return b;
}

export interface GraphFeedback {
  highlight(paths: string[], persist?: boolean): void;
  created(file: TFile, sources: TFile[]): void;
  protectedPaths(): string[];
}

export class LocalNotesPanel extends Modal {
  private openNow = true;
  private changes = new WeakSet<TFile>();
  changed(file: TFile) { this.changes.add(file) }
  constructor(private ui: CodexUI, private pair: TFile[], private mode: "compare" | "route") {
    super(ui.plugin.app);
  }
  onOpen() {
    this.modalEl.addClasses(["t1p-cx-modal","t1p-review", "is-"+this.mode]);
    this.contentEl.addClass("t1p-cx");
    this.titleEl.setText(this.ui.s(this.mode));
    void this.load().catch(()=>{ if (this.openNow) this.contentEl.setText(this.ui.s("sourceChanged")) });
  }
  onClose() {
    this.openNow=false;
    if (this.mode==="route") this.ui.graph?.highlight([]);
    if(this.ui.local===this)this.ui.local=undefined;
    this.contentEl.empty();
  }
  private async load() {
    const [left,right]=this.pair,root=this.contentEl,s=this.ui.s;
    if (left===right||this.pair.some(f=>this.ui.resolve(f.path)!==f)) throw new Error();
    const stale = () => root.createDiv({ cls: "t1p-cx-info is-problem", text: s("sourceChanged") });
    if(this.mode==="route"){
      const links=this.app.metadataCache.resolvedLinks;
      const original = new Map(this.app.vault.getMarkdownFiles().map(file => [file.path, file] as const));
      const path = linkPath(links, new Set(original.keys()), left.path, right.path, () => !this.openNow);
      if(!path){root.createDiv({cls:"t1p-cx-empty",text:s("noRoute")});return;}
      const paths=[left.path,...path.map(e=>e.to)];
      const files = paths.map(p => original.get(p)!);
      const large = original.size >= 2048;
      original.clear();
      // The filesystem clock can trail performance.now(). Pin identities for
      // this route only, including intermediate notes, before the first await.
      const observed = files.map(f => ({ ...fileIdentity(this.app,f), index: indexVersion(f) }));
      const validPath = () => {
        const live = this.app.metadataCache.resolvedLinks;
        return files.every((f,i) => {
          if (this.ui.resolve(paths[i]) !== f || this.changes.has(f) ||
            indexVersion(f) !== observed[i].index) return false;
          const now = fileIdentity(this.app, f);
          return now.key === observed[i].key && now.version === observed[i].version;
        }) && path.every(e => (live[e.from]?.[e.to] > 0) === e.forward &&
          (live[e.to]?.[e.from] > 0) === e.reverse);
      };
      if (large) await new Promise<void>(resolve => setTimeout(resolve, 0));
      else await Promise.resolve();
      if(!this.openNow)return;
      if (!validPath()) { stale(); return; }
      this.ui.graph?.highlight(paths,true);
      root.createDiv({cls:"t1p-cx-meta",text:s("direction")});
      const pick = new Set<TFile>();
      let send: HTMLButtonElement | undefined;
      const list=root.createDiv({cls:"t1p-link-steps"});
      for(const [i,f] of files.entries()){
        if (i && i % 128 === 0) {
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          if (!this.openNow) return;
        }
        const row=list.createDiv({cls:"t1p-link-step"});
        const box=row.createEl("input",{type:"checkbox",attr:{"aria-label":s("add")+" "+f.path}});
        box.addEventListener("change",()=>{if(box.checked)pick.add(f);else pick.delete(f);if(send)send.disabled=!pick.size;});
        const edge=i?path[i-1]:undefined;
        row.createSpan({text:edge?(edge.forward?(edge.reverse?"↔":"→"):"←"):"●"});
        button(row,f.path,()=>this.openFile(f),"t1p-link-open");
      }
      const actions=root.createDiv({cls:"t1p-cx-actions"});
      button(actions,s("exit"),()=>this.close());
      send = button(actions, s("send"), () => {
        if (!pick.size) return;
        try {
          if (!validPath()) throw new Error();
        } catch { new Notice(s("sourceChanged")); return; }
        this.close(); this.ui.compose([...pick], true);
      }, "mod-cta");
      send.disabled=!pick.size;
      return;
    }
    const ends = this.pair.map(f => ({ path: f.path, ...fileIdentity(this.app,f) }));
    const validEnds = () => this.pair.every((f,i) => {
      if (this.ui.resolve(f.path) !== f) return false;
      const now = fileIdentity(this.app,f);
      return now.key === ends[i].key && (f.path !== ends[i].path || now.version === ends[i].version);
    });
    const bodies=await Promise.all(this.pair.map(f=>openEditor(this.app,f)?.getValue()??this.app.vault.read(f)));
    if(!this.openNow)return;
    if(!validEnds()) { stale(); return; }
    const reviewed = new Map(this.pair.map((file,i) => [file, hashId(bodies[i])]));
    const sides=compareLines(bodies[0],bodies[1]);
    const tools=root.createDiv({cls:"t1p-cx-presets"});
    const area=root.createDiv({cls:"t1p-note-pair"});
    const show=(only:boolean)=>{
      area.empty();
      for(const [index,rows] of sides.entries()){
        const f=this.pair[index],col=area.createDiv({cls:"t1p-note-side"});
        button(col,f.path,()=>this.openFile(f),"t1p-link-open");
        const shared=rows.filter(x=>x.shared).length;
        col.createDiv({cls:"t1p-cx-meta",text:s("shared")+" "+shared+" · "+s("distinct")+" "+(rows.length-shared)});
        const view=col.createDiv({cls:"t1p-note-lines"});
        const filtered=only?rows.filter(x=>!x.shared):rows;
        let at=0;
        const batch=()=>{
          for(const line of filtered.slice(at,at+120))
            view.createDiv({cls:(line.shared?"is-shared":"is-distinct")+(line.todo?" is-task":""),text:line.text});
          at+=120;
          if(at<filtered.length){
            const more=button(view,s("more"),()=>{more.remove();batch()});
          }
        };
        batch();
      }
    };
    button(tools,s("all"),()=>show(false));
    button(tools,s("differences"),()=>show(true));
    show(false);
    const bar=root.createDiv({cls:"t1p-cx-actions"});
    button(bar,s("exit"),()=>this.close());
    button(bar,s("send"),()=>{
      try { if (!validEnds()) throw new Error() }
      catch { new Notice(s("sourceChanged")); return; }
      this.close();
      this.ui.compose(this.pair, false, undefined, undefined, reviewed);
    },"mod-cta");
  }
  private openFile(f:TFile) {
    if(this.ui.resolve(f.path)!==f){new Notice(this.ui.s("sourceChanged"));return;}
    this.close();
    void reviewLeaf(this.app).openFile(f,{active:true}).catch(()=>new Notice(this.ui.s("invalid")));
  }
}

export class SaveResultPanel extends Modal {
  private active=false;
  private writing=false;
  constructor(private ui: CodexUI, private task: Task, private files: TFile[], private text: string){
    super(ui.plugin.app);
  }
  onClose(){
    this.active=false;this.text="";this.contentEl.empty();
    if(!this.writing&&this.ui.saving===this)this.ui.saving=undefined;
  }
  onOpen(){
    this.active=true;
    const s=this.ui.s,app=this.app,root=this.contentEl;
    this.modalEl.addClass("t1p-cx-modal");root.addClass("t1p-cx");this.titleEl.setText(s("saveResult"));
    const heading=root.createEl("label",{text:s("titleLabel"),cls:"t1p-save-field"});
    const name=heading.createEl("input",{type:"text",cls:"t1p-result-name"});
    const completed=this.task.timeline.find(m=>m.state==="completed")?.at??this.task.created;
    const when=new Date(completed).toISOString().replace("T"," ").slice(0,16)+" UTC";
    const stem = (this.files[0]?.basename || "Codex").replace(/[#^\[\]]/g, "-");
    name.value = (textPrefix(stem, 96, true).trim() || "Codex") + " · " + s("resultNote") + " " + when.slice(0, 10);
    const container=root.createEl("label",{text:s("folder"),cls:"t1p-save-field"});
    const folder=container.createEl("select",{cls:"t1p-result-folder"});
    const guards=()=>this.ui.graph?.protectedPaths()||[];
    folder.createEl("option",{value:"",text:"/"});
    const options=app.vault.getAllFolders().filter(f=>f.path!=="/"&&!isPathProtected(f.path,guards()));
    for(const f of options) folder.createEl("option",{value:f.path,text:f.path});
    const preferred=app.fileManager.getNewFileParent(this.files[0]?.path||"").path;
    if(options.some(f=>f.path===preferred))folder.value=preferred;
    root.createDiv({cls:"t1p-cx-meta",text:s("savePreview")});
    const preview=root.createEl("pre",{cls:"t1p-cx-answer t1p-result-preview"});
    const info=root.createDiv({cls:"t1p-cx-info is-problem",attr:{role:"status"}});
    const bar=root.createDiv({cls:"t1p-cx-actions"});
    button(bar,s("exit"),()=>this.close());
    const create=button(bar,s("create"),()=>void save(),"mod-cta t1p-result-create");
    const compose=()=>{
      const path=artifactPath(folder.value,name.value,guards());
      if(folder.value&&!app.vault.getFolderByPath(folder.value))throw new CodexError("badTitle");
      if(app.vault.getAbstractFileByPath(path))throw new CodexError("exists");
      const sources=this.task.sources;
      if(!sources?.length||this.files.length!==sources.length||this.files.some((f,i)=>
        this.ui.resolve(f.path)!==f||fileKey(app,f)!==sources[i].key))throw new CodexError("missingSource");
      for (const f of this.files) {
        // The kernel emits literal text for # paths. Asking the host to resolve
        // that text as a link can match an unrelated note plus a heading.
        if (f.path.includes("#")) continue;
        const dest = app.metadataCache?.getFirstLinkpathDest?.(f.path, path);
        if (dest && dest !== f) throw new CodexError("badLink");
      }
      return { path, body: artifactBody(name.value, this.text, when, this.files.map(f => f.path), this.task.threadId, folder.value, s("unlinkedSource")) };
    };
    const update=()=>{
      try{preview.setText(compose().body);info.empty();create.disabled=this.writing;}
      catch(e){preview.empty();create.disabled=true;info.setText(s(errorKey(e)))}
    };
    const save=async()=>{
      if(this.writing||this.task.artifact||!this.active)return;
      this.writing=true;create.disabled=true;name.disabled=folder.disabled=true;
      try{
        await this.ui.tasks.access(this.task);
        if(!this.active||this.task.artifact||this.ui.tasks.current?.key!==this.task.owner)return;
        const target=artifactPath(folder.value,name.value,guards());
        if(await app.vault.adapter.exists?.(target))throw new CodexError("exists");
        if(!this.active||this.task.artifact||this.ui.tasks.current?.key!==this.task.owner||!this.ui.tasks.verified)return;
        const {path,body}=compose();
        if(path!==target)throw new CodexError("previewChanged");
        if(body!==preview.textContent||this.task.answer!==this.text)throw new CodexError("previewChanged");
        const file=await app.vault.create(path,body);
        // Only a successful, unique create may request a graph effect.
        const indexed=this.ui.tasks.rememberArtifact(this.task,file);
        if(this.active)this.close();
        new Notice(s(indexed?"saved":"savedNoIndex")+" · "+file.path);
        this.ui.saved(this.task);
        this.ui.graph?.created(file,this.files);
      }catch(e){
        if(this.active)info.setText(s(e instanceof CodexError?e.key:"writeFailed"));
      }finally{
        this.writing=false;name.disabled=folder.disabled=false;create.disabled=!!this.task.artifact;
        if(!this.active&&this.ui.saving===this)this.ui.saving=undefined;
      }
    };
    name.addEventListener("input",update);folder.addEventListener("change",update);update();
  }
}
