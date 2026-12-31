import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";

function scanHost(b) {
  const vault=b.app.vault;
  vault.getMarkdownFiles=()=>[...b.files.values()];
  vault.cachedRead=vault.read;
  b.app.metadataCache={resolvedLinks:{},unresolvedLinks:{},getFileCache:()=>null};
}

export function r09RepairCases({mod, repairs}) {
  for (const indexed of [false,true]) test("R09 preserve code and raw HTML while repairing prose / "+indexed,async t=>{
    const b=repairs(t);
    const examples=["\\\\`[[old/B]]`","`tail\\` then `[[old/B]]`","<TeXtArEa cols=20>\n[[old/B]]\n</textarea>",
      '<script type="text/plain">\n[[old/B]]\n</script>',"<style>\n/* [[old/B]] */\n</STYLE>"];
    const body=["正文 [[old/B]]",...examples,"后文 [[old/B]]"].join("\n\n");
    const f=b.add("A.md",body);b.add("B.md","目标");scanHost(b);
    b.app.metadataCache.unresolvedLinks={"A.md":{"old/B":2}};
    if(indexed)b.app.metadataCache.getFileCache=file=>file===f?{links:[body.indexOf("[["),body.lastIndexOf("[[")].map(offset=>
      ({original:"[[old/B]]",position:{start:{offset}}}))}:null;
    const report=await mod.scanVaultForRepair(b.app,[]);
    assert.equal((await mod.applyAutoFixes(b.app,report,[])).fixedCount,1);
    assert.equal(f.body,["正文 [[B]]",...examples,"后文 [[B]]"].join("\n\n"));
    assert.equal((await b.undo()).restored,1);assert.equal(f.body,body);
  });

  for(const change of ["stable","before","during","deleted","event"])test("R09 tag authority is current at commit / "+change,async t=>{
    const b=repairs(t), a=b.add("A.md","#tag"),other=b.add("B.md","#Tag #Tag #Tag");scanHost(b);
    const {vault,metadataCache:cache}=b.app,refs=new Set();
    cache.getFileCache=f=>({tags:[...f.body.matchAll(/#\w+/g)].map(x=>({tag:x[0],position:{start:{offset:x.index}}}))});
    if(change==="event")for(const host of [vault,cache]){
      host.on=(event,callback)=>{const ref={event,callback};refs.add(ref);return ref};
      host.offref=ref=>refs.delete(ref);
    }
    const report=await mod.scanVaultForRepair(b.app,[]);
    assert.ok(report.issues.some(x=>x.code==="mixed-case-tag"));
    let unrelated=0;
    const read=vault.read,process=vault.process;
    vault.read=vault.cachedRead=f=>{if(f===other)unrelated++;return read(f)};
    const mutate=()=>{other.body="#tag #tag #tag"};
    if(change==="before")mutate();
    if(change==="deleted")b.files.delete(other.path);
    if(change==="during"||change==="event")vault.process=(f,cb)=>{
      mutate();for(const ref of refs)if(ref.event==="changed")ref.callback(other);
      return process(f,cb);
    };
    const result=await mod.applyAutoFixes(b.app,report,[]);
    assert.equal(result.fixedCount,change==="stable"?1:0);
    assert.equal(a.body,change==="stable"?"#Tag":"#tag");
    assert.equal(refs.size,0);assert.equal(unrelated,0);
  });

  test("R09 adapter-only undo survives a failed history update and identical new handwriting",async t=>{
    const b=repairs(t),a=b.add("A.md","甲"),c=b.add("C.md","丙");
    await b.append(a);await b.append(c);
    const {adapter}=b.app.vault,write=adapter.write,old=c.body;
    adapter.write=async()=>{throw Error("offline")};
    assert.equal((await b.undo()).report.historyError,"undoPending");
    assert.equal(c.body,"丙");adapter.write=write;c.body=old+"手写";
    assert.equal(await mod.undoLastRepair({...b.app},null),1);
    assert.equal(c.body,old+"手写");assert.equal(a.body,"甲");
  });

  for(const failure of ["none","before","after","after+manual","partial"])test("R09 custom directory and interrupted physical undo / "+failure,async t=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"bbp-undo-"));
    const previous=globalThis.window,req=createRequire(import.meta.url);
    t.after(()=>{globalThis.window=previous;fs.rmSync(dir,{recursive:true,force:true})});
    let failAt=0;
    const promises=new Proxy(fs.promises,{get(o,k){
      if(k!=="rename")return o[k];
      return async (...args)=>{if(failAt>0&&--failAt===0)throw Error("rename refused");return o.rename(...args)};
    }});
    globalThis.window={require:key=>key==="node:fs"?{statSync:fs.statSync,promises}:req(key)};
    const b=repairs(t),v=b.app.vault,p=name=>path.join(dir,name),conf=".my-config";
    const plugin=conf+"/plugins/bigbboy-agent-pulse-ui";
    fs.mkdirSync(p(plugin),{recursive:true});v.configDir=conf;
    const add=(file,body)=>{fs.writeFileSync(p(file),body);return b.add(file,body)};
    const a=add("A.md","甲"),c=add("C.md","丙"), x=add("X.md","x\x07y");
    const read=f=>fs.readFileSync(p(f.path),"utf8");
    v.read=async f=>read(f);
    v.process=async(f,cb)=>{const next=cb(read(f));fs.writeFileSync(p(f.path),next);return next};
    Object.assign(v.adapter,{getFullPath:p,rename:async(a,b)=>fs.renameSync(p(a),p(b)),exists:async f=>fs.existsSync(p(f)),
      read:async f=>fs.readFileSync(p(f),"utf8"),write:async(f,text)=>fs.writeFileSync(p(f),text)});
    assert.ok((await b.append(a)).ok);
    if(failure==="partial") {
      fs.writeFileSync(p(c.path),"丙\x07");
      const issues=[c,x].map(f=>({path:f.path,tier:"auto",autoFix:{kind:"strip-control-chars"}}));
      assert.equal((await mod.applyAutoFixes(b.app,{issues},[])).fixedCount,2);
      fs.writeFileSync(p(x.path),"conflict");
    } else assert.ok((await b.append(c)).ok);
    assert.ok(!fs.existsSync(p(".obsidian")));
    const appended=read(c),original=failure==="partial"?"丙\x07":"丙";
    failAt=failure==="none"?0:failure==="before"?1:2;
    const first=await b.undo();
    if(failure==="before"){
      assert.equal(first.report.historyError,"undoWrite");assert.equal(read(c),appended);
    }else {
      assert.equal(first.restored,1);assert.equal(read(c),original);
      assert.equal(first.report.historyError,failure==="none"?undefined:"undoPending");
    }
    if(failure==="after+manual")fs.writeFileSync(p(c.path),appended+"手写");
    const fresh={...b.app,vault:{...v,adapter:{...v.adapter}}};
    for(const f of [a,c,x])b.add(f.path,read(f));
    const undo=()=>mod.undoLastRepair(fresh,null);
    if(failure==="before")assert.equal(await undo(),1);
    if(failure==="partial"){
      assert.deepEqual((await mod.loadUndoHistoryFromPluginDir(fresh)).at(-1).entries.map(e=>e.path),["X.md"]);
      fs.writeFileSync(p(x.path),"xy");assert.equal(await undo(),1);assert.equal(read(x),"x\x07y");
    }
    assert.equal(await undo(),1);assert.equal(read(a),"甲");
    assert.equal(read(c),failure==="after+manual"?appended+"手写":original);
    assert.equal(await undo(),0);
    assert.deepEqual(fs.readdirSync(p(plugin)),["last-repair-undo.json"]);
  });
}
