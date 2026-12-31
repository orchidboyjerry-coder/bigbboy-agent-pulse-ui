import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles} = await build({
  stdin:{contents:'export { CodexJellyfishRenderer } from "./src/codexJellyfish";export {vesselPalette} from "./src/livingVessel";',resolveDir:process.cwd()},
  bundle:true,write:false,format:"esm", platform:"node", loader:{".png":"dataurl"}
});
const {CodexJellyfishRenderer,vesselPalette} = await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

function scene(ms=16) {
  const eye=new CodexJellyfishRenderer();
  const ids=["east/log.md","west/log.md","deck/index.md"];
  const coords=new Map(ids.map((id,i)=>[id,{x:550+145*Math.sin(i*2.1),y:365+76*Math.cos(i*2.1)}]));
  const start=Date.now();
  let time=0,prev="";
  eye.setIdlePatrolHold(true);
  const signal=(state,targets=[],extra={})=>eye.ingestSignal({state,targets,ttlMs:60000,...extra},start+time);
  const run=(duration,fn=()=>{})=>{
    const seen=[];
    for(let finish=time+duration;time<finish;) {
      time+=ms;
      assert.ok(eye.step({perfNow:1000+time,nowMs:start+time,width:1100,height:730,isDarkTheme:true,
        coords,graphScale:1,patrolNodeIds:ids}));
      if(eye.focusNodeId!==prev&&eye.focusNodeId)seen.push([eye.focusNodeId,time]);
      prev=eye.focusNodeId;
      fn(time);
    }
    return seen;
  };
  return {eye,ids,run,signal};
}

for (const ms of [16,33]) test("R12 ambient rounds repeat, but unchanged real turns do not / "+ms,()=>{
  const {eye,ids,run,signal}=scene(ms);
  const seen=run(7000);
  assert.deepEqual(seen.map(x=>x[0]),[...ids,...ids]);
  const holds=[1,2,4,5].map(i=>seen[i][1]-seen[i-1][1]);
  for(const d of holds)assert.ok(d>=870-ms&&d<=1190+ms);
  assert.ok(Math.max(...holds)-Math.min(...holds)>100);
  assert.ok(seen[3][1]-seen[2][1]>=1750-ms);
  assert.equal(eye.history.length,0);
  assert.deepEqual(eye.getActiveNodeIds(),[]);
  signal("reading",ids.map(query=>({mode:"read",query})),{taskId:"t"});
  assert.deepEqual(run(6700).map(x=>x[0]),ids);
  signal("command",[]);
  assert.deepEqual(run(4000),[]);
  assert.equal(eye.getEyeMood(),"command");
  signal("complete",[],{terminal:true});
  run(ms);
  assert.equal(eye.getEyeMood(),"complete");
  assert.deepEqual(run(4700).map(x=>x[0]),ids);
});

test("R12 only confirmed I/O lights the matching vessel and stale writes cannot win",()=>{
  const {eye,ids,run,signal}=scene();
  const query=ids[0];
  for(const [state,mode,dashed] of [["command","write"],["command","read"],["writing","amber"],["reading","amber"],["writing","write",true],["reading","read",true],["writing","read"]]){
    signal(state,[{query,mode,dashed}]);run(90);
    assert.deepEqual(eye.getActiveNodeIds(),[]);
    assert.deepEqual(eye.getActiveWriteNodeIds(),[]);
    assert.equal(eye.focusNodeId,"");
    assert.equal(eye.pendingDraw.hasSend,false);
    assert.equal(eye.pendingDraw.hasReceive,false);
  }
  signal("writing",[{query,mode:"write"}]);run(32);
  assert.deepEqual(eye.getActiveWriteNodeIds(),[query]);
  signal("reading",[{query,mode:"read"}]);run(32);
  assert.deepEqual(eye.getActiveNodeIds(),[query]);
  assert.equal(eye.pendingDraw.hasReceive,true);
  assert.deepEqual(eye.getActiveWriteNodeIds(),[]);
  signal("writing",[{query,mode:"write"}],{threadId:"old"});
  signal("writing",[],{threadId:"new"});
  run(32);
  assert.deepEqual(eye.getActiveWriteNodeIds(),[]);
  for(const dark of [true,false]){
    assert.notDeepEqual(vesselPalette("read",dark),vesselPalette("write",dark));
    assert.deepEqual(vesselPalette("read",dark),vesselPalette("patrol",dark));
  }
});

test("R12 pending approval, fault, cancellation, attention and real zero telemetry",()=>{
  const {eye,run,signal}=scene();
  signal("thinking",[],{contextLoad:0});
  assert.equal(eye.getInspectSnapshot().contextLoadPct,0);
  run(16);
  assert.equal(eye.getEyeMood(),"think");
  for(const [state,mood] of [["waiting","wait"],["error","error"],["cancelled","cancelled"]]){
    signal(state);run(16);
    assert.equal(eye.getEyeMood(),mood);
    assert.equal(eye.getInspectSnapshot().contextLoadPct,-1);
    assert.equal(eye.focusNodeId,"");
  }
  signal("error",[],{terminal:true});
  run(16);assert.equal(eye.getEyeMood(),"error");
  assert.equal(run(1800).length,1);
  assert.equal(eye.getEyeMood(),"none");
});

test("R12 local summons, project paths and ambiguous filenames cannot impersonate file reads",()=>{
  const {eye,run,ids,signal}=scene();
  eye.summonToNode(ids[0],"log","locate");
  run(100);
  assert.equal(eye.getEyeMood(),"summon");
  assert.equal(eye.history.length,0);
  assert.deepEqual(eye.getActiveNodeIds(),[]);
  for(const query of ["log.md","foreign/index.md","ind","work/index"]){
    signal("reading",[{query,mode:"read"}]);run(100);
    assert.deepEqual(eye.getActiveNodeIds(),[]);
  }
  signal("reading",[{query:ids[1],mode:"read"}]);run(100);
  assert.deepEqual(eye.getActiveNodeIds(),[ids[1]]);
});

test("R12 irregular aperture reflex, bounded speed and graceful transitions",()=>{
  const {eye,run,signal}=scene();
  let peak=0,px,py;
  const closures=[];
  const sample=t=>{
    if(eye.aperture>0.85 && (!closures.length || t-closures.at(-1)>500))closures.push(t);
    peak=Math.max(peak,Math.hypot(eye.body.vx,eye.body.vy));
    const {x,y}={x:eye.gazeNormX,y:eye.gazeNormY};
    if(px!==undefined)assert.ok(Math.hypot(x-px,y-py)<0.38);
    px=x;py=y;
  };
  run(19000,sample);
  for(const state of ["thinking","command","waiting","thinking"]) {
    signal(state);run(500,sample);
  }
  assert.ok(closures.length>=3);
  assert.notEqual(closures[1]-closures[0],closures[2]-closures[1]);
  assert.ok(peak>10&&peak<=203);
});
