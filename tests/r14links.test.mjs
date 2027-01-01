import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles} = await build({
  stdin:{contents:'export * from "./src/graphLinks";export * from "./src/pulseKernel";',resolveDir:process.cwd()},
  bundle:true,format:'esm',write:false,platform:'browser'
});
const {GraphLinks,kernel,floats}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64')+'#collect');
const coords=new Map([..."ABCDEFG"].map((id,i)=>[id,{x:[115,210,122,51,22,-10,NaN][i],y:[23,130,220,183,71,25,25][i]}]));
function canvas() {
  return {strokes:[],curves:[],lines:[],save(){},restore(){},beginPath(){},setLineDash(){},moveTo(){},
    bezierCurveTo(...pts){this.curves.push(pts)},lineTo(x,y){this.lines.push([x,y])},
    stroke(){this.strokes.push([this.lineWidth,this.globalAlpha,this.strokeStyle])}};
}
test("R17 double lightning keeps one hairline, bright hold, distinct return stroke and finite end",()=>{
  const g=new GraphLinks(),r={links:[{source:"A",target:"B",line:{alpha:1}}]};
  function stroke(t) {
    const c=canvas();g.render(c,r,true,new Set(),coords,undefined,t,true);
    return c.strokes.map(s=>s.slice(0,2));
  }
  g.trigger(1000,false);
  const entry=stroke(1000),steady=stroke(1070);
  assert.deepEqual(entry.map(s=>s[0]),[.64,.64]);
  assert.ok(entry[0][1]>steady[0][1]);
  assert.deepEqual(stroke(1120),stroke(1200));
  const frames=Array.from({length:76},(_,i)=>stroke(1000+i*10));
  assert.ok(frames.every(s=>s[0][0]===.64 && s.every(([w])=>w===.64)));
  assert.equal(frames[0][0][1],1);
  assert.ok(frames[34][0][1]<.02 && frames[41][0][1]>.55 && frames[41][0][1]<frames[0][0][1]);
  assert.ok(frames.slice(46).every((s,i)=>s[0][1]<frames[45+i][0][1]));
  assert.ok(stroke(1580)[0][1]<steady[0][1]);
  assert.deepEqual(stroke(1760),[]);
  g.trigger(2000,true);assert.deepEqual(stroke(2100),[[.64,.16]]);
});
test("R14 collection isolation overrides host hover, arrow rendering, active links, routing, flash and soft-link mode",()=>{
  for(const enabled of [true,false]){
    const g=new GraphLinks(),c=canvas(),r={highlightNode:'A',links:['AB','BC','CD','DA','DE'].map(([source,target])=>({
      source:{id:source},target,line:{renderable:true,alpha:.6},arrow:{visible:true}}))};
    const old=structuredClone(r),mask=new Set('ABC');
    g.trigger(2000,false);
    g.render(c,r,enabled,new Set('ABCD'),coords,undefined,2100,true,false,false,mask);
    assert.deepEqual(r.links.map(l=>[l.line.renderable,l.arrow.visible]),Array.from('00001',n=>[!!+n,!!+n]));
    assert.deepEqual(c.lines,enabled?[[22,71]]:[]);
    assert.deepEqual([...g.adjacency(r,mask).keys()],['D','E']);
    g.render(c,r,enabled,new Set('ABCDE'),coords,undefined,3200,true);
    assert.deepEqual(r,old);
  }
});
test("R14 only connected, unique on-screen tips contribute to the perimeter, verified chords do not add lines",()=>{
  for(const ids of ['','A','AB','BAFGA','ACB','AEDBC','EACDB']){
    const c=canvas(),g=new GraphLinks(),n=new Set([...ids].filter(id=>id<'F')).size;
    const count=g.drawHarvest(c,[...ids],coords,new Map(),true,320,250,new Set(["A\0C","E\0A"]));
    assert.equal(count,n<2?0:n===2?1:n);
    assert.equal(c.curves.length,0);assert.equal(c.lines.length,count);
    assert.ok(c.strokes.length<=2 && c.strokes.every(([width,alpha])=>width<=.75 && alpha<=.36));
    if (count) assert.equal(c.shadowBlur,0);
    assert.ok(c.lines.flat().every(Number.isFinite));
    assert.equal(g.drawHarvest(c,[],coords,new Map(),true,320,250),0);
    assert.equal(g.lastHarvestCount,0);
  }
});
test("R14 Rust perimeter visits every tip once and returns, even for collinear tips",()=>{
  for(const n of [3,4,5]) for(const flat of [true,false]) {
    const d=floats(n*6);
    for(let i=0;i<n;i++){
      d[6*i]=[10,60,120,190,270][i];d[6*i+1]=flat?90:[99,150,40,160,140][i];d[6*i+2]=5;
    }
    assert.equal(kernel().harvest_ring(n),n);
    const seen=new Set();
    for(let i=0;i<n;i++){
      assert.equal(d[6*i+1],d[6*((i+1)%n)]);
      seen.add(d[6*i]);
      const ax=[10,60,120,190,270][d[6*i]], ay=flat?90:[99,150,40,160,140][d[6*i]];
      const bx=[10,60,120,190,270][d[6*i+1]], by=flat?90:[99,150,40,160,140][d[6*i+1]];
      for(const p of [6*i+2,6*i+4]) {
        assert.ok(Math.abs((d[p]-ax)*(by-ay)-(d[p+1]-ay)*(bx-ax))<1e-7);
      }
    }
    assert.equal(seen.size,n);
    if(flat)assert.ok(Array.from(d.subarray(0,n*6)).every((x,i)=>![3,5].includes(i%6)||x===90));
  }
});

test("R14 a fractional frame timestamp cannot extend the flash by one refresh",()=>{
  const g=new GraphLinks(),r={links:[{source:'A',target:'B',line:{visible:true}}]};
  const start=16379.031250000002;
  assert.ok((start+760)-start<760);
  g.trigger(start,false);
  assert.equal(g.render(canvas(),r,true,new Set(),coords,undefined,start+760,true),false);
});

test("R17 faint infall stays outside the horizon, travels inward and respects a paused clock",()=>{
  const stream=(t,r=35)=>{
    const data=floats(98);
    const count=kernel().horizon_light(t,r);
    return Array.from({length:count},(_,i)=>Array.from(data.subarray(7*i,7*i+7)));
  };
  assert.equal(stream(1,4).length,0);
  assert.equal(stream(1,12).length,8);
  const paths=stream(1);
  assert.equal(paths.length,14);
  assert.deepEqual(paths,stream(1));
  for(const [x,y,a,b,u,v,alpha] of paths){
    assert.ok(alpha>=0 && alpha<.21);
    assert.ok(Math.hypot(x,y)>=Math.hypot(a,b) && Math.hypot(a,b)>=Math.hypot(u,v));
    assert.ok(Math.hypot(u,v)>35);
  }
  assert.ok(Math.hypot(...stream(1.4)[0].slice(4,6))<Math.hypot(...paths[0].slice(4,6)));
});
