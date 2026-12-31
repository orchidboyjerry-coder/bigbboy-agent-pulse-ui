import test from "node:test";
import assert from "node:assert/strict";

export function r09StateCases(m,botFixture) {
  for(const kind of ["offline","disconnected"])test("R09 stale "+kind+" does not erase the next task", t=>{
    const {event,active,store,effects} = botFixture(t);
    const now=Date.now(), iso=d=>new Date(now+d).toISOString();
    event("B","start","writing",{started_at:iso(0)});
    const n=effects.length;
    event(undefined,"progress",kind,{timestamp:iso(-5000)});
    event(undefined,"progress",kind,{started_at:iso(-5000),timestamp:iso(-5000)});
    assert.equal(active(),"B");
    assert.deepEqual([...store.getOfflineBotIds()],[]);
    assert.equal(effects.length,n);
    event(undefined,"progress",kind,{timestamp:iso(1)});
    assert.ok(store.getOfflineBotIds().has("Q"));
    assert.equal(active(),undefined);
  });
  test("R09 registry never counts local edits, test or replay slots as connected agents",t=>{
    const {event,store}=botFixture(t);
    const manager=Object.assign(Object.create(m.NativeGraphOverlayManager.prototype),{store});
    event("test","start","writing",{is_test:true});
    event("human","start","writing",{is_local_edit:true});
    assert.equal(manager.getLiveAgentCount(),0);
    event("external","start","reading");
    store.beginReplaySlots();
    assert.equal(store.getActiveSessions().size,0);
    assert.equal(manager.getLiveAgentCount(),1);
    store.endReplaySlots();
  });
  for(const method of ["function_call_output","custom_tool_call_output"])test("R09 evicted "+method+" cannot borrow a new turn",()=>{
    const hits=[];
    const w=new m.CodexSessionWatcher({vault:{getMarkdownFiles:()=>[],adapter:{getBasePath:()=>"/vault"}}},
      sig=>hits.push(sig.state),()=>[],()=>"en",()=>false,()=>["A.md"]);
    const tr={sessionId:"T",cwd:"",eventCount:0};
    const push=(type,turn_id,call_id)=>w.processLines(tr,[JSON.stringify({type:"event_msg",
      payload:{type,turn_id,call_id,name:"read",output:"exit code: 1"}})]);
    push("task_started","A");push("function_call","A","old");
    push("task_started","B");
    for(let i=0;i<100;i++)push("function_call","B","now"+i);
    const count=hits.length;
    push(method,undefined,"old");push(method,undefined,"old");
    assert.equal(hits.length,count);
    push(method,undefined,"now99");assert.equal(hits.at(-1),"error");
  });
  test("R09 scanner reads share revisions without mixing vaults or reusing failed requests",async()=>{
    const file=new m.TFile("a.md");file.stat={mtime:1,size:10};
    let reads=0,fail=false;
    const app={vault:{cachedRead:async()=>{reads++;if(fail)throw Error("offline");return "a"+reads}}};
    const get=()=>m.observeNote(app,file);
    assert.deepEqual(await Promise.all([get(),get(),get()]),["a1","a1","a1"]);
    assert.equal(await m.observeNote({vault:{cachedRead:async()=>"other"}},file),"other");
    assert.equal(await get(),"a1"); m.invalidateObservation(app,file);
    assert.equal(await get(),"a2"); file.stat.mtime=2; assert.equal(await get(),"a3");
    const pending=get();m.invalidateObservation(app,file);await pending;
    const stale=get();m.invalidateObservation(app,file);await assert.rejects(stale,/expired/);
    fail=true;await assert.rejects(get(),/offline/);fail=false;assert.equal(await get(),"a6");
  });
  test("R09 folder invalidation discards in-flight reads and permits a fresh scan",async()=>{
    const file=new m.TFile("folder/note.md");
    let calls=0;
    const app={vault:{cachedRead:async()=>"revision-"+(++calls)}};
    const first=m.observeNote(app,file);
    m.invalidateObservation(app);
    const next=m.observeNote(app,file);
    await assert.rejects(first,/expired/);
    assert.equal(await next,"revision-2");
    assert.equal(await m.observeNote(app,file),"revision-2");
    assert.equal(calls,2);
  });
  test("R09 only the dedicated Codex watcher reads session files, agent attribution remains live",async()=>{
    const phase=new m.Phase1Runtime({vault:{}},{getSettings:()=>({phase1Preset:"minimal"}),wake(){}});
    const w=phase.agents,seen=[];
    w.listFiles=async a=>{seen.push(a);return []};
    w.dirsFor=a=>[a];
    phase.configureWatchers();
    await w.scan();
    assert.equal(w.timer,null);assert.deepEqual(seen,[]);
    w.cfg.enabled.claude=true;
    await w.scan();
    assert.deepEqual(seen,["claude"]);
    phase.noteCodexSignal({state:"reading",targets:[{query:"p.md",mode:"read"}]});
    assert.equal(w.getActiveAgent().agent,"codex");
    assert.deepEqual(w.getActiveAgent().paths,["p.md"]);
  });
  test("R09 non-Codex signals keep their label and do not feed Codex handoffs",()=>{
    const pulses=[],signals=[];
    const manager=Object.assign(Object.create(m.NativeGraphOverlayManager.prototype),{
      store:{resolveVaultPath:p=>p}, physicalFeedback:{trigger(){}},
      relayTracker:{recordCodexTouch(){pulses.push("touch")}},
      overlays:new Map([["main",{ingestCodexSignal:s=>signals.push(s)}]])
    });
    const phase=new m.Phase1Runtime({vault:{}},{getSettings:()=>({}),wake(){}});
    const sources=[];
    phase.setAgentSignalSink(s=>{sources.push(s.observerName);manager.handleCodexSignal(s,true)});
    phase.onAgentSignal({state:"reading",targets:[{query:"a.md",mode:"read"}]},"claude");
    assert.deepEqual(sources,["Claude Code"]);assert.deepEqual(signals,[]);assert.deepEqual(pulses,[]);
    manager.handleCodexSignal({state:"reading",targets:[{query:"a.md",mode:"read"}]});
    assert.deepEqual(pulses,["touch"]);assert.equal(signals.length,1);
  });
}
