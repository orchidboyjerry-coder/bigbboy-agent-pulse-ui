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
    contents: ["codexWatcher","codexTasks","codexView","codexRuntime","localNotes"].map(name => 'export * from "./src/'+name+'"').join("\n"),
    resolveDir: root, loader: "ts",
  },
  bundle:true, platform:"node", format:"esm", write:false, external:["electron"],
  alias:{obsidian:path.join(root,"tests/fixtures/obsidian-stub.js")},
});
const { CodexSessionWatcher, CodexTasks, CodexUI, actionId, describeMetrics, quotaWindows, fileKey, previewOrderedAppend } =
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

test("R12 turn-bound App Server monitoring with no extra model calls, no duplicate tools or raw changes retained", async t=>{
  const calls=[], signals=[], rows=[], io=[], replies=[];
  let receive;
  let approval;
  const wire={
    async request(method){
      calls.push(method);
      if(method==="account/read") return {account:{type:"chatgpt",planType:"pro"}, userId:"fixture"};
      if(method==="account/rateLimits/read")return {ordinaryUsageAllowed:true,accountId:"space",rateLimits:{primary:{usedPercent:0,windowDurationMins:300}}};
      if(method==="thread/start")return {thread:{id:"th",status:{type:"idle"}},sandbox:{type:"readOnly",networkAccess:false},modelProvider:"openai",approvalPolicy:"on-request"};
      if(method==="turn/start")return {turn:{id:"turn",status:"inProgress"}};
      if(method==="turn/interrupt")return {};
      throw Error(method);
    },
    reply(id){replies.push(id)},close(){},
  };
  const host={
    cwd:"/vault",readLocal:()=>[],writeLocal:tasks=>rows.push(structuredClone(tasks)),
    readNote:async p=>"text "+p,preferred:()=>undefined,openExternal(){},language:()=>"zh",
    changed:t=>t && ui.signal(t),approve:(_,a)=>{approval=a},
  };
  const tasks=new CodexTasks(host,async frame=>{receive=frame;return {wire,runtime:{path:"fixture",version:"fixture",source:"cli"}}});
  const ui=Object.assign(Object.create(CodexUI.prototype),{tasks,emit:s=>signals.push(s),s:s=>s});
  t.after(()=>tasks.shutdown());
  await tasks.check();
  assert.deepEqual(tasks.current.limits,[{usedPercent:0,windowDurationMins:300}]);
  assert.equal(quotaWindows({primary:{usedPercent:-9},secondary:{usedPercent:105}}),undefined);
  const task=tasks.start({id:actionId(),owner:tasks.current.key,origin:"menu",paths:["A.md","B.md"],request:"summarize"});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(task.turnId,"turn");
  const fire=(method,data={},id)=>receive({method,id,params:{threadId:"th",turnId:"turn",...data}});
  fire("turn/started",{turn:{id:"turn",status:"inProgress"}});
  const sent=calls.length;
  fire("turn/plan/updated",{threadId:undefined,plan:[{status:"completed",step:"private plan"},{status:"inProgress"}]});
  fire("turn/plan/updated",{turnId:"old",plan:[]});
  fire("turn/diff/updated",{diff:"diff --git a/A b/A\n--- a/A\n+++ b/A\n@@ -1 +1 @@\n-old\n+private edit"});
  fire("thread/tokenUsage/updated",{tokenUsage:{total:{totalTokens:5800},last:{inputTokens:270},modelContextWindow:300}});
  fire("thread/tokenUsage/updated",{threadId:"other",tokenUsage:{total:{totalTokens:1}}});
  fire("error",{willRetry:true});
  fire("item/commandExecution/requestApproval",{command:"echo 1",itemId:"c"},"req");
  fire("serverRequest/resolved",{requestId:"other"});
  assert.equal(task.state,"waiting");
  fire("serverRequest/resolved",{turnId:undefined,requestId:"req"});
  assert.equal(task.state,"running");
  approval.resolve(true);
  assert.deepEqual(replies,[]);
  host.io=(_task,paths,write)=>io.push({paths,write});
  host.resolveNote=p=>p==="A.md"?{path:p}:null;
  const item={id:"c",type:"commandExecution",durationMs:154,status:"completed",cwd:"/vault",exitCode:0,
    commandActions:[{type:"read",path:"A.md"},{type:"read",path:"/other/A.md"},{type:"read",path:"missing.md"}]};
  fire("item/started",{item});
  fire("item/completed",{item});
  fire("item/completed",{item});
  fire("item/completed",{item:{id:"spawn",type:"collabAgentToolCall",tool:"spawnAgent",status:"completed",receiverThreadIds:["child"]}});
  fire("account/rateLimits/updated",{rateLimits:{primary:{usedPercent:51,resetsAt:1777777777},secondary:{usedPercent:88}}});
  fire("item/agentMessage/delta",{itemId:"message",delta:"text"});
  assert.equal(signals.at(-1).contextLoad,0.9);
  fire("item/completed",{item:{id:"message",type:"agentMessage",text:"text",phase:"final_answer"}});
  fire("turn/completed",{turn:{id:"turn",status:"completed"}});
  assert.equal(task.state,"completed");
  assert.deepEqual(io,[{paths:["A.md"],write:false}]);
  assert.equal(calls.length,sent);
  assert.deepEqual(tasks.current.limits,[{usedPercent:51,resetsAt:1777777777},{usedPercent:88}]);
  assert.deepEqual(tasks.monitorSnapshot()[0].metrics,{
    planDone:1,planTotal:2,changed:1,added:1,removed:1,tokens:5800,contextTokens:270,contextWindow:300,
    contextLoad:0.9,tools:2,toolMs:154,approvals:1,errors:1,retries:1,children:1,
  });
  assert.ok(!JSON.stringify(rows).includes("private"));
  assert.match(describeMetrics(task.metrics,"zh"),/计划 1\/2/);
  assert.ok(signals.every(s=>s.targets.every(t=>t.mode==="amber" || (t.mode==="read" && s.state==="reading"))));
  assert.equal(signals.filter(s=>s.state==="reading").length,1);
  task.artifact={path:"result.md",key:"proof"};
  ui.saved(task);
  assert.deepEqual(signals.at(-1).targets,[{query:"result.md",mode:"write"}]);
  tasks.shutdown();
  assert.deepEqual(tasks.monitorSnapshot(),[]);
});

function appendFixture() {
  const file={path:"Projects/Note.md",body:"Handwritten text\r\nSecond line",stat:{size:30}};
  let writes=0, open=true, edits=[],guards=[];
  const app={vault:{
    adapter:{},read:async f=>f.body,process:async(f,apply)=>{f.body=apply(f.body);writes++;return f.body},
  },workspace:{getLeavesOfType:()=>edits.map(text=>({view:{file,getMode:()=>"source",editor:{getValue:()=>text}}}))}};
  const pair=["First report","Second report"].map((answer,i)=>({
    id:actionId(),created:1000+i,owner:"o",state:"completed",answer,paths:[file.path],sources:[{key:fileKey(app,file)}],
  }));
  const ui={
    plugin:{app},graph:{protectedPaths:()=>guards},resolve:path=>path===file.path?file:null,s:x=>x,
    tasks:{current:{key:"o"},verified:true,list:()=>pair,access:async()=>{}},
  };
  return {pair,file,ui,edits,guards,close:()=>{open=false},writes:()=>writes,
    preview:()=>previewOrderedAppend(ui,pair,file.path,()=>open)};
}

test("R12 preview requires one explicit commit, ordered append keeps hand-written bytes, deduplicates, avoids self-links",async()=>{
  const v=appendFixture();
  const original=v.file.body, draft=await v.preview();
  assert.equal(v.writes(),0);
  assert.ok(draft.body.indexOf("First report")<draft.body.indexOf("Second report"));
  assert.ok(!draft.body.includes("[[Projects/Note]]"));
  await draft.confirm();
  assert.equal(v.file.body,original+"\r\n\r\n"+draft.body.replace(/\n/g,"\r\n"));
  await assert.rejects(draft.confirm(),/alreadyAdded/);
  await assert.rejects(v.preview(),/alreadyAdded/);
  assert.equal(v.writes(),1);
});

test("R12 aborts pending append on cancellation, stale file, editing, protection, account switch and changed reply",async()=>{
  for (const change of [
    v=>v.close(),
    v=>{v.file.body+="new handwriting";},
    v=>{v.file.path="Moved.md";},
    v=>v.edits.push(v.file.body,"unsaved edit"),
    v=>v.guards.push("Projects"),
    v=>{v.ui.tasks.current.key="someone else";},
    v=>{v.pair[0].answer="changed after preview";},
  ]) {
    const v=appendFixture();
    const draft=await v.preview();
    change(v);
    const original=v.file.body;
    await assert.rejects(draft.confirm());
    assert.equal(v.writes(),0);
    assert.equal(v.file.body,original);
  }
});

test("R12 cross-provider ordering uses verified Grok receipts and rechecks the active binding before any append",async()=>{
  const v=appendFixture();
  let linked=true;
  const r={id:actionId(),bot:"archive",status:"done",sent:3000,paths:[v.file.path],
    sources:v.pair[0].sources,result:"![[unsafe-embed]]\n[[other]]"};
  v.ui.plugin.grok={isVerified:row=>linked&&row===r&&r.status==="done"};
  const preview=()=>previewOrderedAppend(v.ui,[r,v.pair[1]],v.file.path,()=>true);
  const p=await preview();
  assert.ok(p.body.indexOf("Codex · 1")<p.body.indexOf("Grok Bot · 2"));
  assert.match(p.body,/~~~text\n!\[\[unsafe-embed\]\]/);
  linked=false;
  await assert.rejects(p.confirm(),/account/);
  assert.equal(v.writes(),0);
  linked=true;
  r.status="waiting";
  await assert.rejects(preview(),/account/);
  r.status="done";
  const fresh=await preview();
  await fresh.confirm();
  assert.equal(v.writes(),1);
  assert.ok(v.file.body.includes("Grok Bot · 2"));
});
