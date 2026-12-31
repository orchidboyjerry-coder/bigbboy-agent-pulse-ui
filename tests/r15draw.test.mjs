import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles} = await build({
  stdin:{contents:'export {CodexJellyfishRenderer} from "./src/codexJellyfish"; export {BeamRenderer} from "./src/beamRenderer"; export {NativeNodeAmbientFloat} from "./src/graphLayout";',resolveDir:process.cwd()},
  bundle:true,write:false,format:"esm",platform:"node",loader:{".png":"dataurl"}
});
const {CodexJellyfishRenderer,BeamRenderer,NativeNodeAmbientFloat} = await import("data:text/javascript;base64,"+
  Buffer.from(outputFiles[0].text+"\n//# sourceURL=long-run.mjs").toString("base64"));
const context = (extra={}) => {
  const fn=()=>{}, gradient=()=>({addColorStop:fn});
  return new Proxy({createRadialGradient:gradient,createLinearGradient:gradient,measureText:()=>({width:20}), ...extra},
    {get:(obj,key)=>obj[key]??fn});
};

test("R15 rotating demo groups release prior tips, revisit flashes again and stop fully clears them", t=>{
  const eye=new CodexJellyfishRenderer(), coords=new Map(), ctx=context();
  const frame=ms=>{
    eye.step({perfNow:ms,nowMs:ms,width:1200,height:800,graphScale:.5,isDarkTheme:true,coords});
    eye.draw(ctx);
  };
  const group=(i,ms)=>{
    coords.clear();
    for(let j=0;j<5;j++)coords.set(i+"-"+j+".md",{x:150+160*j,y:250+(j%2)*300});
    eye.ingestSignal({state:"reading",isTest:true,demoRound:true,
      targets:[...coords.keys()].map(query=>({query,mode:"read"}))},ms);
    frame(ms);frame(ms+550);
  };
  for(let i=0;i<400;i++)group(i,1000+i*8000);
  const style=(eye.vesselStyleMem??eye.vesselDrawn).size, touches=(eye.vesselTouch??eye.vesselDrawn).size;
  t.diagnostic(JSON.stringify({groups:400,unique:2000,style,touches,active:eye.vesselDrawn.size}));
  assert.equal(eye.history.length,40);
  assert.equal(style,5);
  assert.equal(touches,5);
  assert.equal(eye.vesselDrawn.size,5);
  assert.equal(eye.getLinkedTips().length,5);
  group(0,3201000);
  assert.equal(eye.vesselDrawn.get("0-0.md").touchedAt,3201550);
  eye.clearTestSignals();
  assert.equal(eye.vesselDrawn.size,0);
  assert.equal(eye.lastTentacleCurves.size,0);
  assert.equal(eye.retracting.length,0);
  assert.equal(eye.pendingDraw,null);
});

test("R15 a continuing failure only pins its own targets beyond the TTL",t=>{
  const eye=new CodexJellyfishRenderer();
  for(let i=0;i<1000;i++){
    eye.ingestSignal({state:"error",ttlMs:3500,targets:[{query:i+".md",mode:"error"}]},i*4000);
    eye.expireTargets(i*4000+3999);
  }
  t.diagnostic(JSON.stringify({errors:1000,retained:eye.targets.size}));
  assert.equal(eye.targets.size,1);
  assert.deepEqual(eye.getInspectSnapshot().targets.map(v=>v.query),["999.md"]);
  eye.ingestSignal({state:"waiting",targets:[]},4000000);
  assert.equal(eye.targets.size,0);
});

test("R15 unassigned native slots cannot force a topology rebuild on every frame",t=>{
  const layout=new NativeNodeAmbientFloat(),galaxy=layout.galaxy;
  layout.setGalaxy(true);
  const nodes=[{id:"a",x:0,y:0},{x:10,y:40},{id:"b",x:30,y:10}];
  const leaf={view:{renderer:{nodes,links:[{source:"a",target:"b"}],scale:1,nodeScale:1}}};
  let builds=0,reallocations=0;
  const build=galaxy.build.bind(galaxy);
  galaxy.build=r=>{builds++;build(r)};
  for(let i=1;i<=240;i++){
    const old=layout.frame;
    assert.ok(layout.step(leaf,16*i,false));
    if(old!==layout.frame)reallocations++;
  }
  t.diagnostic(JSON.stringify({frames:240,builds,reallocations}));
  assert.equal(builds,1);
  assert.equal(reallocations,1);
  nodes[1].id="c";
  layout.step(leaf,4000,false);
  assert.equal(builds,2);
  assert.ok(galaxy.owner.has("c"));
  layout.reset(leaf);
});

test("R15 afterglow culls only invisible rings, preserves fade, expiry, draw order and edge crossings",t=>{
  const painter=new BeamRenderer(), coords=new Map(),arcs=[];
  const input={width:1200,height:800,isDarkTheme:true,coords,sessions:new Map(),settings:{},
    spotlightBotId:null,heatMap:new Map(),orphanIds:new Set(),missingLinks:[]};
  for(let i=0;i<1200;i++){
    coords.set(i,{x:i===0?-9:i===1?50:1400+i,y:50});
    painter.afterglows.set(i,{rgb:"70, 140, 230",startedAt:0,expiresAt:240000});
  }
  let saves=0,restores=0;
  const ctx=context({save(){saves++},restore(){restores++},arc(x,y,r){arcs.push([x,y,r,this.strokeStyle])}});
  const frame=ms=>painter.render(ctx,{...input,perfNow:ms,nowMs:ms});
  frame(120000);
  t.diagnostic(JSON.stringify({total:1200,visible:2,draws:arcs.length,saves,restores}));
  assert.equal(arcs.length,2);
  assert.equal(saves,1);assert.equal(restores,1);
  assert.deepEqual(arcs.map(r=>r[0]),[-9,50]);
  assert.equal(arcs[0][3],"rgba(70, 140, 230, 0.310)");
  coords.get(1199).x=700;
  frame(180000);
  assert.deepEqual(arcs.at(-1),[700,50,9,"rgba(70, 140, 230, 0.155)"]);
  frame(240000);
  assert.equal(painter.afterglows.size,0);
});

test("R15 unresolved aliases share a single frame walk, exact paths need none and ambiguity stays unresolved",t=>{
  const eye=new CodexJellyfishRenderer(),coords=new Map();
  let scans=0;
  coords.keys=()=>{scans++;return Map.prototype.keys.call(coords)};
  for (const path of ["one/Name.md","A/Copy.md","B/Copy.md","ROOT.md","dir/root.md","mix","mix.md"])
    coords.set(path,{x:500,y:350});
  for(let i=0;i<1100;i++)coords.set("book/"+i+".md",{x:300,y:400});
  function read(queries,now){
    scans=0;
    eye.ingestSignal({state:"reading",targets:queries.map(query=>({query,mode:"read"}))},now);
    eye.step({perfNow:now,nowMs:now,width:1200,height:800,graphScale:.5,isDarkTheme:true,coords});
    return eye.getActiveNodeIds();
  }
  assert.deepEqual(read(["one\\Name.md","A/Copy","mix"],100),["one/Name.md","A/Copy.md","mix"]);
  assert.equal(scans,0);
  const aliases=["NAME","root","copy.md","missing/Name.md","MIX","b/copy.md",
    ...Array.from({length:74},(_,i)=>"outside/"+i+".md")];
  const resolved=read(aliases,200);
  t.diagnostic(JSON.stringify({queries:aliases.length,nodes:coords.size,fallbackScans:scans,resolved}));
  assert.deepEqual(resolved,["one/Name.md","ROOT.md","B/Copy.md"]);
  assert.equal(scans,1);
  coords.delete("A/Copy.md");
  coords.set("two/Name.md",{x:380,y:200});
  assert.deepEqual(read(["name","copy"],300),["B/Copy.md"]);
  assert.equal(scans,1);
});
