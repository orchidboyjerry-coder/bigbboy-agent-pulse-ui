import {test} from "node:test";
import {strict as assert} from "node:assert";
import {build} from "esbuild";

const {outputFiles}=await build({
  stdin:{contents:'export * from "./src/phase4Insights";export * from "./src/phase4InsightsRuntime";',resolveDir:process.cwd()},
  bundle:true,write:false,format:"esm",platform:"node"
});
const {Phase4InsightsRuntime,ReadingTracker}=await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].contents).toString("base64"));

function host() {
  const listeners=new Set();
  const settings={phase4CoReadMin:1,phase4GotchaRadar:false,phase4SimilarNotes:false};
  const metadataCache={
    resolvedLinks:{},
    on(name,callback){assert.equal(name,"resolved");listeners.add(callback);return callback;},
    offref(cb){listeners.delete(cb);}
  };
  const app={metadataCache,vault:{getMarkdownFiles(){throw Error("no vault scan for link suggestions")}}};
  let builds=0,wakes=0;
  const rt=new Phase4InsightsRuntime(app,()=>settings,()=>wakes++);
  const suggest=rt.reading.coReadSuggestions.bind(rt.reading);
  rt.reading.coReadSuggestions=(...args)=>{builds++;return suggest(...args);};
  return {rt,settings,metadataCache,listeners,builds:()=>builds,wakes:()=>wakes};
}

test("R13 co-reading shared by graph and list, invalidated by pair edits and threshold alone",()=>{
  const {rt,settings,builds}=host();
  rt.recordOpen("a.md");rt.recordOpen("b.md");
  const pair={a:"a.md",b:"b.md",count:1};
  for(let i=0;i<400;i++)assert.deepEqual(rt.coRead(),[pair]);
  assert.equal(builds(),1);
  rt.recordOpen("b.md"); // updates heat only
  settings.protectedPaths=["00000000-0000-0000-0000-000000000000"];
  rt.recordOpen("00000000-0000-0000-0000-000000000000/private.md");
  assert.deepEqual(rt.coRead(),[pair]);
  assert.equal(builds(),1);
  settings.phase4CoReadMin=2;
  for(let i=0;i<200;i++)assert.deepEqual(rt.coRead(),[]);
  assert.equal(builds(),2);
  rt.reading.recordOpen("a.md");
  assert.deepEqual(rt.coRead(),[{...pair,count:2}]);
  assert.equal(builds(),3);
  for(const key of ["phase4Enabled","phase4ReadingHeat"]){
    settings[key]=false;
    rt.recordOpen("x.md");
    assert.deepEqual(rt.coRead(),[]);
    settings[key]=true;
    assert.deepEqual(rt.coRead(),[{...pair,count:2}]);
  }
  assert.equal(builds(),3);
});

test("R13 live host links invalidate in both directions without extra vault reads or listeners",async t=>{
  const {rt,metadataCache,listeners,wakes,builds}=host();
  const prior=globalThis.window;
  globalThis.window={setTimeout:()=>42,clearTimeout(){}};
  t.after(()=>{rt.stop();globalThis.window=prior;});
  rt.start();
  assert.equal(listeners.size,1);
  rt.recordOpen("a.md");rt.recordOpen("b.md");
  metadataCache.resolvedLinks["b.md"]={"a.md":1};
  await rt.scan();
  assert.deepEqual(rt.coRead(),[]);
  assert.equal(builds(),1);
  delete metadataCache.resolvedLinks["b.md"]["a.md"];
  for(const fn of listeners)fn();
  assert.ok(wakes()>0);
  assert.equal(rt.coRead().length,1);
  metadataCache.resolvedLinks={"a.md":{"b.md":1}};
  for(let i=0;i<100;i++)assert.deepEqual(rt.coRead(),[]);
  assert.equal(builds(),3);
  rt.stop();
  assert.equal(listeners.size,0);
});

test("R13 top heat and ratios reuse one ranking, including snapshot replacement",()=>{
  const reading=new ReadingTracker();
  reading.recordOpen("first.md",0);
  reading.recordOpen("first.md",1);
  reading.recordOpen("second.md",2);
  let visits=0;
  const iterate=reading.heat[Symbol.iterator].bind(reading.heat);
  reading.heat[Symbol.iterator]=()=>{visits++;return iterate();};
  for(let i=0;i<120;i++){
    assert.equal(reading.topHeat(i%2?8:12)[0].path,"first.md");
    assert.equal(reading.heatRatio("second.md"),0.5);
  }
  assert.equal(visits,1);
  reading.restore({heat:{"first.md":1,"second.md":4}});
  assert.equal(reading.topHeat(1)[0].path,"second.md");
  assert.equal(reading.heatRatio("first.md"),0.25);
  reading.recordOpen("first.md",3);
  assert.equal(reading.maxHeat(),4);
  assert.equal(reading.heatRatio("first.md"),0.5);
  assert.equal(visits,3);
});

test("R13 Rust top-N results keep JS UTF-16 order, stable ties and slice behavior",()=>{
  const book=new ReadingTracker();
  const entries=["🧪.md","a.md","z.md","1.md","B.md","😀.md","旅.md","x.md"];
  for(let i=0;i<entries.length;i++)book.recordOpen(entries[i],i);
  const reference=entries.flatMap((a,i)=>entries.slice(0,i).map(b=>a<b?{a,b,count:1}:{a:b,b:a,count:1}));
  reference.sort((p,q)=>p.a<q.a?-1:p.a>q.a?1:0);
  for(const limit of [0,1,2,10,20,27,28,35,-1,-8,-30]){
    assert.deepEqual(book.coReadSuggestions(()=>false,1,limit),reference.slice(0,limit));
  }
});

test("R13 manual refresh before start sees an in-place metadata update",async()=>{
  const {rt,metadataCache}=host();
  rt.recordOpen("a.md");rt.recordOpen("b.md");
  assert.equal(rt.coRead().length,1);
  metadataCache.resolvedLinks["a.md"]={"b.md":1};
  await rt.scan();
  assert.equal(rt.coRead().length,0);
});
