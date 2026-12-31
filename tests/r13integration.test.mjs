import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {build} from "esbuild";
const result=await build({
  stdin:{contents:['nativeGraphOverlay','interactiveBridge','scanReads','vaultHealth','graphLinks'].map(s=>'export * from "./src/'+s+'"').join('\n'),resolveDir:process.cwd()},
  bundle:true,platform:'node',write:false,format:"esm",external:["electron"],loader:{".png":"dataurl"},
  alias:{obsidian:path.resolve('tests/fixtures/obsidian-stub.js')}
});
const M=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text+'\n//# sourceURL=integration13.mjs').toString('base64'));
function fixture(){
  const notes=new Map(),settings={language:"en",reportFolder:"Reports",protectedPaths:[]};
  const manager=Object.create(M.NativeGraphOverlayManager.prototype);
  const vault={
    adapter:{exists:async path=>notes.has(path)},
    createFolder:async path=>notes.set(path,""),
    async create(path,body){assert.ok(!notes.has(path));notes.set(path,body);return {path};},
    async modify(){assert.fail("must not replace a report");}
  };
  Object.assign(manager,{app:{vault,metadataCache:{resolvedLinks:{}}},cb:{getSettings:()=>settings},
    telemetry:{generateDailyWarReport:()=>"fresh"},overlays:new Map()});
  globalThis.__notices=[];
  return {manager,notes,vault,settings};
}
test("R13 same-day report saves are create-only, retain handwriting, no additional index",async()=>{
  const {manager,notes}=fixture();
  await manager.saveDailyWarReport();
  const first=[...notes.keys()].find(x=>x.endsWith(".md"));
  assert.match(first,/Reports\/BigBBoy-War-Report-\d{4}-\d{2}-\d{2}\.md/);
  notes.set(first,"user note");
  await manager.saveDailyWarReport();
  assert.equal(notes.size,3);
  assert.equal(notes.get(first),"user note");
  assert.equal(notes.get(first.slice(0,-3)+"-2.md"),"fresh");
});
test("R13 report creation checks guard paths and rejects traversal before creating folders",async()=>{
  for(const folder of ["../elsewhere","locked"]){
    const {manager,notes,settings}=fixture();
    settings.reportFolder=folder;settings.protectedPaths=["locked"];
    await manager.saveDailyWarReport();
    assert.equal(notes.size,0);assert.match(__notices.at(-1),/fail/i);
  }
});
test("R13 rejected clipboard writes cannot report success",async()=>{
  const {manager}=fixture();
  const orig=Object.getOwnPropertyDescriptor(globalThis,"navigator");
  try{
    Object.defineProperty(globalThis,"navigator",{configurable:true,value:{clipboard:{writeText:async()=>{throw Error("denied");}}}});
    await manager.copyDailyWarReport();
    assert.deepEqual(__notices,["Copy failed"]);
  } finally {
    if(orig)Object.defineProperty(globalThis,"navigator",orig);
    else delete globalThis.navigator;
  }
});
test("R13 shared link degrees ignore self/zero, count inbound and attachments, cache until graph or vault changes",()=>{
  const {manager,vault}=fixture();
  let lists=0;
  const files=[..."ABCDE"].map(path=>({path}));
  vault.getMarkdownFiles=()=>{lists++;return files;};
  const links=manager.app.metadataCache.resolvedLinks={A:{A:2,B:0},C:{D:1},E:{"x.png":1}};
  for(let i=0;i<400;i++)assert.deepEqual([...manager.getOrphanNodeIds()],["A","B"]);
  assert.equal(lists,1);links.A.C=1;manager.linksResolved();
  assert.deepEqual([...manager.getOrphanNodeIds()],["B"]);
  files.push({path:"F"});M.invalidateObservation(manager.app);
  assert.deepEqual([...manager.getOrphanNodeIds()],["B","F"]);
  manager.app.metadataCache.resolvedLinks={};
  assert.equal(manager.getOrphanNodeIds().size,6);assert.equal(lists,4);
});
test("R13 native adjacency includes the seventh incoming edge but ignores hidden sprites, line size zero and self",()=>{
  const graph=new M.GraphLinks();
  const r={links:[..."ABCDEFGH"].map(source=>({source,target:"T",line:{renderable:true}}))};
  r.links[2].line.renderable=false;
  r.links.push({source:"T",target:"T"});
  assert.deepEqual([...graph.adjacency(r).get("T")],[..."ABDEFGH"]);
  r.lineSizeMultiplier=0;assert.equal(graph.adjacency(r).size,0);
});
test("R13 concurrent input reads are not reported as write conflicts, actual output collisions retained",()=>{
  const bot=(id,output)=>({bot:{id,name:id},direction:"write",state:"writing",writeTargets:[output],
    outputPath:output,readTargets:["in"],targetQueries:["in",output]});
  const run=(second,dashed)=>M.computePlanVsActual(new Map([["x",bot("x","A")],["y",bot("y",second)]]),
    {targets:[{nodeId:"A",mode:"write",dashed}]},x=>x,"en");
  assert.deepEqual(run("B",true).collisions,[]);
  assert.deepEqual(run("B",false).collisions.map(x=>x.nodeId),["A"]);
  assert.ok(run("A",true).collisions.some(x=>x.nodeId==="A" && x.botId==="x+y"));
});
