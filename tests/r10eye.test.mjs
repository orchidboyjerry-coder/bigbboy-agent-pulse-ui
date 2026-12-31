import test from "node:test";
import assert from "node:assert/strict";
import esbuild from "esbuild";
import {fileURLToPath} from "node:url";

const built=await esbuild.build({
  entryPoints:[fileURLToPath(new URL("../src/codexJellyfish.ts",import.meta.url))],
  bundle:true,write:false,format:"esm",platform:"node",loader:{".png":"dataurl"}
});
const {CodexJellyfishRenderer}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));

function demo(pts,scale,zones=[]) {
  const eye=new CodexJellyfishRenderer();
  const coords=new Map(pts.map(([x,y],i)=>['n'+i+'.md',{x,y}]));
  const start=Date.now(),ids=[...coords.keys()];
  eye.setKeepOutZones({zones,owner:new Map()});
  eye.ingestSignal({state:'reading',isTest:true,ttlMs:30000,targets:ids.map(query=>({query,mode:'read'}))},start);
  const step=t=>{
    eye.step({perfNow:1000+t,nowMs:start+t,width:1200,height:800,coords,graphScale:scale,isDarkTheme:true});
    return eye.getBrainScreenPoint();
  };
  return {eye,step,ids,coords};
}

for(const n of [3,4,5])test('R10 all scattered demo endpoints stay connected and get a fixation / '+n,()=>{
  const {eye,step,ids,coords}=demo([[80,630],[1080,110],[220,90],[1060,650],[700,140]].slice(0,n),0.23);
  const seen=[],fixated=new Set();
  for(let t=0;t<6150;t+=33){
    step(t);
    const {drawX,drawY,cluster}=eye.pendingDraw;
    assert.deepEqual(cluster.map(c=>c.nodeId),ids);
    const id=eye.focusNodeId;
    if(!id)continue;
    if(seen.at(-1)!==id)seen.push(id);
    const pt=coords.get(id),p=eye.getPupilScreenPoint();
    const dx=pt.x-drawX,dy=pt.y-drawY,px=p.x-drawX,py=p.y-drawY;
    if(!eye.saccadeActive&&(dx*px+dy*py)>0.98*Math.hypot(dx,dy)*Math.hypot(px,py))fixated.add(id);
  }
  assert.deepEqual(seen,ids);
  assert.deepEqual(fixated,new Set(ids));
});

for(const dt of [16,33])test('R10 approaches around a system without getting trapped in its narrow gap / '+dt,()=>{
  for(const y of [206,610])for(const scale of [0.22,0.55,1]){
    const zones=[{x:550,y:400,r:125,key:'star'},{x:620,y,r:y===206?40:48,key:'moon'}];
    const {eye,step}=demo([[870,400],[1080,360],[980,140],[990,610],[850,670]],scale,zones);
    step(0);
    Object.assign(eye.body,{x:215,y:400,vx:0,vy:0});
    eye.x=eye.destX=215;eye.y=eye.destY=400;eye.harvestAngle=NaN;
    let prev={x:215,y:400};
    for(let t=dt;t<4200&&prev.x<695;t+=dt){
      const p=step(t);
      assert.ok(Math.hypot(p.x-prev.x,p.y-prev.y)<0.48*dt,'no instantaneous relocation');
      for(const z of zones)assert.ok(Math.hypot(p.x-z.x,p.y-z.y)>z.r+eye.getEyeballScreenRadius(),'no penetration');
      prev=p;
    }
    assert.ok(prev.x>=695,'cleared the obstacle');
  }
});
