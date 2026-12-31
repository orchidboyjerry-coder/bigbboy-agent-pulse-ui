import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "esbuild";

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: 'export {DockPanel} from "./src/dockPanel";export {Phase2Tracker} from "./src/phase2Ecosystem";' },
  bundle: true, write: false, platform: "node", format: "esm",
  alias: { obsidian: path.resolve("tests/fixtures/obsidian-stub.js") },
});
const { DockPanel, Phase2Tracker } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

test("R15 active tabs reuse controls and listeners through heartbeats, reorder and retirement",()=>{
  const children=[],calls=[];
  let created=0,writes=0,focus;
  const label=()=>({
    textContent:"", style:{setProperty(){},getPropertyValue(){return "#aaa"}},
    setText(value){this.textContent=value;writes++},
    toggleClass(key,v){this[key]=v},
  });
  const tabs={
    get firstElementChild(){return children[0]||null},
    createEl(){
      const el=Object.assign(label(),{
        remove(){children.splice(children.indexOf(el),1)},
        addEventListener(key,fn){created++;el[key]=fn},
      });
      Object.defineProperty(el,"nextElementSibling",{get:()=>children[children.indexOf(el)+1]||null});
      children.push(el);return el;
    },
    insertBefore(el,cursor){el.remove();children.splice(cursor?children.indexOf(cursor):children.length,0,el)},
  };
  const dock=Object.assign(Object.create(DockPanel.prototype),{
    tabs:new Map(),bottomTabsEl:tabs,bottomEl:label(),
    cb:{getFocusedBotId:()=>focus,onToggleSoloBot:id=>calls.push(id)},
  });
  for(const part of ["BadgeEl","InputWrapEl","OutputWrapEl","InputLblEl","InputEl","ProcessLblEl","ProcessEl","OutputLblEl","OutputEl"]) dock["stage"+part]=label();
  const strings={concurrentLabel:(_,name)=>name,reading:"Read"};
  const sessions=new Map(["a","b","c"].map((id,i)=>[id,{bot:{id,name:id,color:"#aaa"},state:"reading",updatedAt:i}]));
  const refresh=()=>dock.updateBottomStrip(sessions,strings);
  refresh();
  const old=children.slice(),previous=writes;
  for(let i=0;i<1000;i++)refresh();
  assert.equal(created,3);
  assert.equal(writes,previous);
  assert.ok(old.every((el,i)=>children[i]===el));
  sessions.get("b").updatedAt=99;
  sessions.get("b").bot.name="renamed";
  refresh();
  assert.deepEqual(children.map(e=>e.textContent),["renamed","c","a"]);
  assert.equal(children[0],old[1]);
  children[0].click({stopPropagation(){}});
  assert.deepEqual(calls,["b"]);
  focus="a";
  refresh();
  assert.equal(children[0],old[2]);
  assert.ok(children[0]["is-active"]);
  sessions.delete("c");refresh();
  assert.equal(children.length,2);
  assert.equal(dock.tabs.has("c"),false);
  sessions.clear();refresh();
  assert.equal(children.length,0);
  assert.equal(dock.tabs.size,0);
});

test("R15 simultaneous card motion reads all final positions and flushes only once",t=>{
  const prev=globalThis.window;
  globalThis.window={setTimeout:()=>42};
  t.after(()=>{if(prev===undefined)delete globalThis.window;else globalThis.window=prev});
  let ordered=false,flushes=0,reads=0;
  const moves=[];
  const panel=Object.assign(Object.create(DockPanel.prototype),{
    flipTimers:new Map(),
    cardsContainerEl:{appendChild(){ordered=true},get offsetHeight(){flushes++;return 50}},
    cardEls:new Map(["A","B","C"].map((id,i)=>[id,{
      getBoundingClientRect(){if(ordered)reads++;return {top:ordered?((i+1)%3)*50:i*50}},
      hasClass(){return false},addClass(){},removeClass(){},
      style:{set transform(v){assert.equal(reads,3);moves.push(v)},removeProperty(){}},
    }])),
  });
  panel.applyFlipOrder(["C","A","B"]);
  assert.equal(flushes,1);
  assert.equal(moves.length,3);
  assert.equal(panel.flipTimers.size,3);
});

test("R15 expiring out-of-order arcs and beams preserve snapshots and live arc identities",()=>{
  const tracker=new Phase2Tracker(50,50);
  for(const ts of [75,35,50,25,60]){
    tracker.recordBeam("a","N","research","",ts);
    tracker.recordArc({from:"a",to:"b",kind:"dispatch",ts},"");
  }
  const all=tracker.activeArcs(75);
  assert.equal(all.length,5);
  const current=tracker.activeArcs(100);
  assert.deepEqual(current.map(a=>a.ts),[75,50,60]);
  assert.equal(current[1],all[2]);
  current.pop();
  assert.equal(tracker.activeArcs(100).length,3);
  assert.deepEqual(tracker.recentBeams(100).map(b=>b.ts),[75,50,60]);
  assert.ok(!tracker.hasLive(126));
  assert.equal(all.length,5);
});
