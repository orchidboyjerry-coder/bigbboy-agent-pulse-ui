import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { r09RepairCases } from "./r09repair.cases.mjs";
import { r09StateCases } from "./r09state.cases.mjs";
import { r08Cases } from "./r08.cases.mjs";
import { r07Cases } from "./r07.cases.mjs";

export function r06Cases({ mod, botFixture }) {
  const { TFile, Modal, ButtonComponent, FuzzySuggestModal } = mod;
  function replay(t) {
    const b=botFixture(t), logs=[], eye=new mod.CodexJellyfishRenderer();
    const ov={getCodexInspectSnapshot:()=>({history:eye.history}),ingestCodexSignal:s=>eye.ingestSignal(s),
      wakeLoop(){},clearCodexTestSignals(){eye.clearTestSignals()},endTimelinePreview(){eye.endTimelinePreview()},codexJellyfish:eye};
    const manager=Object.assign(Object.create(mod.NativeGraphOverlayManager.prototype),{
      store:b.store,cb:b.store.cb,overlays:new Map([["one",ov]]),frozen:false,replayPaused:false,
      physicalFeedback:{trigger(){}},broadcastDomSync(){},relayTracker:{getAllRelays:()=>[],recordCodexTouch(){logs.push("relay")}},
      phase1:{noteCodexSignal(){logs.push("phase1")}},unifiedReplayTimers:[],unifiedReplaying:false,
    });
    b.store.cb.isFrozen=()=>manager.isFrozen();
    return {...b,manager,eye,logs};
  }
  test("R06-04: pause across the last deadline, resume and expose B without manual stop", t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:72000});const {event,store,manager:m,active}=replay(t);
    event("A","start","thinking");event("A","done","idle");m.replayRecentActivity("A");
    t.mock.timers.tick(0);assert.equal(active(),"A");m.toggleReplayPause();const progress=m.getReplayProgress();
    t.mock.timers.tick(4000);assert.equal(m.getReplayProgress(),progress);m.toggleReplayPause();
    event("B","start","thinking");
    for(let i=0;i<15;i++){t.mock.timers.tick(1000);store.sweepExpiredSessions()}
    t.diagnostic(JSON.stringify({visible:active(),live:store.getRealSessions().get("Q").taskId,replay:m.isReplaying()}));
    assert.equal(active(),"B");assert.equal(m.isReplaying(),false);assert.equal(m.getReplayProgress(),0);
  });
  test("R06-04: seek forward and back while paused; final frame and manual stop keep live events intact", t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:72000});const {event,store,manager:m,active}=replay(t);
    event("A","start","thinking");event("B","start","thinking");event("A","done","idle");event("B","done","idle");
    m.replayRecentActivity();t.mock.timers.tick(0);m.toggleReplayPause();
    m.seekReplay(0.7);assert.equal(active(),"B");m.seekReplay(0);assert.equal(active(),"A");
    event("C","start","thinking");m.seekReplay(1);assert.equal(active(),undefined);
    t.mock.timers.tick(5000);assert.equal(m.isReplayPaused(),true);assert.equal(m.isReplaying(),true);
    m.toggleReplayPause();t.mock.timers.tick(1000);assert.equal(active(),"C");assert.equal(m.isReplaying(),false);
    m.replayRecentActivity("A");t.mock.timers.tick(0);m.stopReplay();t.mock.timers.tick(3500);
    assert.equal(active(),"C");assert.equal(store.getReplayBufferSnapshot().length,5);
  });
  test("R06-04: mixed replay observes one timeline and never re-enters history or live consumers", t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:72000});const {manager:m,eye,event,logs,store}=replay(t);
    event("sample","start","thinking");event("sample","done","idle");
    eye.ingestSignal({taskId:"other",state:"thinking",targets:[{query:"U.md",mode:"read"}]});
    const states=[];
    for(let i=0;i<2;i++){
      m.replayRecentActivity();states.push(m.isReplaying());t.mock.timers.tick(0);t.mock.timers.tick(3000);t.mock.timers.tick(1000);
      assert.equal(m.isReplaying(),false);assert.equal(m.getReplayProgress(),0);
      states.push(eye.history.length);
    }
    t.diagnostic(JSON.stringify({states,logs}));
    assert.deepEqual(states,[true,1,true,1]);assert.deepEqual(logs,[]);
    const filtered=mod.mergeUnifiedTimeline({botRecords:store.getReplayBufferSnapshot(),codexHistory:eye.history,relays:[{createdAt:72000,nodeId:"U.md",botId:"Q"}],filterTaskId:"sample"});
    assert.deepEqual(filtered.map(x=>x.source),["bot","bot"]);
    assert.deepEqual(mod.mergeUnifiedTimeline({botRecords:[],codexHistory:eye.history,filterTaskId:"other"}).map(x=>x.source),["codex"]);
  });
  test("R06-04: scoped playback omits unassociated Codex and relay records even with the same path",()=>{
    const result=mod.mergeUnifiedTimeline({botRecords:[{ts:1000,taskId:"T",notePath:"a.md",botId:"b"}],
      codexHistory:[{ts:1001,state:"reading",targets:[{nodeId:"a.md"}]},{ts:1002,state:"thinking",taskId:"T",targets:[]}],
      relays:[{createdAt:1003,nodeId:"a.md",botId:"b"}],filterTaskId:"T"});
    assert.deepEqual(result.map(x=>x.ts),[1000,1002]);
  });
  const line=(type,turn_id,extras={})=>JSON.stringify({type:"event_msg",payload:{type,turn_id,...extras}});
  function watcher(t){
    const hits=[],o=new mod.CodexSessionWatcher(
      {vault:{getMarkdownFiles:()=>[],adapter:{getBasePath:()=>"/fixture"}}},
      s=>hits.push(s.state),()=>[],()=>"en",(_id,turn)=>turn==="plugin-old");
    o.enabled=true;t.after(()=>o.stop());return {hits,o};
  }
  test("R06-05: evicted file resumes exactly once, cold history skipped, rotation and very long line survive",async t=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),"r06-watch-"));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const {hits,o}=watcher(t);o.sessionsDir=root;
    const name=path.join(root,"rollout-001.jsonl");
    const write=(file,content,mode="a")=>fs.writeFileSync(file,content+"\n",{flag:mode});
    write(name,line("task_complete","prior"));await o.discoverAndTail(true);assert.deepEqual(hits,[]);
    const base=Date.now()/1000;
    for(let k=0;k<3;k++){const tmp=path.join(root,"next-"+k+".jsonl");write(tmp,line("token_count"));fs.utimesSync(tmp,base+1+k,base+1+k)}
    await o.discoverAndTail(false);assert.equal(o.tracked.has(name),false);
    write(name,[line("task_started","external"),line("approval"),line("task_complete","external")].join("\n"));
    fs.utimesSync(name,base+6,base+6);await o.discoverAndTail(false);await o.discoverAndTail(false);
    t.diagnostic(JSON.stringify({afterReturn:hits}));assert.deepEqual(hits.slice(-2),["waiting","complete"]);
    const c=hits.length;write(name,line("approval","replaced"),"w");fs.utimesSync(name,base+7,base+7);
    await o.discoverAndTail(false);assert.equal(hits.length,c+1);
    write(name,[line("task_started","burst"),line("approval","burst"),line("message",null,{text:"长".repeat(106000)}),line("task_complete","burst")].join("\n"));
    fs.utimesSync(name,base+8,base+8);
    for(let n=0;n<5;n++)await o.discoverAndTail(false);
    assert.deepEqual(hits.slice(-2),["waiting","complete"]);
    assert.equal(o.tracked.get(name).offset,fs.statSync(name).size);
    o.stop();assert.equal(o.tracked.size,0);
  });
  test("R06-05: a delayed owned task_started cannot hijack an untagged desktop approval",t=>{
    const {o,hits}=watcher(t),tr={sessionId:"same",eventCount:0,cwd:""};
    o.processLines(tr,[line("task_started","desktop"),line("task_started","plugin-old"),line("approval"),line("task_complete","plugin-old"),line("task_complete","desktop")]);
    assert.deepEqual(hits,["thinking","waiting","complete"]);
  });
  for(const testing of [false,true])test("R06-06: old start after 80 and 180 events cannot take the active slot, test="+testing,t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:20000});const {event,effects,store,active}=botFixture(t,testing);
    event("A","start","thinking");event("B","start","thinking");event("A","done","idle");
    for(let i=1;i<=180;i++){
      event("B","progress","reviewing");
      if(i===80||i===180){
        effects.length=0;
        for(const [phase,state] of [["start","writing"],["progress","writing"],["done","idle"]])event("A",phase,state,{target_path:"A.md"});
        t.diagnostic(JSON.stringify({at:i,actual:active(),effects}));assert.equal(active(),"B");assert.deepEqual(effects,[]);
      }
    }
    event("C","start","reading");assert.equal(active(),"C");event("C","done","idle");
    store.handleEvent({bot_id:"Q",is_test:!testing,task_id:"A",phase:"start",state:"reading"});
    assert.equal((testing?store.getRealSessions():store.getTestSessions()).get("Q").taskId,"A");
    t.mock.timers.tick(1800000);store.sweepExpiredSessions();event("A","start","reading");assert.equal(active(),"A");
  });
  function repairs(t){
    const files=new Map(),stored=new Map();let clock=300;
    const add=(p,body)=>{const f=Object.assign(new TFile(p),{body});f.stat.ctime=++clock;files.set(p,f);return f};
    const adapter={exists:async p=>stored.has(p),read:async p=>stored.get(p),write:async(p,s)=>stored.set(p,s),remove:async p=>stored.delete(p)};
    const app={vault:{adapter,getAbstractFileByPath:p=>files.get(p),read:async f=>f.body,
      modify:async(f,s)=>{f.body=s;},process:async(f,cb)=>{f.body=cb(f.body);return f.body;}}};
    const append=async(f,existing=null,target="demo/B")=>mod.applyYellowCandidate(app,{path:f.path,tier:"confirm"},{kind:"append-link",toTarget:target},[],existing);
    const undo=async(paths=[])=>{let report;const restored=await mod.undoLastRepair(app,null,paths,r=>{report=r});return {restored,report}};
    const history=()=>mod.loadUndoHistoryFromPluginDir(app);
    return {files,stored,app,add,append,undo,history};
  }
  test("R06-07 A/B: immediate undo and exact removal of only the appended link after handwriting",async t=>{
    const b=repairs(t),f=b.add("A.md","原段落");
    await b.append(f);assert.equal((await b.undo()).restored,1);assert.equal(f.body,"原段落");
    await b.append(f);f.body+="手工添加";const r=await b.undo();
    t.diagnostic(JSON.stringify({restored:r.restored,after:f.body}));
    assert.ok(f.body.includes("手工添加"));assert.equal(r.restored,1);assert.equal(f.body,"原段落\n手工添加");
    assert.equal((await b.history()).length,0);
  });
  for(const mode of ["same paragraph","external overwrite","same-name replacement","deleted","renamed","became protected","edit inside process"]) {
    test("R06-07 C/D/E/J: skip and retain "+mode,async t=>{
      const b=repairs(t),f=b.add("a/A.md","原段落");
      await b.append(f);let guards=[];
      if(mode==="same paragraph")f.body=f.body.replace("原段落","原段落手工修改");
      if(mode==="external overwrite")f.body="其他应用写入";
      if(mode==="same-name replacement"){const other=b.add(f.path,f.body);other.stat.ctime=f.stat.ctime}
      if(mode==="deleted")b.files.clear();
      if(mode==="renamed"){b.files.clear();f.path="b/A.md";b.files.set(f.path,f)}
      if(mode==="became protected")guards=["a/"];
      if(mode==="edit inside process")b.app.vault.process=async (file,callback)=>{file.body="new edit";file.body=callback(file.body);return file.body;};
      const before=mode==="edit inside process"?"new edit":b.files.get(f.path)?.body;
      const r=await b.undo(guards);
      assert.equal(r.restored,0);assert.equal(b.files.get(f.path)?.body,before);
      assert.equal((await b.history()).at(-1).entries.length,1);
      assert.equal(r.report.conflicts.length+r.report.unavailable.length,1);
    });
  }
  test("R06-07 F: mixed auto repair restores safe siblings and keeps conflicted entries retryable",async t=>{
    const b=repairs(t),a=b.add("A.md","abc\x07"),x=b.add("X.md","x\x07y");
    const issues=[a,x].map(f=>({path:f.path,tier:"auto",autoFix:{kind:"strip-control-chars"}}));
    const exec=await mod.applyAutoFixes(b.app,{issues},[]);
    assert.equal(exec.fixedCount,2);assert.equal(a.body,"abc");
    x.body="new user text";
    const r=await b.undo();assert.equal(r.restored,1);assert.equal(a.body,"abc\x07");assert.equal(x.body,"new user text");
    assert.deepEqual(r.report.conflicts,["X.md"]);
    assert.deepEqual((await b.history()).at(-1).entries.map(i=>i.path),["X.md"]);
    x.body="xy";assert.equal((await b.undo()).restored,1);assert.equal(x.body,"x\x07y");
  });
  test("R06-07 G/H: separate rounds on one file, serialized snapshot and latest safe edit",async t=>{
    const b=repairs(t),f=b.add("A.md","0");
    const a=await b.append(f);const after1=f.body;
    await b.append(f,a.undoSnapshot,"demo/C");
    assert.equal((await b.history()).length,2);
    assert.equal((await b.undo()).restored,1);assert.equal(f.body,after1);
    assert.equal((await b.undo()).restored,1);assert.equal(f.body,"0");
  });
  test("R06-07 H: durable filesystem identity survives a new TFile after reload and rejects a different file",async t=>{
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"r06-id-")),prior=globalThis.window;
    globalThis.window={require:createRequire(import.meta.url)};
    t.after(()=>{globalThis.window=prior;fs.rmSync(d,{recursive:true,force:true})});
    const b=repairs(t);b.app.vault.adapter.getFullPath=n=>path.join(d,n);
    const f=b.add("A.md","first"),P=path.join(d,"A.md");fs.writeFileSync(P,f.body);
    b.app.vault.process=async (file,cb)=>{const result=cb(fs.readFileSync(P,"utf8"));fs.writeFileSync(P,result);file.body=result;return result};
    await b.append(f);const re=b.add(f.path,f.body);re.stat.ctime=f.stat.ctime;
    assert.equal((await b.undo()).restored,1);assert.equal(re.body,"first");
    await b.append(re);fs.renameSync(P,P+".original");fs.writeFileSync(P,re.body);
    assert.equal((await b.undo()).restored,0);assert.match(fs.readFileSync(P,"utf8"),/demo\/B/);
  });
  test("R06-07 I/J: unverified legacy data never overwrites; user-defined protections hold at apply",async t=>{
    const b=repairs(t),f=b.add("a.md","current");
    b.stored.set(".obsidian/plugins/bigbboy-agent-pulse-ui/last-repair-undo.json",JSON.stringify({createdAt:1,entries:[{path:f.path,beforeContent:"unsafe"}]}));
    assert.equal((await b.undo()).restored,0);assert.equal(f.body,"current");assert.equal((await b.history()).length,1);
    const locked=b.add("项目/12345678-abcd-abcd-abcd-123456789abc/A.md","read-only");
    assert.equal((await mod.applyYellowCandidate(b.app,{path:locked.path,tier:"confirm"},{kind:"append-link",toTarget:"B"},["项目"],null)).ok,false);assert.equal(locked.body,"read-only");
  });
  r07Cases({mod,repairs,botFixture});
  r08Cases({mod,repairs,botFixture});
  r09StateCases(mod,botFixture);
  r09RepairCases({mod,repairs});
}
