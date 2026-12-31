import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import {fileURLToPath} from "node:url";

const built=await esbuild.build({
  entryPoints:[fileURLToPath(new URL("../src/codexJellyfish.ts",import.meta.url))],
  bundle:true,write:false,format:"esm",platform:"node",loader:{".png":"dataurl"}
});
const {CodexJellyfishRenderer}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));

function scene(count,patrol=false) {
  const eye=new CodexJellyfishRenderer(),coords=new Map();
  for(let i=0;i<count;i++){
    const a=i*2*Math.PI/count;
    coords.set("n"+i+".md",{x:600+(count===1?0:72*Math.cos(a)),y:430+(count===1?0:72*Math.sin(a))});
  }
  const ids=[...coords.keys()];
  if(patrol){
    eye.setIdlePatrolHold(true);
    eye.pinIdlePatrolSpot(ids[0],"inspect");
    eye.setIdlePatrolStation({x:440,y:285},{x:600,y:430});
  }else eye.ingestSignal({state:"reading",targets:ids.map(query=>({query,mode:"read"})),ttlMs:60000});
  let t=0;const start=Date.now();
  function step(ms=16,live=ids) {
    t+=ms;
    assert.ok(eye.step({perfNow:1000+t,nowMs:start+t,coords,patrolNodeIds:patrol?live:undefined,
      width:1200,height:860,isDarkTheme:true,graphScale:1}));
    return eye.getBrainScreenPoint();
  }
  return {eye,coords,ids,step};
}

for(const patrol of [true,false])for(const ms of [16,33])test("R09 gaze visits actual endpoints once then rests / "+(patrol?"patrol":"task")+" "+ms,()=>{
  const {eye,coords,ids,step}=scene(5,patrol),seen=[],fixated=new Set();
  for(let t=0;t<6150;t+=ms){
    step(ms);
    const id=eye.focusNodeId;
    if(!id&&seen.length)break;
    if(!id)continue;
    if(seen.at(-1)!==id)seen.push(id);
    const {drawX,drawY}=eye.pendingDraw,pt=coords.get(id),p=eye.getPupilScreenPoint();
    const dx=pt.x-drawX,dy=pt.y-drawY,px=p.x-drawX,py=p.y-drawY;
    const similarity=(dx*px+dy*py)/(Math.hypot(dx,dy)*Math.hypot(px,py));
    if(!eye.saccadeActive&&similarity>0.98)fixated.add(id);
  }
  assert.deepEqual(seen,ids);assert.equal(fixated.size,5);
  if(patrol){
    step(ms,[ids[3]]);assert.equal(eye.focusNodeId,"");
    step(ms,[]);assert.equal(eye.focusNodeId,"");
    step(ms,[ids[3]]);assert.equal(eye.focusNodeId,ids[3]);
    assert.equal(eye.targets.size,0);assert.equal(eye.history.length,0);
  }
});

for(const n of [1,5])test("R09/R13 measured body follows a limited arc and retains inertia / "+n,t=>{
  const {eye,step}=scene(n);
  let before=step(),turn=0,min=Infinity,peak=0,lo=0,hi=0,reverse=0;
  for(let i=0;i<850;i++){
    const pt=step(),dx=pt.x-600,dy=pt.y-430;
    const u=before.x-600,v=before.y-430;
    const delta=Math.atan2(u*dy-v*dx,u*dx+v*dy);
    turn+=delta;
    if(delta<0)reverse++;
    lo=Math.min(lo,turn);hi=Math.max(hi,turn);
    peak=Math.max(peak,Math.hypot(pt.x-before.x,pt.y-before.y));
    min=Math.min(min,Math.hypot(dx,dy));before=pt;
  }
  t.diagnostic(JSON.stringify({n,turn,min,peak,lo,hi,reverse}));
  assert.ok(hi-lo>0.25 && hi-lo<Math.PI/2 && reverse>100 && reverse<750);
  assert.ok(min>eye.getEyeballScreenRadius()+(n===1?0:72)&&peak<10);
  eye.setEyeContext(null,{x:260,y:210});
  const next=step();
  assert.equal(eye.getEyeMood(),"summon");
  assert.ok(Math.hypot(next.x-before.x,next.y-before.y)<20);
});

test("R09 no phantom connection for dashed thinking or error and no eye hidden by an edge",()=>{
  const {eye,coords,ids,step}=scene(1);
  coords.set(ids[0],{x:15,y:10});
  for(let i=0;i<120;i++){
    const pt=step();
    assert.ok(pt.x>=eye.getEyeballScreenRadius()&&pt.y>=eye.getEyeballScreenRadius());
  }
  for(const state of ["thinking","waiting","error"]){
    eye.ingestSignal({state,targets:[{query:ids[0],mode:"read",dashed:true}]});
    step();assert.ok(Number.isNaN(eye.harvestAngle));
  }
});
