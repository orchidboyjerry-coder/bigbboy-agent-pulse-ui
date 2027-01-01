import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { build } from "esbuild";

const loaded=await build({
  stdin:{contents:['hostDiscovery','hostRuntime','hostI18n','codexWatcher','types','pulseKernel'].map(f=>'export * from "./src/'+f+'"').join('\n'),
    resolveDir:process.cwd()},
  bundle:true,platform:"node",format:"esm",write:false,external:["electron"],
  alias:{obsidian:path.resolve("tests/fixtures/obsidian-stub.js")}
});
const m=await import("data:text/javascript;base64,"+Buffer.from(loaded.outputFiles[0].contents).toString("base64"));
const labels=["chatgpt","claude","grok","codex","claude-code","cursor","gemini-cli","windsurf","aider","opencode","copilot"];

test("ADD1D product adapters resolve per-platform roots, directory and online evidence remain separate",()=>{
  const home=path.join(os.tmpdir(),"isolated-profile");
  const roots=m.hostRoots(home,{});
  for(const system of ["win32","darwin","linux"]){
    const list=m.catalog(system);
    assert.deepEqual(list.map(x=>x.id),labels);
    assert.equal(list.filter(x=>x.role==="brain").length,3);
    for(const [id,folder] of [["codex",".codex/sessions"],["claude-code",".claude/projects"],["cursor",".cursor/projects"],["gemini-cli",".gemini/tmp"]]){
      const a=list.find(x=>x.id===id);
      assert.equal(m.resolveRoot(a.session,roots),path.join(home,folder));
    }
    assert.ok(list.every(x=>x.files.length&&x.process.length));
  }
  const packaged = "C:/Program Files/WindowsApps/OpenAI.Codex_1_x64__sample/app/ChatGPT.exe";
  const owner = file => m.plan("openai-owner",["ChatGPT",file]);
  assert.equal(owner(packaged),"codex");
  assert.equal(owner(packaged.replace("OpenAI.Codex_", "OpenAI.ChatGPT-Desktop_")),"chatgpt");
  assert.equal(owner(""),"");
  assert.deepEqual(m.catalog("win32").filter(a=>a.packages.includes("OpenAI.Codex")).map(a=>a.role),["hand"]);
  assert.deepEqual(m.plan("host-facts",[true,true,false,true,false,false,false]),[false,"missing"]);
  assert.deepEqual(m.plan("host-facts",[true,false,true,false,false,false,false]),[true,"offline"]);
  assert.deepEqual(m.plan("host-facts",[true,false,true,false,false,false,true]),[true,"searching"]);
  const custom=path.join(home,"custom");
  assert.equal(m.resolveRoot("codexHome/sessions",m.hostRoots(home,{CODEX_HOME:custom})),path.join(custom,"sessions"));
});

test("ADD1D overrides need positive evidence, stop on disable and never create or change files",async t=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bbp-discovery-"));
  const empty=path.join(temp,"empty"), sessions=path.join(temp,"sessions"), desktop=path.join(temp,"ChatGPT");
  [empty,sessions,desktop].forEach(d=>fs.mkdirSync(d));
  const source=path.join(sessions,"rollout-local.jsonl");
  const cwd=path.join(temp,"Notebooks","Moon");
  const record=JSON.stringify({type:"session_meta",payload:{cwd}})+"\n";
  fs.writeFileSync(source,record);fs.writeFileSync(path.join(empty,"settings.json"),"{}");
  const bin=process.platform==="win32"?"ChatGPT.exe":"chatgpt";
  let image=path.join(desktop,bin);
  if(process.platform==="darwin"){image=path.join(desktop,"Contents","MacOS","ChatGPT");fs.mkdirSync(path.dirname(image),{recursive:true})}
  fs.writeFileSync(image,"synthetic product marker");
  const app={vault:{getMarkdownFiles:()=>[{path:"Moon.md",basename:"Moon"}],adapter:{getBasePath:()=>temp}}};
  const defaults={...m.DEFAULT_SETTINGS,hosts:Object.fromEntries(labels.map(id=>[id,{enabled:false}]))};
  const seen=[], watcher=new m.CodexSessionWatcher(app,s=>seen.push(s),()=>[],()=>"en");
  const host=new m.HostRuntime(app,()=>defaults,watcher,s=>seen.push(s),()=>{});
  t.after(()=>{host.stop();fs.rmSync(temp,{recursive:true,force:true})});
  const target=id=>host.list().find(h=>h.id===id);
  defaults.hosts.codex={directory:sessions};defaults.hosts.chatgpt={directory:desktop};
  await host.refresh(true);
  assert.equal(target("codex").project,"Moon.md");
  assert.equal(target("codex").detected,true);assert.equal(target("chatgpt").status,"offline");
  assert.equal(host.watching(),true);assert.equal(watcher.getStatus().sessionsDir,sessions);
  assert.deepEqual(seen,[]);
  defaults.hosts.codex={directory:empty};await host.refresh(true);
  assert.equal(target("codex").status,"missing");assert.equal(watcher.isAvailable(),false);
  assert.equal(target("chatgpt").status,"offline");
  defaults.hosts.chatgpt={enabled:false,directory:desktop};await host.refresh(true);
  assert.ok(!host.list().some(h=>h.detected));assert.equal(target("chatgpt").status,"disabled");
  assert.equal(fs.readFileSync(source,"utf8"),record);
  assert.deepEqual(fs.readdirSync(empty),["settings.json"]);
  assert.deepEqual(fs.readdirSync(sessions),["rollout-local.jsonl"]);
});

test("ADD1D observer names, settings and states have eight aligned locales",()=>{
  for(const [k,row] of Object.entries(m.hostLabels)){
    assert.equal(row.length,8,k);assert.ok(row.every(x=>x.trim().length>0));
  }
  assert.deepEqual(m.DEFAULT_SETTINGS.hosts,{});
  assert.equal(m.DEFAULT_SETTINGS.dockSide,"left");
  assert.equal(m.DEFAULT_SETTINGS.eventsEnabled,false);
});

test("Grok Bot desktop uses independent install and data paths and displays only current names",async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"pulse-grok-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const adapter=m.catalog("win32").find(d=>d.id==="grok");
  assert.ok(adapter.process.includes("Grok Bot"));
  assert.ok(adapter.files.includes("local/Programs/Grok Bot/Grok Bot.exe"));
  const store=path.join(root,"sand-client-persistence");
  fs.mkdirSync(store);
  const key = (id,suffix) => JSON.stringify("sand.client.slice.account."+id+"."+suffix)+"\n";
  const frame = (file,account,rows) => fs.writeFileSync(file,key(account,"roster.last-roster")+JSON.stringify({schemaVersion:4,value:{rows}}));
  const selected=path.join(store,"a".repeat(52)+".kblob");
  const other=path.join(store,"b".repeat(52)+".kblob");
  const excluded=path.join(store,"c".repeat(52)+".kblob");
  const item=(id,name,overrides={})=>({id,name,isGroup:false,botType:"assistant",...overrides});
  const mounted=path.join(root,"desktop-mount.json");
  fs.writeFileSync(mounted, JSON.stringify({agentId:"primary"}));
  const display=[item("secondary","🔎 Proof"),item("hidden","retired",{isRemovedFromSidebar:true}),
    item("room","Team Chat",{isGroup:true}),item("primary","🌿 Garden",{lastEntry:{body:"not part of the roster"}})];
  frame(selected,"one",display);
  frame(other,"two",[item("elsewhere","Not selected")]);
  fs.writeFileSync(excluded,key("one","transcript.replicas.example")+JSON.stringify({schemaVersion:4,value:{rows:display}}));
  const catalog=new m.HostDiscovery({vault:{getMarkdownFiles:()=>[]}});
  const prefs=Object.fromEntries(labels.map(id=>[id,{enabled:false}]));
  prefs.grok={directory:root};
  const get=async()=>{
    let found;
    await catalog.scan(prefs,s=>{if(s.id==="grok")found=s});
    return found;
  };
  const snap=await get();
  assert.equal(snap.name,"Grok Bot");
  assert.equal(snap.status,"offline");
  assert.deepEqual(snap.bots,["🌿 Garden","🔎 Proof"]);
  assert.equal(JSON.stringify(snap).includes("not part of the roster"),false);
  frame(selected,"one",[item("primary","New name")]);
  assert.deepEqual((await get()).bots,["New name"]);
  fs.writeFileSync(mounted,JSON.stringify({agentId:"not-listed"}));
  assert.equal((await get()).bots,null);
  prefs.grok={enabled:false};
  assert.equal((await get()).bots,undefined);
  catalog.stop();
});
