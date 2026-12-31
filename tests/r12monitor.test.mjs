import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "esbuild";
import fs from "node:fs";
const built=await build({
  stdin:{contents:['changedNotes','scanReads','sessionStore','workMonitor','monitorI18n','types','pulseKernel','nativeGraphOverlay'].map(s=>'export * from "./src/'+s+'"').join('\n')+'\nexport {TFile} from "obsidian";',resolveDir:process.cwd()},
  bundle:true,platform:"node",write:false,format:"esm",external:["electron"],loader:{".png":"dataurl"},
  plugins:[{name:"test-only-class",setup(build){
    build.onLoad({filter:/nativeGraphOverlay\.ts$/},({path})=>({contents:fs.readFileSync(path,"utf8")+"\nexport {GraphLeafOverlay as NativeGraphOverlay};",loader:"ts"}));
  }}],
  alias:{obsidian:path.resolve('tests/fixtures/obsidian-stub.js')}
});
const M=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text+'\n//# sourceURL=monitor-test.mjs').toString('base64'));
function fixture(){
  const f=new M.TFile('a.md'),b=new M.TFile('b.md');
  const files=new Map([[f.path,f],[b.path,b]]),text=new Map([[f,'article 1'],[b,'article 2']]);
  let calls=0;
  const vault={adapter:{},getMarkdownFiles:()=>[...files.values()],getAbstractFileByPath:p=>files.get(p),read:async f=>text.get(f),cachedRead:async f=>{calls++;return text.get(f)}};
  const app={vault,metadataCache:{unresolvedLinks:{'b.md':{'missing':1}},getFileCache:()=>({})},workspace:{getLeavesOfType:()=>[]}};
  const settings={...M.DEFAULT_SETTINGS,agents:[{id:"a",name:"a",duty:"",color:"#868686",avatarUrl:"",accentRgb:"5,5,5"}],language:"zh",enableIdlePatrol:true,protectedPaths:[]};
  return {app,settings,files,f,b,text,get calls(){return calls}};
}
test("R12 background inspection coalesces edits and uses the same cached read as a visible tour",async t=>{
  const host=fixture(),{app,f,b}=host,q=new M.ChangedNotes(app,()=>host.settings);t.after(()=>q.close());
  for(let i=0;i<111;i++)q.queue(f);
  q.queue(b);assert.equal(q.count,2);
  const first=M.observeNote(app,f);await q.drain();
  assert.equal(await first,'article 1');assert.equal(host.calls,2);
  assert.equal(q.count,0);assert.equal(q.checks,2);assert.equal(q.recent.get('b.md').status,"broken");
  const coords=new Map([['a.md',{}],['b.md',{}]]);
  assert.deepEqual(q.visible(coords),['a.md','b.md']);assert.deepEqual(q.visible(coords),[]);
  host.text.set(f,'article 3');M.invalidateObservation(app,f);q.queue(f);await q.drain();
  assert.equal(host.calls,3);assert.equal(await M.observeNote(app,f),"article 3");assert.equal(host.calls,3);
});
test("R12 disabled, replaced, deleted and protected sources never become new patrol targets",async t=>{
  const host=fixture(),{app,files,f,b,settings}=host,q=new M.ChangedNotes(app,()=>settings);t.after(()=>q.close());
  settings.enableIdlePatrol=false;q.queue(f);assert.equal(q.count,0);settings.enableIdlePatrol=true;
  settings.protectedPaths=["b.md"];q.queue(b);assert.equal(q.count,0);
  q.queue(f);files.set(f.path,new M.TFile(f.path));await q.drain();assert.equal(host.calls,0);
  files.set(f.path,f);q.queue(f);
  let release;app.vault.cachedRead=()=>new Promise(resolve=>{release=resolve});
  const waiting=q.drain();files.delete(f.path);q.queue(null,f.path);release('old');await waiting;
  assert.equal(q.checks,0);assert.equal(q.recent.size,0);
});
test("R12 stale content is discarded even when the replacement keeps the same size and timestamp",async t=>{
  const host=fixture(),{app,f}=host,q=new M.ChangedNotes(app,()=>host.settings);t.after(()=>q.close());
  let release;app.vault.cachedRead=()=>new Promise(resolve=>{release=resolve});
  q.queue(f);const old=q.drain();M.invalidateObservation(app,f);q.queue(f);release('aaa');await old;
  assert.equal(q.checks,0);assert.equal(q.count,1);
  app.vault.cachedRead=async()=>'bbb';await q.drain();assert.equal(q.checks,1);
});
test("R12 Grok preview binds physical identity and exact text, checking editor changes and locks at send time",async()=>{
  const p=fixture(),{f,b,text,files}=p;
  const preview=await M.captureNotes(p,[f,b]);await preview.verify();
  assert.deepEqual(preview.notes.map(n=>n.text),['article 1','article 2']);
  assert.ok(preview.stamps.every(s=>s.key&&s.digest.length===64));
  text.set(f,'article 3');await assert.rejects(preview.verify);
  text.set(f,'article 1');files.set(f.path,new M.TFile(f.path));await assert.rejects(preview.verify);
  files.set(f.path,f);p.settings.protectedPaths=['b.md'];await assert.rejects(preview.verify);
  p.settings.protectedPaths=[];p.app.workspace.getLeavesOfType=()=>[{view:{file:f,getMode:()=>"source",editor:{getValue:()=>"unsaved"}}}];
  await assert.rejects(preview.verify);
});
test("R12 unknown external activities have no implied writes or targets",()=>{
  const u=M.normalizeEvent({bot_id:"a",state:"unrecognized",target_path:"a.md"});
  assert.equal(u.state,"unknown");assert.equal(u.direction,"none");
  assert.deepEqual([u.readTargets,u.writeTargets,u.targetQueries],[[],[],[]]);
  assert.equal(M.normalizeEvent({bot_id:"a",input_path:"a.md"}).state,"reading");
  assert.equal(M.normalizeEvent({bot_id:"a",output_path:"b.md"}).state,"writing");
});
test("R12 default sessions can enter stalled state, recover on activity, and still expire",t=>{
  const p=fixture(),orig=Date.now;
  let now=orig(); Date.now=()=>now;t.after(()=>{Date.now=orig});
  const s=new M.SessionStore(p.app,{getSettings:()=>({...p.settings,liveTtlMs:60000,stalledAfterSec:90}),onStateChanged(){},onSessionEvent(){},isFrozen:()=>false,isTestLoopRunning:()=>false,onHandoff(){},saveSettings:async()=>{}});
  const ev={bot_id:"a",state:"thinking",phase:"start",task_id:"t"};
  s.handleEvent(ev);now+=91000;s.sweepExpiredSessions();assert.equal(s.getRealSessions().get("a").isStalled,true);
  s.handleEvent({...ev,phase:"progress"});assert.equal(s.getRealSessions().get("a").isStalled,false);
  now+=121000;s.sweepExpiredSessions();assert.equal(s.getRealSessions().size,0);
  s.handleEvent({...ev,task_id:"next",ttl_ms:3500});now+=12000;s.sweepExpiredSessions();assert.equal(s.getRealSessions().size,0);
});
test("R12 host activity and real Grok sessions do not suppress background eye checks; real Codex yields immediately",()=>{
  const o=Object.create(M.NativeGraphOverlay.prototype);
  let busy=false, demo=false, checked=0;
  Object.assign(o,{manager:{getSettings:()=>({enableIdlePatrol:true}),getRealSessions:()=>new Map([["Grok",{}]]),
    isTestLoopRunning:()=>demo,isReplaying:()=>false},codexJellyfish:{hasWork:()=>busy,setIdlePatrolHold:()=>{},pinIdlePatrolSpot(){},setIdlePatrolStation(){},clearIdlePatrolSpot(){},getActiveNodeIds:()=>[]},
    patrolInspectNodes:[],patrolCompletedOrder:[],patrolBots:new Map(),patrolTargets:new Map(),idleQuietSinceMs:0,
    patrolNodeStates:new Map(),patrolInspectedAt:new Map(),patrolNodeResult:new Map(),dock:{setPatrolBots(){}},
    stepPatrolDirector(){checked++}});
  const f=() => o.stepIdlePatrol({},new Map([["a.md",{x:5,y:5}]]),0,10000,true);
  assert.equal(f(),true);assert.equal(o.idleQuietSinceMs,10000);
  busy=true;assert.equal(f(),false);assert.equal(o.idleQuietSinceMs,0);
  busy=false;demo=true;assert.equal(f(),false);
});
test("R12 all monitor phrases have eight non-empty columns",()=>{
  const rows=fs.readFileSync("src/monitorI18n.ts","utf8").matchAll(/^\s{2}(\w+):"(.+)"[,]?$/gm);
  let n=0;
  for(const [,key,value] of rows){
    assert.equal(value.split("|").length,8,key);
    for(const code of ["zh","en","ja","ko","de","fr","es","pt"])assert.ok(M.monitorString(code,key)?.trim(),key);
    n++;
  }
  assert.ok(n>=25);
});

test("R12 metadata resolution and exact paths happen once per event, never by first basename match or on a frame",t=>{
  const p=fixture(),{files,app}=p;
  files.clear();
  for(const path of ['A/order.md','B/order.md','folder/sheet.md'])files.set(path,new M.TFile(path));
  let scans=0;app.vault.getMarkdownFiles=()=>{scans++;return [...files.values()]};
  const store=new M.SessionStore(app,{getSettings:()=>p.settings,saveSettings:async()=>{},isFrozen:()=>false,
    isTestLoopRunning:()=>false,onStateChanged(){},onSessionEvent(){},onHandoff(){}});
  globalThis.window=globalThis;
  t.after(()=>{store.destroy();delete globalThis.window});
  assert.equal(store.resolveVaultPath('order'),'order');
  assert.equal(store.resolveVaultPath('bad/sheet.md'),'bad/sheet.md');
  const ov=Object.create(M.NativeGraphOverlay.prototype);
  store.handleEvent({bot_id:'a',state:'reading',input_path:'sheet'});
  const s=store.getRealSessions().get('a'),n=scans;
  for(let i=0;i<110;i++)assert.deepEqual(ov.resolveTargetNodeIds(s,files),['folder/sheet.md']);
  assert.equal(n,scans);assert.equal(store.wasRecentlyReportedViaEvent("folder/sheet.md"),false);
  assert.deepEqual(ov.resolveTargetNodeIds({state:'unknown',targetQueries:['A/order.md']},files),[]);
});

test("R12 telemetry keeps read and write destinations separate and ignores unknown events",()=>{
  const p=fixture(),row=[],writes=[];
  const manager=Object.assign(Object.create(M.NativeGraphOverlayManager.prototype),{
    store:{handleEvent:()=>true,resolveVaultPath:path=>path},
    mutedBotIds:new Set(),phase1:{noteWrite:p=>writes.push(p)},telemetry:{recordBotEvent:(p,_id,_name,_color,operation)=>row.push([p,operation])},
    getAgents:()=>p.settings.agents,recordPhase2(){},physicalFeedback:{trigger(){}},relayTracker:{recordBotTouch(){}}
  });
  manager.handleEvent({bot_id:'a',state:'unsupported',target_path:'a.md'});
  manager.handleEvent({bot_id:'a',state:'writing',input_path:'a.md',output_path:'b.md'});
  assert.deepEqual(row,[['a.md','read'],['b.md','write']]);assert.deepEqual(writes,['b.md']);
});
