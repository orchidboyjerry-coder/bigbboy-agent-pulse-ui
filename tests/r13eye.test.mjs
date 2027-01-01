import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles} = await build({
  stdin:{contents:'export { CodexJellyfishRenderer } from "./src/codexJellyfish";export {kernel,floats} from "./src/pulseKernel";',resolveDir:process.cwd()},
  bundle:true,write:false,format:"esm",platform:"node",loader:{".png":"dataurl"}
});
const {CodexJellyfishRenderer,kernel,floats}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

function scene(mode,n,ms,zones=[]) {
  const eye = new CodexJellyfishRenderer(), coords = new Map();
  const x=600, y=400, start=Date.now();
  for(let i=0;i<n;i++){
    const a=i*2*Math.PI/n, r=n===1?0:68;
    coords.set("file"+i+".md",{x:x+r*Math.cos(a),y:y+r*Math.sin(a)});
  }
  const ids=[...coords.keys()];
  if(mode==="idle") eye.setIdlePatrolHold(true);
  else eye.ingestSignal({isTest:mode==="demo",taskId:"round",state:"reading",ttlMs:90000,
    targets:ids.map(query=>({mode:"read",query}))},start);
  eye.setKeepOutZones({zones,owner:new Map()});
  function step(t){
    assert.ok(eye.step({width:1200,height:800,isDarkTheme:true,graphScale:0.8,
      nowMs:start+t,perfNow:1000+t,coords,patrolNodeIds:mode==="idle"?ids:undefined}));
    return eye.getBrainScreenPoint();
  }
  return {eye,ids,coords,step};
}

for(const mode of ["live","demo","idle"]) for(const ms of [16,33])
test("R13 no full revolution, drifts, pauses and turns back over 40s / "+mode+" "+ms,()=>{
  const zone={x:600,y:400,r:145,key:"cluster"};
  const {eye,ids,step}=scene(mode,5,ms,[zone]);
  const visited=[];
  let prev=step(0),sweep=0,low=0,high=0,peak=0,held=0,reverse=0,current="";
  for(let t=ms;t<40000;t+=ms) {
    const p=step(t);
    if(eye.focusNodeId!==current&&eye.focusNodeId)visited.push(eye.focusNodeId);
    current=eye.focusNodeId;
    const dx=p.x-zone.x,dy=p.y-zone.y,u=prev.x-zone.x,v=prev.y-zone.y;
    const angle=Math.atan2(u*dy-v*dx,u*dx+v*dy);
    sweep+=angle;
    low=Math.min(low,sweep);high=Math.max(high,sweep);
    assert.ok(Math.hypot(dx,dy)>zone.r+eye.getEyeballScreenRadius());
    const speed=Math.hypot(eye.body.vx,eye.body.vy);
    peak=Math.max(peak,speed);
    if(t>1500&&speed<4)held+=ms;
    if(angle<0)reverse+=ms;
    prev=p;
  }
  assert.ok(high-low>0.25&&high-low<Math.PI/2,"limited arc span "+(high-low));
  assert.ok(held>600&&reverse>4000&&peak>15&&peak<140,"visible pauses and return "+[held,reverse,peak]);
  if(mode==="idle") {
    assert.ok(visited.length>20);
    assert.deepEqual(eye.getActiveNodeIds(),[]);
    assert.equal(eye.history.length,0);
  } else {
    assert.deepEqual(visited,ids);
    assert.deepEqual(eye.getActiveNodeIds(),ids);
  }
});

test("R13 each shift anticipates, glides, settles and holds the real moving endpoint",()=>{
  const ms=16, {eye,ids,step,coords}=scene("demo",5,ms);
  const changes=[], settled=new Map();
  let current="",t0=0,px=eye.gazeNormX,py=eye.gazeNormY;
  for(let t=0;t<6500;t+=ms) {
    coords.get(ids[2]).x=545+16*Math.sin(t/400);
    step(t);
    const id=eye.focusNodeId, x=eye.gazeNormX,y=eye.gazeNormY;
    if(id!==current){
      changes.push(t); current=id;t0=t;
      assert.ok(Math.hypot(x-px,y-py)<0.005);
    }
    assert.ok(Math.hypot(x-px,y-py)<0.21);
    px=x;py=y;
    if(!id)continue;
    if(eye.saccadeActive)assert.ok(t-t0<500);
    else {
      const {drawX,drawY}=eye.pendingDraw,pt=coords.get(id),p=eye.getPupilScreenPoint();
      const dx=pt.x-drawX,dy=pt.y-drawY,u=p.x-drawX,v=p.y-drawY;
      if((dx*u+dy*v)>0.985*Math.hypot(dx,dy)*Math.hypot(u,v))settled.set(id,(settled.get(id)??0)+ms);
    }
  }
  const durations=changes.slice(1).map((t,i)=>t-changes[i]);
  assert.equal(durations.length,5);
  assert.ok(Math.min(...durations)>=850&&Math.max(...durations)<=1210);
  assert.ok(Math.max(...durations)-Math.min(...durations)>150);
  for(const id of ids)assert.ok(settled.get(id)>=380,id+" fixated for "+settled.get(id));
  assert.equal(eye.gazeGoalKey,"rest");
});

test("R13 a goal hidden in a keep-out circle doesn't create a permanent tangent",()=>{
  const data=floats(4);
  data.set([200,250,110]);
  kernel().eye_route(1,40,250,200,250,0,0,28,0,1,1200,800);
  assert.equal(data[2],-1);
  assert.equal(data[3],0);
  assert.ok(data[0]>40&&data[0]<60);
  assert.equal(data[1],250);
});

test("R13 iris projection foreshortens without rolling, and pupil stays on the vessel origin",()=>{
  const {eye,step}=scene("live",1,16);
  let matrix=[1,0,0,1,0,0],bezel,pupil;
  const stack=[], noop=()=>{};
  const ctx=new Proxy({
    save(){stack.push(matrix);},
    restore(){matrix=stack.pop();},
    translate(x,y){const [a,b,c,d,tx,ty]=matrix;matrix=[a,b,c,d,tx+a*x+c*y,ty+b*x+d*y];},
    rotate(rad){const [a,b,c,d,x,y]=matrix,u=Math.cos(rad),v=Math.sin(rad);matrix=[u*a+v*c,u*b+v*d,u*c-v*a,u*d-v*b,x,y];},
    scale(s,t){const [a,b,c,d,x,y]=matrix;matrix=[s*a,s*b,t*c,t*d,x,y];},
    createRadialGradient:()=>({addColorStop:noop}),
    arc(x,y){
      if(this.fillStyle==="color-mix(in srgb, var(--color-base-100), var(--color-blue) 15%)"&&!bezel)bezel=matrix;
      if(this.fillStyle==="var(--color-base-100)"&&!pupil){
        const [a,b,c,d,tx,ty]=matrix;
        pupil=[x*a+y*c+tx,x*b+y*d+ty];
      }
    }
  },{get:(obj,key)=>obj[key]??noop});
  for(let t=0;t<3400;t+=16){
    step(t);
    if(t%80)continue;
    const f=eye.pendingDraw,g=f.finalGaze;
    bezel=pupil=null;
    eye.drawBiomechanicalEyeball(ctx,{...f,gaze:g,compactLod:false,pupilRatio:0.23,pupilTintRgb:[5,8,15],pupilTintStrength:0});
    assert.equal(stack.length,0);
    const [a,b,c,d]=bezel;
    assert.ok(Math.abs(b-c)<1e-9&&a>0&&d>0,"no axial spin");
    assert.ok(Math.abs(a*d-b*c-g.foreshorten)<1e-9);
    const m=Math.cos(f.stretchAngle),n=Math.sin(f.stretchAngle),k=f.s*(0.985+0.03*f.beat);
    const u=(pupil[0]*m+pupil[1]*n)*f.bodyScaleX*k,v=(-pupil[0]*n+pupil[1]*m)*f.bodyScaleY*k;
    const p=eye.getPupilScreenPoint();
    assert.ok(Math.hypot(f.drawX+m*u-n*v-p.x,f.drawY+n*u+m*v-p.y)<1e-6);
  }
});

test("R13 long-running tool and thinking indicators keep different bounded rhythms",()=>{
  const row=floats(2);
  const tool=[],thought=[],ring=[];
  for(let ms=0;ms<60000;ms+=33){
    kernel().eye_radar(ms/1000,1,0);
    ring.push(row[0]);tool.push(row[0]+row[1]);
    kernel().eye_radar(ms/1000,0,1);
    thought.push(row[0]+row[1]);
    assert.equal(row[0],ring.at(-1));
  }
  for(const s of [ring,tool,thought]){
    const span=Math.max(...s)-Math.min(...s);
    assert.ok(span>0.45&&span<Math.PI);
  }
  assert.ok(Math.max(...thought)<0&&Math.max(...tool)>0);
});

for(const mode of ["idle","live"])
test("R13 repeated retractions and work interruptions do not accumulate turns / "+mode,()=>{
  const {eye,ids,coords}=scene(mode,1,16),start=Date.now();
  const idle=mode==="idle";
  if(idle){
    eye.pinIdlePatrolSpot(ids[0],"inspect");
    eye.setIdlePatrolStation({x:540,y:245},{x:600,y:400});
  }
  let prev, active, total=0,lo=0,hi=0;
  for(let t=0;t<64000;t+=16){
    const inspect=t%2992<2288;
    if(!idle&&active!==inspect)eye.ingestSignal({state:inspect?"reading":"thinking",taskId:"round",ttlMs:8000,
      targets:inspect?[{query:ids[0],mode:"read"}]:[]},start+t);
    active=inspect;
    eye.step({width:1200,height:800,isDarkTheme:true,graphScale:0.8,nowMs:start+t,
      perfNow:1000+t,coords,patrolNodeIds:idle&&inspect?ids:[]});
    if(!inspect)assert.equal(eye.focusNodeId,"");
    const p=eye.getBrainScreenPoint();
    if(prev){
      const dx=p.x-600,dy=p.y-400,u=prev.x-600,v=prev.y-400;
      total+=Math.atan2(u*dy-v*dx,u*dx+v*dy);
      lo=Math.min(lo,total);hi=Math.max(hi,total);
    }
    prev=p;
  }
  assert.ok(hi-lo<Math.PI/2&&hi-lo>0.25,"angular span "+(hi-lo));
});

test("R13 alternating between different files doesn't turn repeated approach arcs into loops",()=>{
  for(const gap of [35,110,210]){
    const {eye,ids,coords}=scene("live",2,16),start=Date.now();
    coords.get(ids[0]).x=600-gap;coords.get(ids[1]).x=600+gap;
    let prior,id,angle=0,low=0,high=0;
    for(let t=0;t<34000;t+=16){
      const next=ids[Math.floor(t/2200)%2];
      if(id!==next){
        id=next;
        eye.ingestSignal({state:"reading",taskId:"round",ttlMs:8000,targets:[{query:id,mode:"read"}]},start+t);
      }
      eye.step({width:1200,height:800,isDarkTheme:true,graphScale:0.8,nowMs:start+t,perfNow:1000+t,coords});
      const p=eye.getBrainScreenPoint();
      if(prior){
        const dx=p.x-600,dy=p.y-400,u=prior.x-600,v=prior.y-400;
        angle+=Math.atan2(u*dy-v*dx,u*dx+v*dy);
        low=Math.min(low,angle);high=Math.max(high,angle);
      }
      prior=p;
    }
    assert.ok(high-low<Math.PI, "stable transfers across "+gap+"px, span "+(high-low));
  }
});

test("R13 frozen frame holds the body and glance, keeps interaction and resumes without catching up",()=>{
  const {eye,step,ids}=scene("live",5,16);
  for(let t=0;t<=160;t+=16)step(t);
  const sample=()=>[eye.simTime,eye.saccadeT,eye.attention.elapsed,eye.aperture,
    eye.getBrainScreenPoint(),eye.getPupilScreenPoint(),eye.focusNodeId];
  const frozen=sample();
  for(let i=0;i<100;i++)step(160);
  assert.deepEqual(sample(),frozen);
  const p=eye.getBrainScreenPoint();
  step(30160);
  assert.equal(eye.focusNodeId,ids[0]);
  assert.ok(eye.simTime-frozen[0]<=0.051);
  assert.ok(eye.attention.elapsed-frozen[2]<=0.051);
  assert.ok(Math.hypot(eye.body.x-p.x,eye.body.y-p.y)<12);
  eye.setEyeContext(null,{x:330,y:160});
  step(30160);
  assert.equal(eye.getEyeMood(),"summon");
});

for(const ms of [66,100,125])test("R13 low-rate view sees every endpoint before the next batch / "+ms,()=>{
  const {eye,ids,step,coords}=scene("demo",5,ms);
  const seen=new Set();
  for(let t=0;t<6300;t+=ms){
    step(t);
    const id=eye.focusNodeId;
    if(!id||eye.saccadeActive)continue;
    const {drawX,drawY}=eye.pendingDraw,pt=coords.get(id),p=eye.getPupilScreenPoint();
    const dx=pt.x-drawX,dy=pt.y-drawY,u=p.x-drawX,v=p.y-drawY;
    if((dx*u+dy*v)>0.98*Math.hypot(dx,dy)*Math.hypot(u,v))seen.add(id);
  }
  assert.deepEqual([...seen],ids);
  assert.equal(eye.gazeGoalKey,"rest");
  assert.ok(eye.simTime<=Math.ceil(6300/ms)*0.051,"body clocks still clamp long frames");
});
