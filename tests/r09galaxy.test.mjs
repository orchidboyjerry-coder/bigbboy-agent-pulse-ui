import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const out = await build({entryPoints:["src/graphLayout.ts"],bundle:true,platform:"node",format:"esm",write:false});
const {GalaxyMotion} = await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));

function system(groups, singles) {
  let now=1;
  const galaxy=new GalaxyMotion(), nodes=[], links=[];
  const add=id=>nodes.push({id,x:0,y:0,getSize:()=>10});
  groups.forEach((n,i)=>{
    const source="hub"+i;
    add(source);
    for(let j=0;j<n;j++){
      const target=source+"-"+j;
      add(target);links.push({source,target});
    }
  });
  for(let i=0;i<singles;i++)add("solo"+i);
  const renderer={nodes,links,nodeScale:1};
  const tick=(dt=16,frozen=false)=>galaxy.advance(renderer,now+=dt,frozen);
  const points=()=>{
    const output=new Float64Array(nodes.length*2);
    nodes.forEach((node,i)=>galaxy.writeTarget(i,node.id,output,i*2));
    return new Map(nodes.map(({id},i)=>[id,[output[i*2],output[i*2+1]]]));
  };
  galaxy.enabled=true;
  for(let i=0;i<100;i++)tick();
  return {galaxy,nodes,links,tick,points};
}

test("R09 moving systems and free components maintain space around neighbours",()=>{
  const {galaxy,tick}=system([18,15,11,6,4,3,3],380);
  let min=Infinity;
  for(let i=0;i<450;i++){
    tick(33);
    if(i%30)continue;
    const sets=galaxy.zones().zones;
    assert.equal(sets.length,388);
    for(let j=0;j<sets.length;j++){
      const a=sets[j];
      for(let k=0;k<j;k++){
        const b=sets[k];
        min=Math.min(min,Math.hypot(a.x-b.x,a.y-b.y)-a.r-b.r);
      }
    }
  }
  assert.ok(min>0,"minimum surface gap "+min);
});

test("R09 an edge changing a hub rank or attaching an island does not teleport survivors",()=>{
  const {nodes,links,tick,points}=system([18,15,11,6,4,3,3],64);
  let before=points();
  links.push({source:"hub2",target:"solo1"});
  nodes.reverse();
  for(let frame=0;frame<150;frame++){
    tick();
    const after=points();
    for(const [id,[x,y]] of before){
      const [u,v]=after.get(id);
      assert.ok(Math.hypot(x-u,y-v)<=5.001,id+" exceeded speed limit at "+frame);
    }
    before=after;
  }
});

test("R09 hold brakes orbits, freeze preserves exact positions and resume remains continuous",()=>{
  const {galaxy,tick,points}=system([7,5,4],24);
  const a=points();
  for(let i=0;i<60;i++)tick(33);
  const b=points();
  assert.notDeepEqual(a.get("hub0"),b.get("hub0"));
  assert.notDeepEqual(a.get("solo0"),b.get("solo0"));
  galaxy.hold=true;
  for(let i=0;i<12;i++)tick(16);
  const parked=points();
  tick(33);assert.deepEqual(points(),parked);
  galaxy.hold=false;
  tick(60000,true);assert.deepEqual(points(),parked);
  tick(16);assert.notDeepEqual(points(),parked);
  galaxy.reset();assert.equal(galaxy.zones(),null);
});
