import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {build} from "esbuild";

// This gate also runs on the Node-only release builder. Exercise the shipped
// WASM through the same host classes, without requiring Chromium or a vault.
const source=file=>readFileSync(file,"utf8");
const css=source("styles.css");
const built=await build({
  stdin:{resolveDir:process.cwd(),contents:["pulseKernel","peerRail","dockPanel","nativeGraphOverlay","codexJellyfish"]
    .map(file=>'export * from "./src/'+file+'"').join("\n")},
  bundle:true,write:false,platform:"node",format:"esm",external:["electron"],loader:{".png":"dataurl"},
  alias:{obsidian:resolve("tests/fixtures/obsidian-stub.js")},
  plugins:[{name:"leaf",setup(b){
    b.onLoad({filter:/nativeGraphOverlay\.ts$/},({path})=>({
      contents:source(path)+"\nexport {GraphLeafOverlay};",loader:"ts"
    }));
  }}]
});
const api=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text+
  "\n//# sourceURL=rail-gate.mjs").toString("base64"));

class Element extends EventTarget {
  children=[]; dataset={}; classes=new Set(); attrs={}; isConnected=true;
  ownerDocument={createElementNS:(_,tag)=>new Element(tag)};
  style={setProperty(k,v){this[k]=v}};
  constructor(tag="div"){super();this.tag=tag}
  get firstElementChild(){return this.children[0]}
  get childElementCount(){return this.children.length}
  addClass(...names){names.forEach(c=>this.classes.add(c))}
  removeClass(...names){names.forEach(c=>this.classes.delete(c))}
  toggleClass(c,on){if(on)this.addClass(c);else this.removeClass(c)}
  hasClass(c){return this.classes.has(c)}
  setAttribute(k,v){this.attrs[k]=String(v)}
  setText(v){this.textContent=v}
  remove(){const p=this.parentElement;if(p)p.children.splice(p.children.indexOf(this),1);this.parentElement=null}
  insertBefore(el,next){el.remove();el.parentElement=this;this.children.splice(next?this.children.indexOf(next):this.children.length,0,el)}
  append(el){this.insertBefore(el,null)}
  prepend(el){this.insertBefore(el,this.children[0])}
  replaceChildren(...items){for(const child of [...this.children])child.remove();items.forEach(el=>this.append(el))}
  createSpan({cls}){const el=new Element();el.addClass(...cls.split(" "));this.append(el);return el}
  createDiv(o){return this.createSpan(o)}
  querySelector(){return null}
  getBoundingClientRect(){return {top:0,left:0,right:800,width:800,height:this.height??560}}
}
function fixture(){
  const hosts=[{id:"grok",detected:true,enabled:true,roles:["Moss","Reef","Cloud"].map(name=>({name}))},
    {id:"codex",name:"Codex",detected:true,enabled:true}];
  const state=api.plan("trace-rail",{scope:"graph",hosts,running:["sample-a","sample-a"],titles:{"sample-a":"Sky"},
    peers:[{parent:"obsidian",id:"test",name:"Bridge",kind:"plugin"}]});
  const host=new Element(),dock=new Element(),cards=dock.createDiv({cls:"cards"});
  const rail=new api.ParticipantRail(host,dock,cards,()=>{},()=>{},()=>{});
  const sync=(full=false,links=true)=>rail.sync(state,hosts,"en",full,new Set(),links);
  sync();
  return {host,dock,rail,sync,state,rows:()=>cards.firstElementChild.children};
}

test("avatar circuits have two real ports and 45 degree bends, never note endpoints",()=>{
  const {rail,sync,rows}=fixture();
  const lines=rail.circuit.children.filter(n=>n.tag==="polyline");
  assert.equal(lines.length,rows().length-1);
  const sides=new Set();
  lines.forEach((line,i)=>{
    const p=line.attrs.points.split(" ").map(Number);
    assert.equal(p.length,12);
    const middle=el=>parseFloat(el.style.top)+parseFloat(el.style.height)/2;
    assert.equal(p[1],middle(rows()[i]));assert.equal(p[11],middle(rows()[i+1]));
    for(const k of [2,6]){
      assert.ok(p[k]!==p[k+2]);assert.equal(Math.abs(p[k]-p[k+2]),Math.abs(p[k+1]-p[k+3]));
    }
    sides.add(Math.sign(p[4]-p[0]));
  });
  assert.equal(sides.size,2);
  const graph=source("src/nativeGraphOverlay.ts");
  assert.match(graph,/getBotHandoffAnchorPoint: \(id\) => this\.dock\.getBotHandoffAnchorPoint/);
  assert.match(graph,/getBotAnchorPoint: \(\) => null/);
  assert.match(css,/\.bbp-rail-pcb\s*\{[^}]*stroke:var\(/);
  sync(true,false);assert.equal(rail.circuit,undefined);
});

test("the live rail mode button opens real work capsules and collapses them again",()=>{
  const {sync,dock,state,rows}=fixture();
  const panel=Object.create(api.DockPanel.prototype);
  const saved=[];
  Object.assign(panel,{dockMode:"mini",dockEl:dock,controls:new Map(),trailPopoverEl:new Element(),
    morePopoverEl:new Element(),fitToolbar(){},syncDomState(){sync(panel.dockMode==="full")},
    cb:{getSettings:()=>({}),getRail:()=>state,onPersistDockMode:m=>saved.push(m),onDockModeChanged(){}}});
  assert.match(source("src/dockPanel.ts"),/^\s*this\.addOrbControl\(orbRowEl, "mode"/m);
  panel.addOrbControl(new Element(),"mode","layout-grid","t1p-orb-chip");
  const toggle=()=>panel.controls.get("mode").el.dispatchEvent(new Event("click"));
  toggle();
  assert.equal(rows()[0].children[1].children[0].textContent,"Sky");
  assert.ok(rows()[0].hasClass("bbp-capsule")&&parseFloat(rows()[0].style.width)>100);
  assert.equal(rows()[1].children.length,1);
  toggle();
  assert.equal(rows()[0].hasClass("bbp-capsule"),false);
  assert.equal(rows()[0].children.length,1);
  assert.deepEqual(saved,["full","mini"]);
  assert.match(css,/\.bbp-person\.bbp-capsule\s*\{[^}]*border-radius:/);
});

test("background turns leave the eye free to inspect notes, a real note preempts it",t=>{
  t.mock.timers.enable({apis:["Date"],now:10000});
  const eye=new api.CodexJellyfishRenderer();
  const leaf=Object.create(api.GraphLeafOverlay.prototype);
  const other={id:"outside",state:"running",op:"command",actor:"codex"};
  const monitor={eye:{ongoing:[other],until:0},peers:{revision:0},label:k=>k};
  const manager=Object.assign(Object.create(api.NativeGraphOverlayManager.prototype),{
    cb:{monitor,isTestLoopRunning:()=>false,onActivityChange(){}},armSignature:"",peerRevision:0,
    markdownFile:p=>p==="Leaf.md"?{path:p}:null,isReplaying:()=>false,
    getSettings:()=>({enableIdlePatrol:true}),overlays:new Map([[1,leaf]])});
  let visits=0;
  Object.assign(leaf,{manager,codexJellyfish:eye,dock:{setPatrolBots(){}},patrolInspectNodes:[],patrolCompletedOrder:[],
    patrolBots:new Map(),patrolTargets:new Map(),idleQuietSinceMs:0,ambientHealthScannedAt:Date.now(),
    ingestCodexSignal:signal=>eye.ingestSignal(signal),stepEyeballHealthPatrol(){visits++}});
  const step=()=>leaf.stepIdlePatrol({},new Map([["Leaf.md",{x:80,y:80}]]),0,Date.now(),true);
  manager.monitorChanged([],true);step();t.mock.timers.tick(3001);step();
  assert.equal(leaf.eyeDuty(),"scanning");assert.ok(eye.isIdlePatrolHolding());assert.equal(visits,1);
  monitor.eye.ongoing.push({...other,id:"here",path:"Leaf.md",op:"read"});
  manager.monitorChanged([]);step();
  assert.equal(leaf.eyeDuty(),"codexActive");assert.equal(eye.isIdlePatrolHolding(),false);
  monitor.eye.ongoing.pop();manager.monitorChanged([]);
  t.mock.timers.tick(1500);step();t.mock.timers.tick(3001);step();
  assert.ok(eye.isIdlePatrolHolding());assert.equal(visits,2);
  assert.match(source("src/nativeGraphOverlay.ts"),/this\.stepIdlePatrol\(this\.ctx/);
});

test("running participants move up before clipping, smaller translucent standby faces stay below",()=>{
  const {rows,host,rail,state}=fixture();
  assert.deepEqual(state.people.map(p=>p.kind),["thread","role","role","role"]);
  const first=rows()[0],last=rows().at(-1);
  assert.ok(parseFloat(last.style.height)<parseFloat(first.style.height));
  assert.match(css,/\.bbp-person\[data-work=idle\]\s*\{[^}]*opacity:\.4\b/);
  for(let i=0;i<state.people.length;i++)rail.demo(["Leaf.md"],["write"]);
  assert.equal(rows()[0],last);
  assert.equal(last.dataset.work,"write");
  assert.ok(parseFloat(first.style.top)>parseFloat(last.style.top));
  host.height=180;rail.fit();
  assert.equal(rows()[0],last);assert.equal(rail.more.textContent,"+3");
  host.height=550;rail.end();
  assert.equal(rows()[0].dataset.work,"running");assert.equal(rows().at(-1).dataset.work,"idle");
});
