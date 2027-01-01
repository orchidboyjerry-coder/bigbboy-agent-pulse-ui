import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";

const historyName=".obsidian/plugins/bigbboy-agent-pulse-ui/last-repair-undo.json";

function physical(t, fixture) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"pulse08-files-"));
  const prior=globalThis.window;
  globalThis.window={require:createRequire(import.meta.url)};
  t.after(()=>{globalThis.window=prior;fs.rmSync(dir,{recursive:true,force:true})});
  const file=p=>path.join(dir,p);
  fixture.app.vault.adapter.getFullPath=file;
  fixture.app.vault.read=async f=>fs.readFileSync(file(f.path),"utf8");
  function add(p,body) {
    fs.writeFileSync(file(p),body);
    return (fixture.add||fixture.make)(p,body);
  }
  function replace(f,body){
    const name=file(f.path),prior=fs.statSync(name);
    fs.writeFileSync(file("_swap.md"),body);
    fs.utimesSync(file("_swap.md"),prior.atime,prior.mtime);
    fs.renameSync(file("_swap.md"),name);
    const after=fs.statSync(name);
    assert.notEqual(after.ino,prior.ino);
    assert.equal(after.size,prior.size);
    assert.ok(Math.abs(after.mtimeMs-prior.mtimeMs)<2);
    // The Obsidian reference and cached mtime do not change.
    assert.equal(fixture.files.get(f.path),f);
  }
  return {add,replace,file};
}

function scanFixture(b) {
  b.app.vault.getMarkdownFiles=()=>[...b.files.values()];
  b.app.vault.cachedRead=b.app.vault.read;
  b.app.metadataCache={
    getFileCache:()=>null, resolvedLinks:{},
    unresolvedLinks:{"A.md":{"old/B":1}},
    getFirstLinkpathDest:s=>s==="B"?b.files.get("B.md"):null,
  };
}

export function r08Cases({mod,repairs,botFixture}) {
  test("R08 repair intersects native tokens and lexical regions and keeps exact undo", async t=>{
    const b=repairs(t),body="🧊 文 [[old/B|A]]\n原样 [[old/B]]\n$$\n[[old/B]]\n$$\n\n>     [[old/B]]";
    const f=b.add("A.md",body);b.add("B.md","one");scanFixture(b);
    b.app.metadataCache.getFileCache=v=>v===f?{links:[{position:{start:{offset:body.indexOf("[[")}},original:"[[old/B|A]]"}]}:null;
    const scan=await mod.scanVaultForRepair(b.app,[]);
    const done=await mod.applyAutoFixes(b.app,scan,[]);
    assert.equal(done.fixedCount,1);assert.equal(f.body,body.replace("[[old/B|","[[B|"));
    assert.equal((await b.undo()).restored,1);assert.equal(f.body,body);
  });

  for(const mode of ["same","removed","replaced","homonym","moved","changed","dirty","wrong","no-longer-broken","raced","locked"]) {
    test("R08 verify the link destination on commit / "+mode,async t=>{
      const b=repairs(t),x=b.add("A.md","正文 [[old/B]]"),y=b.add("B.md","one");scanFixture(b);
      const report=await mod.scanVaultForRepair(b.app,[]);
      if(mode==="removed")b.files.delete(y.path);
      if(mode==="replaced")b.add(y.path,"one");
      if(mode==="homonym")b.add("second/b.md","two");
      if(mode==="moved"){b.files.delete(y.path);y.path="new/C.md";b.files.set(y.path,y)}
      if(mode==="changed")y.body="two";
      if(mode==="dirty")b.app.workspace={getLeavesOfType:()=>[{view:{file:y,getMode:()=>"source",editor:{getValue:()=>"dirty"}}}]};
      if(mode==="wrong")b.app.metadataCache.getFirstLinkpathDest=()=>x;
      if(mode==="no-longer-broken")b.app.metadataCache.unresolvedLinks={};
      if(mode==="raced"){
        const process=b.app.vault.process;
        b.app.vault.process=async(f,cb)=>{b.add("2/B.md","another");return process(f,cb)};
      }
      const r=await mod.applyAutoFixes(b.app,report,mode==="locked"?["A.md"]:[]);
      assert.equal(r.fixedCount,mode==="same"?1:0);
      assert.equal(x.body,mode==="same"?"正文 [[B]]":"正文 [[old/B]]");
      if(mode!=="same")assert.equal((await b.history()).length,0);
    });
  }

  test("R08 validated link target resists real replacement with unmodified TFile",async t=>{
    const b=repairs(t),d=physical(t,b);
    const x=d.add("A.md","正文 [[old/B]]"),y=d.add("B.md","one");
    scanFixture(b);
    const report=await mod.scanVaultForRepair(b.app,[]);
    d.replace(y,"two");
    assert.equal((await mod.applyAutoFixes(b.app,report,[])).fixedCount,0);
    assert.equal(x.body,"正文 [[old/B]]");
  });

  for (const mode of ["read","second-read","write","corrupt","unavailable","malformed","final-write","undo-write"]) {
    test("R08 undo protects earlier committed history / "+mode,async t=>{
      const b=repairs(t),f=b.add("A.md","first"),g=b.add("C.md","second");
      assert.equal((await b.append(f)).ok,true);
      const prior=b.stored.get(historyName),a=b.app.vault.adapter;
      const old={...a};let n=0;
      const fail=()=>{throw Error("test storage unavailable")};
      if(mode==="read")a.read=fail;
      if(mode==="second-read")a.read=async p=>++n===2?fail():old.read(p);
      if(mode==="unavailable")a.exists=fail;
      if(mode==="write"||mode==="undo-write")a.write=fail;
      if(mode==="corrupt")b.stored.set(historyName,"{bad");
      if(mode==="malformed")b.stored.set(historyName,'{"history":[{"createdAt":1,"entries":[{"path":"x"}]}]}');
      if(mode==="final-write")a.write=async(p,v)=>++n===2?fail():old.write(p,v);
      const before=b.stored.get(historyName);
      if(mode==="undo-write"){
        const undo=await b.undo();
        assert.equal(undo.report.historyError,"undoPending");assert.equal(f.body,"first");
        assert.equal(b.stored.get(historyName),prior);return;
      }
      const r=await b.append(g);
      assert.equal(r.ok,false);
      assert.equal(r.historyError,mode==="write"?"undoWrite":mode==="corrupt"||mode==="malformed"?"undoDamaged":mode==="final-write"?"undoPending":"undoRead");
      if(mode!=="final-write"){
        assert.equal(g.body,"second");assert.equal(b.stored.get(historyName),before);
      }
      Object.assign(a,old);
      if(mode==="corrupt"||mode==="malformed")b.stored.set(historyName,prior);
      const reloaded={...b.app};
      const history=await mod.loadUndoHistoryFromPluginDir(reloaded);
      assert.equal(history[0].entries[0].path,"A.md");
      if(mode==="final-write"){
        assert.match(g.body,/demo\/B/);
        assert.equal(history.length,2);assert.equal(await mod.undoLastRepair(reloaded,null),1);
        assert.equal(g.body,"second");
      }
      assert.equal(await mod.undoLastRepair(reloaded,null),1);
      assert.equal(f.body,"first");
    });
  }

  test("R08 physical undo record survives a fresh app, preserves handwriting and rejects a reused path",async t=>{
    const b=repairs(t),d=physical(t,b);
    const f=d.add("A.md","原文");
    fs.mkdirSync(path.dirname(d.file(historyName)),{recursive:true});
    Object.assign(b.app.vault.adapter,{
      exists:async p=>fs.existsSync(d.file(p)),read:async p=>fs.readFileSync(d.file(p),"utf8"),
      rename:async(a,b)=>fs.renameSync(d.file(a),d.file(b)),write:async(p,s)=>fs.writeFileSync(d.file(p),s),
    });
    b.app.vault.process=async (v,cb)=>{const next=cb(await b.app.vault.read(v));fs.writeFileSync(d.file(v.path),next);return next};
    assert.ok((await b.append(f)).ok);
    const fresh=b.add("A.md","");
    fs.appendFileSync(d.file(f.path),"手写");
    assert.equal(await mod.undoLastRepair({...b.app},null),1);
    assert.equal(await b.app.vault.read(fresh),"原文\n手写");
    assert.ok((await b.append(fresh)).ok);
    const original=await b.app.vault.read(fresh);d.replace(fresh,original);
    assert.equal(await mod.undoLastRepair({...b.app},null),0);
    assert.equal(await b.app.vault.read(fresh),original);
    t.diagnostic(JSON.stringify({committed:true,rounds:(await b.history()).length,fileCount:fs.readdirSync(path.dirname(d.file(historyName))).length}));
  });
  test("R08 ordered desktop events across file rotation, threads, aliases and delayed tool outputs",()=>{
    const hits=[], eye=new mod.CodexJellyfishRenderer();
    const w=new mod.CodexSessionWatcher({vault:{getMarkdownFiles:()=>[],adapter:{getBasePath:()=>"/vault"}}},
      s=>{eye.ingestSignal(s);hits.push([s.threadId,s.taskId,s.state])},()=>[],()=>"en",(_id,turn)=>turn==="plugin",id=>[id+".md"]);
    function push(type,id,sec,more={},thread="T") {
      const frame={type:"event_msg",timestamp:new Date(1798552500000+sec*1000).toISOString(),payload:{type,turn_id:id,...more}};
      w.processLines({sessionId:thread,cwd:"",eventCount:0},[JSON.stringify(frame)]);
    }
    push("task_started","A",1);
    push("function_call","A",2,{call_id:"tool.A",name:"read"});
    push("task_started","B",3);
    const n=hits.length;
    push("function_call","A",2,{call_id:"late.A",name:"write"});
    push("function_call_output",undefined,4,{call_id:"tool.A",output:"exit code: 1"});
    push("function_call_output",undefined,5,{call_id:"late.A",output:"exit code: 1"});
    push("turn_aborted","A",6);
    assert.equal(hits.length,n);assert.equal(eye.state,"thinking");
    push("function_call","B",2,{name:"read"});
    assert.deepEqual(hits.at(-1),["T","desktop:B","reading"]);
    push("task_complete","B",7);
    const done=hits.length;
    for (const type of ["turn_aborted","turn_failed","task_started"])push(type,"A",2);
    push("task_started","unknown-old",1);
    assert.equal(hits.length,done);assert.equal(eye.state,"complete");
    push("task_started","C",10);push("task_started","D",20,{},"other");
    assert.equal(eye.targets.size,2);
    push("turn_failed","D",21,{},"other");push("task_started","plugin",10);
    push("approval",undefined,11);push("turn_aborted","C",12);
    assert.deepEqual(hits.slice(-3).map(h=>h[2]),["error","waiting","cancelled"]);
    assert.deepEqual(hits.at(-1),["T","desktop:C","cancelled"]);
    w.stop();assert.equal(w.heads.size,0);
  });

  for (const testing of [false,true]) test("R08 bounded retirement spill, real ordering and expiry / "+testing,t=>{
    const {store,event,active,effects}=botFixture(t,testing);
    const start=Date.UTC(2026,9,3);
    t.mock.timers.enable({apis:["Date"],now:start});
    event("A","start","thinking");event("A","done","idle");
    const timed = {started_at:start};
    const samples=[];
    for(let i=1;i<=9000;i++){
      event("x"+i,"start","reading");event("x"+i,"done","idle");
      if([511,512,513,2049,4096].includes(i)){
        const current="current"+i;
        event(current,"start","thinking");effects.length=0;
        for(const phase of ["start","progress","done"])event("A",phase,phase==="done"?"idle":"reading");
        assert.equal(active(),current);assert.deepEqual(effects,[]);
        event("new"+i,"start","writing");assert.equal(active(),"new"+i);
        event("new"+i,"done","idle");samples.push(i);
      }
    }
    const log=store.retired[+testing];
    assert.equal(log.recent.size,512);assert.equal(log.spill.size,8192);
    const other=store.retired[+!testing];assert.equal(other.recent.size,0);assert.equal(other.spill,undefined);
    t.mock.timers.tick(1000);event("B","start","thinking",{started_at:start+1000});
    event("A","start","writing",timed);assert.equal(active(),"B");
    event("A","start","writing",{timestamp:new Date(start).toISOString()});assert.equal(active(),"B");
    event(undefined,"progress","reading");assert.equal(active(),"B");
    event("C","start","writing",{started_at:start+1500});assert.equal(active(),"C");
    t.mock.timers.tick(300001);store.sweepExpiredSessions();
    assert.equal(log.recent.size,0);assert.equal(log.spill,undefined);
    event("A","start","writing");assert.equal(active(),"A");
    t.diagnostic(JSON.stringify({testing,samples,released:true}));
  });
}
