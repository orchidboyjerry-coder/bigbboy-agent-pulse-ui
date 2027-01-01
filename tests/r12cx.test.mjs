import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const built = await esbuild.build({
  stdin: {
    contents: ["codexWatcher","codexRuntime","localNotes"].map(name => 'export * from "./src/'+name+'"').join("\n"),
    resolveDir: root, loader: "ts",
  },
  bundle:true, platform:"node", format:"esm", write:false, external:["electron"],
  alias:{obsidian:path.join(root,"tests/fixtures/obsidian-stub.js")},
});
const { CodexSessionWatcher } =
  await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text+"\n//# sourceURL=monitor.bundle.mjs").toString("base64"));

function watcher(t, owner=()=>false) {
  const signals = [];
  let scans = 0;
  const app = {vault:{
    getMarkdownFiles: () => { scans++; return ["A.md", "folder/B.md"].map(path=>({path})); },
    adapter:{getBasePath:()=>"/vault"}
  }};
  const w = new CodexSessionWatcher(app, s=>signals.push(s), ()=>[], ()=>"en", owner, ()=>[]);
  w.enabled = true;
  t.after(()=>w.stop());
  return {w, signals, scans:()=>scans};
}
const line = (type,turn_id,data={})=>JSON.stringify({type:"event_msg",payload:{type,turn_id,...data}});

test("R12 simultaneous JSONL writers all advance, one vault snapshot, no cold replay or duplicate terminal", async t=>{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"pulse12-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const {w, signals, scans}=watcher(t);
  w.sessionsDir=dir;
  const files = Array.from({length:60},(_,i)=>path.join(dir, "f"+i+".jsonl"));
  for (const f of files) fs.writeFileSync(f,line("task_complete","old")+"\n");
  await w.discoverAndTail(true);
  assert.deepEqual(signals,[]);
  for (const [i, f] of files.entries()) {
    const id = "turn"+i;
    fs.appendFileSync(f,[line("task_started",id),line("function_call",id,{name:"exec_command",arguments:"cat A.md"}),line("task_complete",id),""].join("\n"));
  }
  await w.discoverAndTail(false);
  await w.discoverAndTail(false);
  const terminal=signals.filter(s=>s.terminal);
  assert.equal(terminal.length,files.length);
  assert.equal(new Set(terminal.map(s=>s.taskId)).size,files.length);
  assert.equal(w.monitorSnapshot().filter(r=>r.terminal).length,files.length);
  assert.equal(scans(),1);
  assert.ok(signals.every(s=>s.contextLoad===undefined));
  w.configure(false,dir);
  assert.deepEqual(w.monitorSnapshot(),[]);
  w.stop();
});

test("R12 calls and associations are not evidence. Only exact successful structured local reads/writes draw vessels", t=>{
  const {w,signals}=watcher(t,(_t,turn)=>turn==="mine");
  const cursor={sessionId:"thread",cwd:"/vault"};
  const push=(kind,data={},turn="external")=>w.processLines(cursor,[line(kind,turn,data)]);
  push("task_started",{},"mine");
  push("approval",{},"mine");
  assert.equal(signals.length,0);
  push("task_started");
  push("function_call",{name:"read",call_id:"read",arguments:"A.md"});
  assert.ok(signals.at(-1).targets.every(x=>x.mode==="amber" && x.dashed));
  push("exec_command_end",{call_id:"read",exit_code:0,duration:{secs:1,nanos:7000000},parsed_cmd:[
    {type:"read",path:"A.md"},{type:"read",path:"/elsewhere/A.md"},{type:"read",path:"not-found.md"}]});
  assert.deepEqual(signals.at(-1).targets.map(x=>[x.query,x.mode]),[["A.md","read"]]);
  push("function_call_output",{call_id:"read",output:"Exit code: 0"});
  push("patch_apply_end",{call_id:"changed",success:true,changes:{"folder/B.md":{type:"update"}}});
  assert.deepEqual(signals.at(-1).targets.map(x=>[x.query,x.mode]),[["folder/B.md","write"]]);
  push("patch_apply_end",{call_id:"denied",success:false,changes:{"folder/B.md":{type:"update"}}});
  assert.equal(signals.at(-1).state,"error");
  push("agent_message",{message:"Created A.md"});
  assert.equal(signals.at(-1).targets.length,0);
  assert.equal(signals.at(-1).state,"thinking");
  push("token_count",{info:{total_token_usage:{total_tokens:1260},last_token_usage:{input_tokens:30},model_context_window:120}});
  push("approval");
  assert.equal(signals.at(-1).contextLoad,0.25);
  push("task_complete");
  const [r]=w.monitorSnapshot();
  assert.equal(r.terminal,true);
  assert.deepEqual(r.metrics,{tools:3,toolMs:1007,errors:1,tokens:1260,contextTokens:30,contextWindow:120,contextLoad:0.25,approvals:1});
  push("task_started",{},"new");
  assert.equal(w.monitorSnapshot()[0].metrics,undefined);
  assert.equal(signals.at(-1).contextLoad,undefined);
});


test("R18 an unavailable directory keeps the observer stopped; a configured session needs no dispatch association",t=>{
  const seen=[],app={vault:{getMarkdownFiles:()=>[],adapter:{getBasePath:()=>"/notes"}}};
  const watcher=new CodexSessionWatcher(app,s=>seen.push(s),()=>[],()=>"en");
  const previous=globalThis.window; globalThis.window=globalThis;
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),"pulse-session-"));
  t.after(()=>{watcher.stop();globalThis.window=previous;fs.rmSync(folder,{recursive:true,force:true})});
  watcher.configure(true,path.join(folder,"missing"));
  assert.equal(watcher.isAvailable(),false);
  assert.equal(watcher.getStatus().enabled,false);
  watcher.configure(true,folder);
  assert.equal(watcher.isAvailable(),true);
  assert.equal(watcher.getStatus().sessionsDir,folder);
  const track={sessionId:"local-observer",cwd:"",eventCount:0};
  watcher.processLines(track,[line("task_started","turn"),line("task_complete","turn")]);
  assert.deepEqual(seen.map(x=>x.state),["thinking","complete"]);
  assert.equal(seen[1].terminal,true);
  watcher.stop();
});
