import { NativeGraphOverlayManager } from "../../src/nativeGraphOverlay";
import { DEFAULT_SETTINGS } from "../../src/types";
import { TFile } from "obsidian";

export function installDom(win) {
  const P = win.HTMLElement.prototype;
  P.createEl = function(tag, o = {}) { const e = this.ownerDocument.createElement(tag); if (o.cls) e.className = Array.isArray(o.cls)?o.cls.join(" "):o.cls; if (o.text != null) e.textContent = o.text; if (o.attr) for (const [k,v] of Object.entries(o.attr)) e.setAttribute(k, String(v)); this.appendChild(e); return e; };
  P.createDiv = function(o){ return this.createEl("div", o); };
  P.createSpan = function(o){ return this.createEl("span", o); };
  P.addClass = function(...c){ this.classList.add(...c); };
  P.removeClass = function(...c){ this.classList.remove(...c); };
  P.toggleClass = function(c, v){ this.classList.toggle(c, v); };
  P.hasClass = function(c){ return this.classList.contains(c); };
  P.setText = function(t){ this.textContent = t; };
  P.empty = function(){ this.replaceChildren(); };
}

export function mount(doc) {
  installDom(doc.defaultView);
  const container = doc.createElement("div"); container.className="workspace-leaf-content"; container.setAttribute("data-type","graph");
  doc.body.appendChild(container);
  const host = container.createDiv({cls:"view-content"});
  host.style.width="1200px"; host.style.height="800px";
  const cv = host.createEl("canvas"); cv.width=1200; cv.height=800; cv.style.width="1200px"; cv.style.height="800px";
  const controls = host.createDiv({cls:"graph-controls is-close"});
  controls.style.cssText="position:absolute;top:10px;right:10px;width:36px;height:70px;";
  const now = Date.now();
  const contents = new Map();
  const files = [];
  const resolved = {}; const unresolved = {};
  for (let i=0;i<12;i++){
    const p = (i<8?"notes/":"solo/")+"note"+i+".md";
    const f = new TFile(p); f.stat.mtime = now - i*3600_000; f.stat.ctime = f.stat.mtime;
    files.push(f);
    contents.set(p, "# note"+i+"\n\nSome meaningful body text for this note number "+i+" with enough words to count as a real note.\n");
    resolved[p] = i<8 ? { ["notes/note"+((i+1)%8)+".md"]: 1 } : {};
    unresolved[p] = i===2 ? { "ghost-target": 1 } : {};
  }
  contents.set("notes/note2.md", contents.get("notes/note2.md")+"\n[[ghost-target]]\n");
  const store = new Map();
  const nodes = files.map((f,i)=>({ id:f.path, x: 200+(i%4)*180, y: 150+Math.floor(i/4)*200 }));
  const renderer = { nodes, links: [], panX:0, panY:0, scale:1, changed(){} };
  const leaf = { view: { containerEl: container, renderer } };
  const opened = [];
  const app = {
    vault: {
      configDir: ".obsidian",
      getMarkdownFiles: ()=>files,
      getAbstractFileByPath: (p)=>files.find(f=>f.path===p)||null,
      cachedRead: async (f)=>contents.get(f.path)||"",
      read: async (f)=>contents.get(f.path)||"",
      modify: async (f,c)=>{ contents.set(f.path,c); f.stat.mtime=Date.now(); },
      process: async (f,fn)=>{ const c=fn(contents.get(f.path)||""); contents.set(f.path,c); return c; },
      create: async (p,c)=>{ const f=new TFile(p); files.push(f); contents.set(p,c); return f; },
      createFolder: async (p)=>{ store.set(p,""); },
      on: ()=>({}), offref(){},
      adapter: { exists: async p=>store.has(p), read: async p=>store.get(p)||"", write: async (p,c)=>{store.set(p,c);}, remove: async p=>{store.delete(p);} },
    },
    metadataCache: { resolvedLinks: resolved, unresolvedLinks: unresolved, getFileCache: ()=>({ tags: [], links: [] }), on:()=>({}), offref(){}, getFirstLinkpathDest:()=>null },
    workspace: { getLeavesOfType: (t)=>t==="graph"?[leaf]:[], getActiveFile:()=>null, getLeaf:()=>({openFile: async f=>{opened.push(f.path);}}), on:()=>({}), offref(){} },
  };
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  settings.autoFitGraphViewport=false; settings.language="zh"; settings.exemptFolders=[];
  settings.agents=[{id:"A01",name:"A01 Lead",duty:"lead",avatarUrl:"",color:"#0284c7",accentRgb:"2, 132, 199"},{id:"E01",name:"E01 Eng",duty:"eng",avatarUrl:"",color:"#10b981",accentRgb:"16, 185, 129"}];
  const state={test:false,reconnects:0,requests:[],results:[]};
  globalThis.__notices=[];
  const manager = new NativeGraphOverlayManager(app, {
    onCodexDrop:(paths,drag)=>state.requests.push({paths,drag}),
    onCodexTasks:path=>state.results.push(path),
    getVersion:()=>"0.13.0", getSettings:()=>settings, saveSettings: async()=>{},
    getServerStatus:()=>({listening:true,port:18923,error:"",lastPacketAt:0,jsonlEnabled:false,jsonlPath:""}),
    onActivityChange(){}, onTriggerTest(){ state.test=!state.test; manager.broadcastDomSync(); },
    isTestLoopRunning:()=>state.test, onReconnectServer(){state.reconnects++;}, onApplyPreset(){},
  });
  manager.syncLeaves();
  const ov = [...manager.overlays.values()][0];
  return { manager, ov, host, settings, state, opened, files, contents, app };
}
