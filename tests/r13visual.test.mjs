import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles} = await build({
  stdin:{contents:'export * from "./src/graphLinks";export * from "./src/pulseKernel";',resolveDir:process.cwd()},
  bundle:true,format:'esm',write:false,platform:'browser'
});
const {GraphLinks,NodeSignals,Action:A,kernel,floats}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64')+'#signals');
function scenario(native=false){
  const g=new GraphLinks(),lines=[];
  const ctx={save(){},restore(){},beginPath(){},setLineDash(){},moveTo(x,y){lines.push(x)},lineTo(x,y){lines.push(x)},stroke(){}};
  const coords=new Map([..."ABCDEF"].map((n,i)=>[n,{x:i,y:2}]));
  const links=['AB','CD','EF'].map(([source,target])=>({source,target,line:{alpha:.41,visible:true,renderable:true},arrow:{visible:true}}));
  links[2].line.visible=false;
  const r={links,engine:{options:{showLinks:true}}};
  const original=structuredClone(r);
  const frame=(now,allow=true)=>g.render(ctx,r,true,new Set(['A']),coords,{A:{F:1}},now,true,native,allow);
  return {g,ctx,coords,r,original,links,frame,lines};
}
test("R13 irregular lightning is confined to host-visible native edges, resets and does not catch up",()=>{
  const {frame,lines,g,original,r}=scenario();
  frame(0);
  const start=g.deadline;
  assert.ok(start>=12500&&start<=21000);
  for(let t=500;t<start;t+=500)assert.equal(frame(t),false);
  assert.ok(frame(start));
  assert.deepEqual(lines,[0,1,2,3]);
  assert.equal(frame(start+760),false);
  const next=g.deadline;
  assert.ok(next>=start+26000&&next<=start+48000);
  assert.equal(frame(next+50000),false);
  assert.equal(lines.length,4);
  g.reset();
  assert.deepEqual(r,original);
});
test("R14 a spontaneous demo flash traces only visible native edges and never unmasks thick sprites",()=>{
  const {frame,lines,g,original,r,links}=scenario(true);
  frame(0);
  const start=g.deadline;
  for(let t=1000;t<start;t+=1000)frame(t);
  assert.equal(links[1].line.renderable,false);
  assert.equal(frame(start),true);
  assert.equal(links[1].line.renderable,false);
  frame(start+300);
  assert.equal(links[1].line.renderable,false);
  assert.equal(links[0].line.renderable,true);
  assert.deepEqual(lines,[0,1,2,3,0,1,2,3]);
  g.reset();assert.deepEqual(r,original);
});
test("R13 reduced motion, paused, filtered and missing native edges never schedule a strike",()=>{
  const {frame,r,g,lines}=scenario();
  for(let t=0;t<60000;t+=500)frame(t,false);
  assert.equal(g.deadline,0);
  r.engine.options.showLinks=false;
  for(let t=60000;t<95000;t+=500)frame(t);
  delete r.links;r.engine.options.showLinks=true;
  for(let t=95000;t<120000;t+=500)frame(t);
  assert.equal(g.deadline,0);assert.deepEqual(lines,[]);
});
test("R13 concurrent actors share one glow, stale and offscreen highlights disappear, custom fills untouched",()=>{
  const layer=new NodeSignals(), colors=new Set(), frames=[];
  const ctx={save(){},restore(){},beginPath(){},setLineDash(){},arc(x,y,r,a,b){frames.push([x,y,r])},stroke(){colors.add(this.strokeStyle)}};
  const coords=new Map([['file',{x:40,y:50}],['far',{x:-9000,y:8}]]);
  const draw=()=>layer.draw(ctx,coords,new Map([['file',8]]),200,true,false,120,120);
  layer.add('file',A.Read);layer.add('file',A.Write);layer.add('file',A.Read);
  layer.add('far',A.Alert);layer.add('missing',A.Verify);draw();
  assert.equal(colors.size,2);assert.equal(frames.length,5);
  assert.ok(frames.every(([x,y,r])=>x===40&&y===50&&r>8));
  layer.clear();draw();assert.equal(frames.length,5);
});
test("R13 nine signals stay distinct in both themes, with or without movement",()=>{
  const signals=[A.Context,A.Patrol,A.Read,A.Plan,A.Verify,A.Write,A.Heal,A.Wait,A.Alert];
  for(const dark of [false,true])for(const reduced of [true,false]){
    const seen=new Set();
    for(const kind of signals){
      const s=new NodeSignals();s.add('f',kind);
      const ctx={save(){},restore(){},beginPath(){},setLineDash(){},arc(){},stroke(){seen.add(this.strokeStyle)}};
      s.draw(ctx,new Map([['f',{x:10,y:10}]]),new Map(),765,dark,reduced,140,140);
    }
    assert.equal(seen.size,9);
  }
});
test("R13 read energy contracts and write energy expands, review travels without blinking",()=>{
  function snap(ms){
    const rows=floats(30);
    [A.Read,A.Write,A.Verify].forEach((k,i)=>{rows[i*10]=k;rows[i*10+1]=6;});
    kernel().node_signals(3,ms,0);return rows.slice(0,30);
  }
  const a=snap(150),b=snap(920);
  assert.ok(a[3]>b[3]&&a[13]<b[13]&&a[24]!==b[24]&&a[27]===b[27]);
  assert.ok(kernel().focus_window(5,1,0)>5*1190+900);
});
