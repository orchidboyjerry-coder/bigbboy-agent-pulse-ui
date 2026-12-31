import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles}=await build({
  entryPoints:["src/codexJellyfish.ts"],bundle:true,write:false,format:"esm",
  platform:"node",loader:{".png":"dataurl"}
});
const {CodexJellyfishRenderer}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

function scene(ms=16) {
  const eye=new CodexJellyfishRenderer(),coords=new Map();
  const ids=Array.from({length:5},(_,i)=>"notes/"+i+".md");
  ids.forEach((id,i)=>coords.set(id,{x:600+75*Math.cos(i*1.2),y:400+75*Math.sin(i*1.2)}));
  const start=Date.now();
  let t=0, previous="";
  const send=(paths,extra={})=>eye.ingestSignal({
    state:"reading",targets:paths.map(query=>({query,mode:"read"})),ttlMs:60000,...extra
  },start+t);
  const step=(duration,update)=>{
    const seen=[];
    const end=t+duration;
    while(t<end) {
      t+=ms;
      if(update)update(t);
      eye.step({perfNow:1000+t,nowMs:start+t,coords,width:1200,height:800,isDarkTheme:true,graphScale:1});
      if(eye.focusNodeId&&previous!==eye.focusNodeId)seen.push(eye.focusNodeId);
      previous=eye.focusNodeId;
    }
    return seen;
  };
  return {eye,ids,coords,send,step};
}

for (const ms of [16,33]) for (const n of [1,3,5]) test("R11 one sweep then rest with "+n+" connections at "+ms+"ms",()=>{
  const {eye,send,ids,step}=scene(ms);
  const selected=ids.slice(0,n);
  send(selected,{isTest:true,demoRound:true});
  assert.deepEqual(step(6150),selected);
  const pos=eye.getBrainScreenPoint();
  assert.deepEqual(step(2100),[]);
  assert.equal(eye.focusNodeId,"");
  assert.equal(eye.gazeGoalKey,"rest");
  assert.ok(!eye.saccadeActive);
  assert.ok(Math.hypot(eye.gazeNormX,eye.gazeNormY)<0.01);
  assert.deepEqual(eye.getActiveNodeIds(),selected);
  assert.notDeepEqual(eye.getBrainScreenPoint(),pos);
  send(selected,{isTest:true,demoRound:true});
  assert.deepEqual(step(6150),selected);
});

test("R11 reordering during inspection and moving targets do not restart a completed pass",()=>{
  const {send,step,ids,coords}=scene();
  const selected=ids.slice(0,3);
  send(selected,{isTest:true});
  const inspected=step(100);
  send([...selected].reverse(),{isTest:true});
  inspected.push(...step(6150,t=>{coords.get(ids[1]).x=600+20*Math.sin(t/1000)}));
  assert.deepEqual(inspected,[ids[0],ids[2],ids[1]]);
  send(selected,{isTest:true});
  assert.deepEqual(step(2000),[]);
  send(ids,{isTest:true});
  assert.deepEqual(step(6150),ids.slice(3));
  send(ids.slice(1),{isTest:true});
  assert.deepEqual(step(500),[]);
  send(ids,{isTest:true});
  assert.deepEqual(step(1800),[ids[0]]);
});

test("R11 true task updates maintain focus history, fresh tasks can reuse the same notes",()=>{
  const {eye,send,step,ids}=scene();
  send(ids,{taskId:"first"});
  assert.deepEqual(step(6150),ids);
  send([...ids].reverse(),{taskId:"first",state:"writing"});
  assert.deepEqual(step(1800),[]);
  send(ids,{taskId:"second"});
  assert.deepEqual(step(6150),ids);
  eye.clearAll();
  send(ids,{taskId:"second"});
  assert.deepEqual(step(6150),ids);
});
