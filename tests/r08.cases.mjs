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

export function r08Cases({mod,panelVault,repairs,answer,botFixture}) {
  for (const mode of ["ok","loading","visible","draft","wire","editor","changed","renamed"]) {
    test("R08 compare owns version through submission / "+mode,async t=>{
      const a=panelVault(t),d=physical(t,a);
      const x=d.add("X.md","one"),y=d.add("Y.md","shown-version");
      if (mode==="editor") a.app.workspace.getLeavesOfType=()=>[{view:{file:y,getMode:()=>"source",editor:{getValue:()=>"unsaved-note"}}}];
      a.ui.pair("compare",[x,y]);
      if (mode==="loading") d.replace(y,"other-version");
      await a.settle();
      if (mode!=="loading") assert.ok(a.elements.some(e=>e.text===(mode==="editor"?"unsaved-note":"shown-version")));
      if (mode==="visible") d.replace(y,"other-version");
      if (mode==="changed") fs.writeFileSync(d.file(y.path),"other-version");
      if (mode==="renamed") {
        fs.renameSync(d.file(y.path),d.file("Z.md"));a.rename(y,"Z.md");
        d.add("Y.md","other-version");
      }
      if(a.elements.some(e=>e.cls.includes("mod-cta"))) {a.click("mod-cta");await a.settle()}
      if(mode==="draft")d.replace(y,"other-version");
      if(mode==="wire"){
        const orig=a.v.wire.request;
        a.v.wire.request=async(method,args)=>{
          const r=await orig(method,args);
          if(method==="thread/start")d.replace(y,"other-version");
          return r;
        };
      }
      if(a.elements.some(e=>e.cls.includes("t1p-cx-send"))){
        if(["ok","editor","renamed"].includes(mode)){await a.click("t1p-preview-toggle");await a.settle()}
        await a.click("t1p-cx-send");await a.settle();
      }
      assert.equal(a.sent().length,["ok","editor","renamed"].includes(mode)?1:0);
      assert.doesNotMatch(a.sent().join(""),/other-version/);
      if(a.sent().length)assert.ok(a.sent()[0].includes(mode==="editor"?"unsaved-note":"shown-version"));
    });
  }

  for (const mode of ["ok","start","middle","end","visible","index"]) {
    test("R08 async route retains path identity with stale host stat / "+mode,async t=>{
      const a=panelVault(t),d=physical(t,a);
      const x=d.add("A.md","first"),y=d.add("R.md","final"),m=d.add("M.md","old-1");
      const links={"A.md":{"M.md":1},"M.md":{"R.md":1}};
      for(let i=0;i<2050;i++)links["A.md"][a.make("u"+i+".md","filler").path]=1;
      a.app.metadataCache={resolvedLinks:links};
      a.ui.pair("route",[x,y]);
      if(["start","middle","end"].includes(mode))d.replace(({start:x,middle:m,end:y})[mode],"new-2");
      if (mode==="index")delete links["M.md"]["R.md"];
      await new Promise(r=>setTimeout(r,25));await a.settle();
      if(mode==="visible")d.replace(m,"new-2");
      const box=a.elements.filter(e=>e.tag==="input")[1];
      if(box){box.checked=true;box.onchange();a.click("mod-cta");await a.settle()}
      if(a.elements.some(e=>e.cls.includes("t1p-cx-send"))){await a.click("t1p-cx-send");await a.settle()}
      assert.doesNotMatch(a.sent().join(""),/new-2/);
      assert.equal(a.sent().length,mode==="ok"?1:0);
      if(mode==="ok")assert.match(a.sent()[0],/old-1/);
    });
  }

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

  for(const [n,end,tail="[#1]"] of [[95,"📦","[1]"],[94,"📦"],[95,"📦"],[96,"📦"],[95,"e\u0301"],[92,"👩🏽‍💻"],[95,"🇨🇳"]]){
    test("R08 complete source title and artifact creation / "+n+" "+end+tail,async t=>{
      const a=panelVault(t),source=a.make("标"+"x".repeat(n-1)+end+tail+".MD","proof-7");
      a.app.fileManager={getNewFileParent:()=>({path:"/"})};let births=0;
      a.ui.graph={created:()=>births++,highlight(){},protectedPaths:()=>[]};
      a.app.vault.getAllFolders=()=>[];
      a.app.vault.create=async(p,body)=>{assert.ok(!a.files.has(p));return a.make(p,body)};
      a.ui.compose([source],true);await a.settle();a.click("t1p-cx-send");await a.settle();
      const task=a.ui.tasks.rows[0],text="复核 【S1:L1|proof-7】";
      a.v.final(task,"completed",answer(text));a.click("t1p-artifact-action");await a.settle();
      const field=a.elements.find(e=>e.cls==="t1p-result-name"),button=a.elements.find(e=>e.cls.includes("t1p-result-create"));
      assert.ok(field.value.isWellFormed());assert.equal(button.disabled,false);
      const stem=field.value.split(" · ")[0];
      assert.equal(stem,"标"+"x".repeat(n-1)+(n+end.length<=96?end:""));
      const full=field.value;
      field.value="invalid\ud83d";field.oninput();assert.equal(button.disabled,true);
      field.value=full;field.oninput();const shown=a.elements.find(e=>e.cls.includes("result-preview")).text;
      button.click();await a.settle();
      const file=a.files.get(full+".md");
      assert.equal(file.body,shown);assert.ok(file.body.includes(text));
      if(tail.includes("#")) {
        assert.ok(file.body.includes("` "+source.path+" `"));
        assert.ok(!file.body.includes("%23")&&!file.body.includes("](" + encodeURIComponent(source.path)));
      } else assert.ok(file.body.includes("](" + encodeURIComponent(source.path)+")"));
      assert.equal(task.artifact.path,file.path);
      assert.equal(births,1);assert.equal(a.sent().length,1);
    });
  }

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
