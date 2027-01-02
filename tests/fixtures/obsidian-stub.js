export const Platform = { isDesktopApp: true, isMobile: false };
export class TAbstractFile { constructor(p=""){ this.path=p; this.name=p.split("/").pop(); } }
export class TFile extends TAbstractFile { constructor(p=""){ super(p); this.basename=this.name.replace(/\.md$/i,""); this.extension="md"; this.stat={mtime:Date.now(),ctime:Date.now(),size:100}; const d=p.includes("/")?p.slice(0,p.lastIndexOf("/")):"/"; this.parent={path:d,name:d.split("/").pop(),children:[]}; } }
export class Notice {
  constructor(msg) {
    this.noticeEl = new EventTarget();
    (globalThis.__notices ||= []).push(String(msg));
    globalThis.__noticeInstances?.push(this);
  }
  hide() { this.hidden = true; }
}
export class Modal {}
export class FuzzySuggestModal {}
export class ButtonComponent {}
export class Menu { constructor(){ this.items=[]; } addItem(fn){ const it={ title:"", cb:null, setTitle(t){this.title=t;return this;}, setIcon(){return this;}, setChecked(){return this;}, onClick(c){this.cb=c;return this;} }; fn(it); this.items.push(it); return this; } addSeparator(){return this;} showAtMouseEvent(){ globalThis.__menu=this; } }
export class Plugin {} export class PluginSettingTab {} export class Setting {} export class App {} export class WorkspaceLeaf {}
export function setIcon(el, name){ const s=el.ownerDocument.createElementNS("http://www.w3.org/2000/svg","svg"); s.setAttribute("class","svg-icon"); s.setAttribute("width","16"); s.setAttribute("height","16"); el.replaceChildren(s); }
export async function requestUrl(){ return {status:200,json:{ok:true}}; }

export function requireApiVersion(version) {
  const actual = (globalThis.__pulseTestApiVersion || "1.16.0").split(".").map(Number);
  const expected = version.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (actual[i] !== expected[i]) return actual[i] > expected[i];
  }
  return true;
}

export class MarkdownView {}

// Host declarations for bundles that do not open the report. Native Markdown
// rendering is exercised in Obsidian, never emulated by an HTML substitute.
export class Component { load(){} unload(){} }
export class MarkdownRenderer {
  static async render(){throw new Error("MarkdownRenderer requires the Obsidian host")}
}
