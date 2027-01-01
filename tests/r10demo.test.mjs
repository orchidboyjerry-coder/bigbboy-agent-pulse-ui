import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin:{contents:'export * from "./src/pulseKernel";export {GraphLinks} from "./src/graphLinks";export {getStrings} from "./src/i18n";export {coreText} from "./src/coreI18n"',resolveDir:process.cwd()},
  bundle:true, write:false, format:"esm", platform:"node"
});
const { kernel, floats, GraphLinks, getStrings, coreText } = await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

test("R10 demo samples dispersed, unique targets and avoids occupied nodes",()=>{
  let seed=23;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  let first=new Set();
  for(let i=0;i<120;i++){
    const rows=floats(4*16), n=(i%3)+3;
    for(let j=0;j<16;j++) rows.set([Math.floor(j/2)*110,j%2,j>13?3:0,random()],j*4);
    const seen=kernel().demo_targets(16,n,95);
    assert.equal(seen,n);
    const ids=[...rows.slice(0,n)];
    assert.equal(new Set(ids.map(id=>id>>1)).size,n);
    assert.ok(ids.every(id=>id>=0 && id<14));
    first.add(ids[0]);
  }
  assert.ok(first.size>8);
});
test("R10 demo uses only the visible population when the graph has fewer than three files",()=>{
  for(let n=0;n<3;n++){
    const rows=floats(12);rows.fill(0);
    assert.equal(kernel().demo_targets(n,5,100),n);
    assert.deepEqual([...rows.slice(0,n)].sort(),Array.from({length:n},(_,k)=>k));
  }
});
test("R10 demo restores native incident lines and arrows, without adding canvas edges",()=>{
  const g=new GraphLinks();
  const ctx=new Proxy({},{get(){throw Error("demo must never draw an inter-note link")}});
  const links=["AB","BC","CD"].map(([a,b])=>({source:a,target:{id:b},line:{renderable:true,alpha:0.54},arrow:{visible:true}}));
  links[0].arrow.visible=false;
  const saved=structuredClone(links);
  const r={links,engine:{options:{showLinks:true}}};
  const coords=new Map([..."ABCD"].map((a,x)=>[a,{x,y:0}]));
  const show=(ids,t)=>g.render(ctx,r,true,new Set(ids),coords,{A:{D:1}},t,true,true);
  show([],0);
  g.trigger(10,false);
  assert.equal(show(["B"],20),false);
  assert.deepEqual(links.slice(0,2),saved.slice(0,2));
  assert.equal(links[2].line.renderable,false);
  show(["D"],30);
  assert.equal(links[0].line.renderable,false);
  assert.deepEqual(links[2],saved[2]);
  delete r.links;
  g.trigger(35,false);
  assert.equal(show(["A"],50),false);
  assert.deepEqual(links,saved);
  g.reset();
});
test("R10 demo is explicit, distinct from a real testing task",()=>{
  assert.equal(coreText("zh","demo"),"演示模式");
  assert.equal(getStrings("zh").stateTesting,"测试中");
  assert.equal(coreText("en","demo"),"Demo mode");
});
