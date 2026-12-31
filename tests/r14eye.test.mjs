import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles} = await build({
  stdin:{contents:'export {CodexJellyfishRenderer} from "./src/codexJellyfish";export {kernel,floats} from "./src/pulseKernel";',resolveDir:process.cwd()},
  bundle:true,write:false,format:"esm",platform:"node",loader:{".png":"dataurl"}
});
const {CodexJellyfishRenderer,kernel,floats}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

function scene(stars,scale=0.55,isTest=true) {
  const eye=new CodexJellyfishRenderer();
  const coords=new Map([[870,400],[1080,360],[980,140],[990,610],[850,670]].map(([x,y],i)=>["n"+i+".md",{x,y}]));
  const start=Date.now(),ids=[...coords.keys()],radii=new Map(ids.map(id=>[id,3]));
  const zones=[],owner=new Map();
  for(const star of stars){
    const {key,x,y,r}=star;
    coords.set(key,{x,y});radii.set(key,r);
    owner.set(key,zones.length);
    zones.push({...star,r:star.orbit??r});
  }
  eye.setKeepOutZones({zones,owner},radii);
  eye.ingestSignal({state:"reading",isTest,ttlMs:30000,targets:ids.map(query=>({query,mode:"read"}))},start);
  function step(t){
    assert.ok(eye.step({perfNow:1000+t,nowMs:start+t,width:1200,height:800,coords,graphScale:scale,isDarkTheme:true}));
    return eye.getBrainScreenPoint();
  }
  step(0);
  Object.assign(eye.body,{x:215,y:400,vx:0,vy:0});
  eye.x=eye.destX=215;eye.y=eye.destY=400;eye.harvestAngle=NaN;
  return {eye,ids,coords,step};
}

function traverse(stars,ms,scale,deadline=5500){
  const {eye,step}=scene(stars,scale);
  let prev={x:215,y:400},crossing;
  for(let t=ms;t<=deadline && prev.x<770;t+=ms){
    const p=step(t);
    const jump=Math.hypot(p.x-prev.x,p.y-prev.y);
    assert.ok(jump<0.48*ms,"no instantaneous relocation "+jump);
    for(const z of stars) if(z.r>=50){
      const gap=Math.hypot(p.x-z.x,p.y-z.y)-z.r-eye.getEyeballScreenRadius();
      assert.ok(gap>0,"no penetration of "+z.key+" "+gap);
    }
    if(prev.x<550&&p.x>=550) crossing=Math.abs(p.y-400);
    prev=p;
  }
  assert.ok(prev.x>=770,"cleared the field "+JSON.stringify(prev));
  return crossing;
}

for(const ms of [16,33])test("R14 fly through orbital gaps and dense clouds, steer clear of real stellar discs / "+ms,()=>{
  const cloud=Array.from({length:260},(_,i)=>({x:430+15*(i%13),y:120+29*Math.floor(i/13),r:3,key:"comet"+i}));
  const stars=[{x:550,y:165,r:59,key:"a",orbit:285},{x:550,y:635,r:59,key:"b",orbit:285}];
  for(const scale of [0.22,0.55,1]){
    assert.ok(traverse([...cloud,...stars],ms,scale)<170);
    traverse([...cloud,{x:550,y:400,r:90,key:"large",orbit:320}],ms,scale);
  }
});

for(const ms of [16,33])test("R14 bypass paired stars with no usable gap without bouncing between them / "+ms,()=>{
  // Off-axis gaps and viewport edges are common dead ends for a single tangent.
  for(const scale of [0.22,0.55,1]) for(const offset of [-80,-35,0,35,80])
    for(const y of [300,350,400,450]) for(const sep of [75,100,125]){
      traverse([{x:550,y:y-sep,r:74,key:"a"},{x:550+offset,y:y+sep,r:74,key:"b"}],ms,scale,6400);
    }
});

test("R14 a small body bends the trajectory to the free side without opposing forward travel",()=>{
  for(const y of [2,-2]){
    const data=floats(4);
    data.set([48,y,3,0]);
    kernel().eye_field(1,0,0,250,0,24);
    assert.equal(data[0],0);
    assert.equal(data[1]+0,0);
    assert.ok(y*data[2]<0);
  }
});

test("R14 report only drawn, extended tips and remove hidden or retracting nodes",()=>{
  const {eye,step,ids,coords}=scene([]);
  const noop=()=>{},gradient=()=>({addColorStop:noop});
  const ctx=new Proxy({createRadialGradient:gradient,createLinearGradient:gradient,measureText:()=>({width:20})},{get:(obj,key)=>obj[key]??noop});
  step(16); eye.draw(ctx);
  assert.deepEqual(eye.getActiveNodeIds(),ids);
  assert.deepEqual(eye.getLinkedTips(),[]);
  for(let t=32;t<=1400;t+=32){step(t);eye.draw(ctx);}
  assert.deepEqual(eye.getLinkedTips(),ids);
  coords.delete(ids[1]);
  step(1440);eye.draw(ctx);
  assert.deepEqual(eye.getLinkedTips(),ids.filter((_,i)=>i!==1));
});

test("R14 real workload routing keeps distant confirmed targets in the same collection",()=>{
  const {eye,step,ids,coords}=scene([],0.22,false);
  coords.set(ids[4],{x:50,y:30});
  step(16);
  assert.deepEqual(eye.getActiveNodeIds(),ids);
});
