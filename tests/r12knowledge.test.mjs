import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import fs from "node:fs";

const mock=fs.readFileSync("tests/fixtures/obsidian-stub.js","utf8")
.replace("export class Modal {}",`
class Element {
  constructor({text=""}={}){this.text=text;this.children=[]}
  empty(){this.children=[]}
  setText(v){this.text=v}
  setAttribute(){}
  addClass(){}
  addClasses(){}
  createDiv(opts){const n=new Element(opts);this.children.push(n);return n}
  createEl(_,opts){return this.createDiv(opts)}
  createSpan(opts){return this.createDiv(opts)}
  all(){return [this,...this.children.flatMap(c=>c.all())]}
}
export class Modal {
  constructor(app){this.app=app;this.titleEl=new Element();this.contentEl=new Element();this.modalEl=new Element()}
  open(){this.app.panel=this;this.onOpen()}
  close(){this.onClose()}
}`)
.replace("export class ButtonComponent {}",`
export class ButtonComponent {
  constructor(el){this.buttonEl=el.createDiv()}
  setButtonText(v){this.buttonEl.setText(v);return this}
  onClick(fn){this.buttonEl.click=fn;return this}
}`);
const {outputFiles}=await build({stdin:{contents:[
  'export * from "./src/knowledgeReview"',
  'export * from "./src/knowledgeI18n"',
  'export {applyReviewedLink,undoLastRepair} from "./src/vaultRepairEngine"',
  'export {TFile} from "obsidian"',
].join("\n"),resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,platform:"node",format:"esm",
  external:["electron"],loader:{".png":"dataurl"},plugins:[{name:"modal",setup(b){
    b.onResolve({filter:/^obsidian$/},()=>({path:"obsidian",namespace:"test"}));
    b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:mock}));
  }}]});
const api=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text+"\n//# sourceURL=review-test.mjs").toString("base64"));
const tick=async()=>{for(let i=0;i<12;i++)await new Promise(resolve=>setImmediate(resolve))};
const source="incoming/Shift.md", east="East/Bill.md", west="West/Bill.md";

function setup(){
  const notes=new Map([[source,"# Shift\r\nHand-off\r\nSee Bill.\r\n"],[east,"East 87"],[west,"West 81"],
    ["C.md","Another"],["Hidden/Ref.md","Protected"],["Tag.md","Shared tag only"]]);
  const files=new Map([...notes.keys()].map(p=>[p,new api.TFile(p)]));
  const tags=new Map([[source,"#dock"],[east,"#dock"],["Tag.md","#dock"],["Hidden/Ref.md","#dock"]]);
  const reads=[], storage=new Map(), disk=new Map();
  const read=async f=>{reads.push(f.path);return notes.get(f.path)};
  const app={
    metadataCache:{
      getFileCache:f=>({tags:tags.has(f.path)?[{tag:tags.get(f.path)}]:[]}),
      getFirstLinkpathDest:name=>files.get(name+".md")||null,
      resolvedLinks:{},
    },
    vault:{
      getAbstractFileByPath:path=>files.get(path),
      getMarkdownFiles:()=>[...files.values()],read,cachedRead:read,
      process:async(f,fn)=>{notes.set(f.path,fn(notes.get(f.path)))},
      adapter:{exists:async p=>disk.has(p),read:async p=>disk.get(p),write:async(p,value)=>{disk.set(p,value)}},
    },
    workspace:{getLeavesOfType:()=>[]},
    loadLocalStorage:k=>storage.get(k),saveLocalStorage:(k,v)=>v===null?storage.delete(k):storage.set(k,v),
  };
  const host={app,settings:{language:"en",protectedPaths:["Hidden"]},register(){},codexUI:{},
    overlayManager:{getOrphanNodeIds:()=>new Set([source,"C.md","Hidden/Ref.md"])}};
  const inspect=p=>api.inspectNoteForReview(host,files.get(p));
  const apply=(a,b)=>api.applyReviewedLink(app,a,b,()=>host.settings.protectedPaths);
  const find=label=>app.panel.contentEl.all().find(el=>el.text.startsWith(label)&&el.click);
  const click=async label=>{
    const btn=find(label);
    assert.ok(btn,"Missing "+label+" in "+app.panel.contentEl.all().map(e=>e.text));
    btn.click();
    await tick();
    for(let i=0;i<200 && app.panel.busy;i++)await new Promise(resolve=>setTimeout(resolve,4));
  };
  return {host,app,notes,files,reads,storage,inspect,apply,find,click};
}

test("R12 suggestions use title and tags from a single selected note, never arbitrary neighbours",async()=>{
  const {host,app,reads,inspect}=setup();
  const index=api.reviewIndex(host);
  assert.deepEqual(index.islands.map(f=>f.path),[source,"C.md"]);
  assert.deepEqual(index.names.map(g=>g.map(f=>f.path)),[[east,west]]);
  assert.deepEqual(reads,[]);
  const from=await inspect(source);
  const suggestions=api.suggestLinks(host,from);
  assert.deepEqual(suggestions.map(m=>m.file.path),[east,west,"Tag.md"]);
  assert.deepEqual(suggestions[0].mention,[3,"See Bill."]);
  assert.equal(suggestions[2].mention,null);
  assert.deepEqual(suggestions[0].tags,["dock"]);
  await inspect(source);
  assert.deepEqual(reads,[source]);
  app.metadataCache.getFirstLinkpathDest=()=>null;
  assert.deepEqual(api.suggestLinks(host,from),[]);
});

test("R12 hosts the preview and confirmed link in the existing protected repair and undo flow",async()=>{
  const {host,notes,reads,find,click}=setup(),original=notes.get(source);
  api.openKnowledgeReview(host);
  assert.equal(reads.length,0);
  await click(source);
  await click("Preview link");
  assert.equal(notes.get(source),original);
  assert.ok(host.app.panel.contentEl.all().some(e=>e.text==="\r\n- [[East/Bill]]\r\n"));
  const send=find("Append link");
  send.click();send.click();
  for(let i=0;i<200 && !find("Undo link");i++) await new Promise(resolve=>setTimeout(resolve,4));
  assert.equal(notes.get(source),original+"\r\n- [[East/Bill]]\r\n");
  notes.set(source,notes.get(source)+"Handwritten\r\n");
  await click("Undo link");
  assert.equal(notes.get(source),original+"Handwritten\r\n");
});

test("R12 stale source, rewritten destination, replacement, dirty editor or new protection prevents writing",async()=>{
  for(const change of ["source","destination","replaced","dirty","lock","redirect"]){
    const {host,app,files,notes,inspect,apply}=setup();
    const a=await inspect(source), b=await inspect(east);
    if(change==="source")notes.set(source,"New text");
    if(change==="destination")notes.set(east,"New text");
    if(change==="replaced")files.set(east,new api.TFile(east));
    if(change==="dirty")app.workspace.getLeavesOfType=()=>[{view:{file:a.file,getMode:()=>"source",editor:{getValue:()=>"typing"}}}];
    if(change==="lock")host.settings.protectedPaths.push(east);
    if(change==="redirect")app.metadataCache.getFirstLinkpathDest=()=>files.get(west);
    const before=notes.get(source);
    const result=await apply(a,b);
    assert.equal(result.ok,false,change);
    assert.equal(notes.get(source),before,change);
  }
});

test("R12 scoped undo refuses a newer repair or user-rewritten link",async()=>{
  const {app,notes,inspect,apply}=setup();
  const one=await apply(await inspect(source),await inspect(east));
  const two=await apply(await inspect("C.md"),await inspect(west));
  assert.ok(one.ok&&two.ok);
  const latest=notes.get("C.md");
  assert.equal(await api.undoLastRepair(app,null,[],undefined,one.undoSnapshot),0);
  assert.equal(notes.get("C.md"),latest);
  notes.set("C.md",latest.replace("West/Bill","East/Bill"));
  assert.equal(await api.undoLastRepair(app,null,[],undefined,two.undoSnapshot),0);
  assert.match(notes.get("C.md"),/East\/Bill/);
});

test("R12 mark or unmark a same-name pair locally, with no body text in storage",async()=>{
  const {app,host,notes,storage,inspect,click}=setup();
  const a=await inspect(east), b=await inspect(west);
  assert.deepEqual(api.pairDecision(a,b),api.pairDecision(b,a));
  assert.notDeepEqual(api.pairDecision(a,b),api.pairDecision(a,{...b,body:"Changed"}));
  const before=[...notes];
  api.openKnowledgeReview(host);
  await click("Same-name notes");await click("Bill × 2");
  await click("Keep as distinct notes");
  assert.equal(storage.size,1);
  assert.doesNotMatch(JSON.stringify([...storage]),/East|West|Bill/);
  await click("Remove mark");
  assert.equal(storage.size,0);
  assert.deepEqual([...notes],before);
  notes.set(west,"Changed");
  await click("Keep as distinct notes");
  assert.equal(storage.size,0);
  app.panel.close();
});

test("R16 legacy pair decisions stay separate for identically named vaults, even without stable paths",async t=>{
  const store=new Map(), previous=globalThis.window;
  globalThis.__pulseTestApiVersion="1.7.2";
  globalThis.window={localStorage:{
    getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k),
  }};
  t.after(()=>{
    delete globalThis.__pulseTestApiVersion;
    if(previous===undefined)delete globalThis.window;else globalThis.window=previous;
  });
  const open=async root=>{
    const f=setup();
    delete f.app.loadLocalStorage;delete f.app.saveLocalStorage;
    f.app.vault.getName=()=>"Vault";
    if(root)f.app.vault.adapter.getBasePath=()=>root;
    api.openKnowledgeReview(f.host);
    await f.click("Same-name notes");await f.click("Bill × 2");
    return f;
  };
  const a=await open("/a/Vault"),b=await open("/b/Vault");
  await a.click("Keep as distinct notes");await b.click("Keep as distinct notes");
  assert.equal(store.size,2);
  assert.doesNotMatch(JSON.stringify([...store]),/Bill|East|West|Vault/);
  await a.click("Remove mark");assert.equal(store.size,1);
  await b.click("Remove mark");assert.equal(store.size,0);
  const c=await open(null);
  await c.click("Keep as distinct notes");
  await c.click("Remove mark");
  assert.equal(store.size,0);
});
