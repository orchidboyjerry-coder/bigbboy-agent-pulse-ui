import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import {spawn} from "node:child_process";
import {once} from "node:events";

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:
  ["pulseKernel","evidenceLedger","hostProfiles","localAudit","eventServer","hostSensors","operationVessels","operationI18n","vaultWitness","operationReport","operationMonitor","codexWatcher","handWatcher","types"].map(n=>'export * from "./src/'+n+'"').join("\n")+'\nexport {TFile} from "obsidian";'},
  bundle:true,format:"esm",platform:"node",write:false,external:["electron"],alias:{obsidian:path.resolve("tests/fixtures/obsidian-stub.js")}});
const m=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text+"\n//# sourceURL=local-activity.mjs").toString("base64"));
const root=path.resolve(os.tmpdir(),"Audit Vault"), file=path.join(root,"Topic","First.md");
const file2=path.join(root,"Next","Second.md"),NOW=Date.now(),corp="DO_NOT_SAVE_PRIVATE_TEXT";
globalThis.window={setTimeout,clearTimeout};
function journal(t){const book=new m.EvidenceLedger(root,".obsidian",process.platform==="win32",()=>["Topic"]);t.after(()=>book.close());return book}
let num=0;
const c=(extras={})=>({actor:"codex",via:"codex",at:NOW,session:"local",turn:"turn.1",cwd:root,seq:String(++num),...extras});
const completed=(type,data={})=>({type:"item_completed",item:{type,status:"completed",id:"x"+ ++num,...data}});
const showLeak=x=>assert.doesNotMatch(JSON.stringify(x),new RegExp(corp+"|sk-unwanted|private-command"));
const patch=(id,op="add",p=file,more={})=>completed("FileChange",{id,changes:{[p]:{type:op,content:corp,...more}}});

test("R02 current and previous Codex file events collapse to one known effect, irrespective of arrival order",t=>{
 for(const reverse of [true,false]){
  const j=journal(t);
  const old={type:"patch_apply_end",success:true,call_id:"A",changes:{[file]:{type:"add",content:corp}}};
  const physical=()=>j.ingest(c({actor:"unknown",via:"vault"}),{op:"create",path:"Topic/First.md"});
  if(reverse)physical();
  j.ingest(c(),patch("A"));j.ingest(c(),old);
  if(!reverse)physical();
  const [event]=j.list();
  assert.equal(j.list().length,1);assert.equal(event.op,"create");assert.equal(event.path,"Topic/First.md");
  assert.equal(event.applied,true);assert.equal(event.actor,"codex");assert.equal(event.turn,"turn.1");
  assert.equal(event.added,1);assert.equal(j.summary().total.writes,1);
  showLeak(j.list());
 }
});
test("R02 conflicting operations keep a single unknown observed change and no fabricated author",t=>{
 const j=journal(t);
 j.ingest(c({actor:"unknown",via:"vault"}),{op:"modify",path:"Topic/First.md"});
 j.ingest(c(),patch("Z","update"));
 j.ingest(c({actor:"cursor",via:"hook"}),{hook_event_name:"afterFileEdit",file_path:file,tool_use_id:"Y",edits:[{new_string:corp}]});
 const s=j.summary();
 assert.equal(j.list().length,1);assert.equal(j.list()[0].actor,"unknown");assert.equal(j.list()[0].ambiguous,true);
 assert.equal(s.total.writes,1);assert.equal(s.attributedLines,0);assert.ok(s.alerts.some(a=>a.kind==="ambiguous"));
});
test("R02 paths stay inside the vault, deleted notes remain searchable, a rename has both ends",t=>{
 const j=journal(t);
 j.ingest(c(),patch("X","add",path.resolve(root,"../Elsewhere/First.md")));
 assert.equal(j.size,0);
 j.ingest(c(),patch("Y","add"));
 j.ingest(c({at:NOW+1}),patch("R","update",file,{move_path:file2}));
 j.ingest(c({at:NOW+2}),patch("Z","delete",file2));
 const moved=j.list()[1];
 assert.equal(moved.op,"move");assert.equal(moved.path,"Next/Second.md");assert.equal(moved.previous,"Topic/First.md");
 assert.equal(j.summary(24,moved.path,"",NOW+4).visible.length,3);
 assert.deepEqual(m.plan("trace-growth",j.list()).points,[1,1,0]);
});
test("R02 N1 shell paths are not writes. A successful receipt or matching effect supplies independent evidence",t=>{
 const j=journal(t),exec=(id,line,exit=0,out="")=>j.ingest(c(),completed("CommandExecution",{id,command:["pwsh","-Command",line],aggregated_output:out,exit_code:exit,duration:{secs:1,nanos:10000000}}));
 const literal='"'+file+'"';
 exec("print",'Write-Output '+literal);exec("noop",'Remove-Item '+literal+" -WhatIf");
 assert.ok(j.list().every(r=>!r.path));
 exec("fail","Set-Content -LiteralPath "+literal+" test",3);
 exec("write","Set-Content -LiteralPath "+literal+" test");
 assert.equal(j.summary().total.writes,undefined);
 j.ingest(c({via:"vault",actor:"unknown"}),{op:"modify",path:"Topic/First.md"});
 assert.equal(j.summary().total.writes,1);assert.equal(j.list().find(r=>r.applied).evidence,"correlated");
 exec("receipt","& writer.ps1 -InputPath local.json",0,JSON.stringify({result:"CREATED",project_id:"demo",record_id:"paper.1",path:file2}));
 const confirmed=j.list().find(r=>r.tool==="receipt");
 assert.equal(confirmed.op,"create");assert.equal(confirmed.duration,1010);
 exec("search","rg missing "+literal,1);
 assert.equal(j.summary().actors.codex.misses,1);
});
test("R02 N2-N9 session, child, goal, approval, handoff, usage and setting changes use independent facts",t=>{
 const j=journal(t),send=x=>j.ingest(c(),x);
 const [turn]=send({type:"task_started",turn_attribution:{turn_trigger:"composer"}});
 assert.equal(turn.trigger,"composer");
 const [opts]=send({type:"thread_settings_applied",thread_settings:{approvals_reviewer:"user",approval_policy:"on-request",model:"test-model",service_tier:"fast",reasoning_effort:"high"}});
 assert.equal(opts.reviewer,"user");assert.equal(opts.tier,"fast");assert.equal(opts.state,"success");
 const [approve]=send({type:"permission_request",call_id:"allow.1"});
 assert.equal(approve.state,"waiting");
 send({type:"approval_response",call_id:"allow.1",decision:"deny"});
 assert.equal(j.get(approve.id).state,"refused");
 send(completed("SubAgentActivity",{kind:"started",agent_thread_id:"child.1"}));
 assert.ok(j.live().some(x=>x.child==="child.1"));
 send(completed("SubAgentActivity",{kind:"completed",agent_thread_id:"child.1"}));
 assert.equal(j.live().some(x=>x.child==="child.1"),false);
 const [goal]=send({type:"goal_updated",goal_status:"blocked",objective:corp});assert.equal(goal.goal,"blocked");
 const [back]=send({type:"item_started",item:{type:"CommandExecution",id:"proc",process_id:5,status:"in_progress",command:["private-command"]}});
 assert.equal(back.background,true);
 const [skill]=send({type:"skill_loaded",name:"toolkit"});assert.equal(skill.phase,"loaded");
 const [called]=send({type:"function_call",call_id:"skill",name:"use_skill",arguments:JSON.stringify({skill:"toolkit"})});assert.equal(called.phase,"called");
 assert.equal(send(completed("ImageView",{path:path.join(root,"figure.png")}))[0].op,"image");
 const native=new URL("file:///");native.pathname=path.join(root,"图 1.png").replace(/\\/g,"/");
 assert.equal(send(completed("ImageView",{path:native.href}))[0].path,"图 1.png");
 for(const link of ["file://remote/share/image.png","file:///another/image.png","file:///..%2ftop.png"])assert.equal(send(completed("ImageView",{path:link})).length,0);
 assert.equal(send(completed("Extension",{kind:"search.web",action:{type:"search",query:corp}}))[0].op,"web");
 assert.equal(send(completed("ContextCompaction"))[0].op,"compact");
 const [u,quota]=send({type:"token_count",info:{total_token_usage:{total_tokens:9000},last_token_usage:{total_tokens:150},model_context_window:600},rate_limits:{primary:{used_percent:100,resets_at:1800000000}}});
 assert.deepEqual([u.tokens,u.context,u.load,quota.limited,quota.reset],[9000,150,25,true,1800000000000]);
 send({type:"task_complete"});assert.ok(j.live().some(x=>x.call==="proc"));
 send(completed("CommandExecution",{id:"proc",process_id:5,exit_code:0}));assert.equal(j.live().length,0);
 assert.equal(j.summary().children,1);showLeak(j.list());
});
test("R02 MCP read-only hint never determines action. Result error takes precedence and tool origin survives",t=>{
 const j=journal(t);
 const call=(id,tool,ok)=>j.ingest(c(),completed("McpToolCall",{id,tool,server:"notes",pluginId:"connector",readOnlyHint:true,arguments:{path:file,content:corp},result:{isError:!ok,content:[{text:corp}]}}))[0];
 const bad=call("bad","write_file",false);
 assert.equal(bad.state,"failed");assert.equal(bad.readOnlyHint,true);assert.equal(bad.op,"write");
 const good=call("good","read_file",true);
 assert.equal(good.protocol,"mcp");assert.equal(good.plugin,"connector");assert.equal(good.op,"read");showLeak(j.list());
});
test("R02 known signatures, property, tag, link and line deltas never include source text",()=>{
 const d=s=>m.plan("trace-digest",s);
 const a=d("---\nauthor: Claude Code\n---\n[[Old]]\n#ai/codex");
 const b=d("---\nauthor: Cursor\n---\n[[New]]\n#ai/grok\n<!-- generated-by: Gemini CLI -->\n"+corp);
 assert.deepEqual(b.signatures,["cursor","gemini-cli","grok"]);
 const dif=m.plan("trace-delta",[a,b]);
 assert.ok(dif.added>0&&dif.removed>0&&dif.properties>0&&dif.tags>0&&dif.links>0);
 showLeak([b,dif]);
});
test("R02 only currently active operations grow branches. Identical note names and concurrency do not merge unrelated calls",t=>{
 const j=journal(t),actors=["codex","claude-code","cursor","gemini-cli"];
 for(const [i,n]of [3,1,2,5].entries())for(let k=0;k<n;k++){
   j.ingest(c({actor:actors[i],via:"hook",session:"local-"+i}),{hook_event_name:"PreToolUse",tool_name:"Read",tool_use_id:"job"+k,tool_input:{file_path:file}});
 }
 const jobs=j.live();assert.equal(jobs.length,11);
 assert.deepEqual(actors.map(a=>jobs.filter(j=>j.actor===a).length),[3,1,2,5]);
 j.ingest(c({actor:"cursor",via:"hook",session:"local-2"}),{hook_event_name:"postToolUse",tool_name:"Read",tool_use_id:"job1",tool_input:{file_path:file}});
 assert.equal(j.live().length,10);assert.equal(j.live().filter(j=>j.actor==="cursor").length,1);
 j.ingest(c({actor:"gemini-cli",via:"hook",session:"local-3"}),{hook_event_name:"AfterAgent"});
 assert.equal(j.live().length,5);
});

test("R02 local reports, explicit handoffs, per-note histories and alerts share the retained ledger",t=>{
 const j=journal(t);const start=Date.now();
 j.ingest({actor:"grok",via:"report",at:start},{actor:"not-an-identity",operation:"handoff",handoff:"transfer-1",executor:"codex",status:"success"});
 const [read]=j.ingest(c({at:start+10}),completed("McpToolCall",{id:"a",handoff_id:"transfer-1",tool:"read_file",server:"notes",arguments:{path:file},result:{isError:false}}));
 assert.equal(read.delegator,"grok");
 j.ingest(c({at:start+100}),completed("McpToolCall",{id:"b",tool:"read_file",server:"notes",arguments:{path:file},result:{isError:false}}));
 j.ingest(c({actor:"cursor",via:"hook",at:start+1200}),{hook_event_name:"afterFileEdit",tool_use_id:"i",file_path:file,edits:[{old_string:"q",new_string:"x\ny"}]});
 j.ingest(c({at:start+1600}),patch("cc","update",file,{unified_diff:"@@ -1 +1 @@\n-a\n+b\n+c"}));
 const a=j.summary(24,"","",start+2000);
 assert.equal(a.actors.codex.repeated,1);assert.equal(a.actors.codex.added,2);
 for(const k of ["stale","watched","coedit"])assert.ok(a.alerts.some(v=>v.kind===k),k);
 assert.equal(a.hours.reduce((s,n)=>s+n),4);
 assert.equal(a.files["Topic/First.md"].cursor,1);
 assert.equal(j.summary(1,"Topic/First.md","cursor",start+2000).visible.length,1);
 j.prune(start+7*m.DAY+6000);assert.equal(j.size,0);
});
test("R02 host adapters retain versioned Cursor hook, Claude and Gemini evidence without inferring a filename from counts",t=>{
 const j=journal(t);
 const input={tool_name:"write_file",tool_input:{file_path:file,content:corp},tool_call_id:"call42"};
 const gem=c({actor:"gemini-cli",via:"hook"});
 j.ingest(gem,{hook_event_name:"BeforeTool",...input});
 j.ingest(gem,{hook_event_name:"AfterTool",...input,tool_response:{llmContent:corp}});
 j.ingest({...gem,via:"otel"},{"event.name":"gemini_cli.file_operation",operation:"update",tool_call_id:"call42",lines:2});
 assert.equal(j.list().length,1);assert.equal(j.list()[0].lines,2);assert.equal(j.list()[0].path,"Topic/First.md");
 const [metric]=j.ingest({...gem,via:"otel",seq:"other"},{"event.name":"gemini_cli.file_operation",operation:"create",lines:2});
 assert.equal(metric.op,"fileMetric");assert.equal(metric.path,undefined);
 const [cc]=j.ingest(c({via:"hook",actor:"claude-code"}),{hook_event_name:"PostToolUseFailure",tool_name:"Edit",tool_use_id:"cc1",tool_input:{file_path:file,old_string:corp},error:"private-command"});
 assert.equal(cc.state,"failed");
 const [cs]=j.ingest(c({via:"hook",actor:"cursor"}),{hook_event_name:"postToolUse",tool_name:"Shell",tool_use_id:"cs",tool_input:{command:"private-command"},tool_output:JSON.stringify({exitCode:8,stdout:corp}),duration:43});
 assert.equal(cs.state,"failed");assert.equal(cs.duration,43);showLeak(j.list());
 const [run]=j.ingest(c({via:"daemon",actor:"grok"}),{event:"sand.local_exec_daemon.span",tool:"shell",requestId:"run1",durationMs:550,outcome:"ok",command:corp});
 assert.equal(run.op,"command");assert.equal(run.path,undefined);assert.equal(run.agent,undefined);
 showLeak(j.list());
});
test("R02 OTLP keeps selected attributes and drops body, prompt, identifiers and arbitrary payloads",()=>{
 const attr=(key,t)=>({key,value:{stringValue:t}});
 const logs={resourceLogs:[{resource:{attributes:[attr("email",corp)]},scopeLogs:[{logRecords:[{timeUnixNano:"1798848000000000000",
  body:{stringValue:corp},attributes:[attr("event.name","claude_code.api_request"),attr("prompt",corp),attr("session.id","session1"),attr("model","test-model"),attr("input_tokens","200")]}]}]}]};
 const projected=m.plan("trace-otel",logs);showLeak(projected);
 assert.deepEqual(projected,[{at:1798848000000,"event.name":"claude_code.api_request","session.id":"session1",model:"test-model",input_tokens:"200"}]);
});
function temp(t){
 const p=fs.mkdtempSync(path.join(os.tmpdir(),"bigbboy-setup-"));
 t.after(()=>fs.rmSync(p,{recursive:true,force:true}));return p;
}
test("R02 N10-N12 one authorization merges four hooks, opt-in local telemetry, and reverses only owned settings",t=>{
 const profile=temp(t),env={PATH:path.dirname(process.execPath)};
 const setup=new m.ProfileManager(root,".obsidian",profile,env,process.execPath);
 const before='{\n // existing settings\n "other": "unchanged", "hooks":{"Stop":[{"hooks":[{"type":"command","command":"local-not-run"}]}]},\n}';
 for(const [id,dir,file]of [["cursor",".cursor","hooks.json"],["claude-code",".claude","settings.json"],["gemini-cli",".gemini","settings.json"],["codex",".codex","hooks.json"]]){
  const f=path.join(profile,dir,file);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,before);
  assert.equal(setup.install(id,36774,"1".repeat(64)),"waitingTrust",id);
  const text=fs.readFileSync(f,"utf8");
  assert.match(text,/existing settings/);assert.match(text,/local-not-run/);assert.match(text,/project\.cjs/);
  if(id==="cursor"){assert.match(text,/"version":1/);assert.match(text,/postToolUse/);assert.match(text,/afterFileEdit/)}
  if(id==="gemini-cli"){assert.match(text,/"logPrompts":false/);assert.match(text,/"target":"local"/);assert.match(text,/127.0.0.1:36774/)}
  if(id==="claude-code"){assert.match(text,/OTEL_LOG_USER_PROMPTS":"0"/);assert.match(text,/OTEL_LOG_RAW_API_BODIES":"0"/);assert.match(text,/v1\/logs/)}
  assert.ok(setup.remove(id));assert.equal(fs.readFileSync(f,"utf8"),before);
 }
 const f=path.join(profile,".gemini","settings.json");
 fs.writeFileSync(f,JSON.stringify({telemetry:{enabled:false,logPrompts:false}}));
 assert.equal(setup.install("gemini-cli",36774,"1".repeat(64)),"hookOnly");
 const doc=JSON.parse(fs.readFileSync(f,"utf8"));
 assert.deepEqual(doc.telemetry,{enabled:false,logPrompts:false});
 doc.newSetting=42;fs.writeFileSync(f,JSON.stringify(doc,null,2));
 assert.ok(setup.remove("gemini-cli"));
 const clean=JSON.parse(fs.readFileSync(f));assert.equal(clean.newSetting,42);assert.deepEqual(clean.telemetry,doc.telemetry);
 assert.doesNotMatch(JSON.stringify(clean),/project\.cjs/);
});
async function post(port,key,route,value,media="application/json"){
 const r=await fetch("http://127.0.0.1:"+port+route,{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":media},
 body:typeof value==="string"?value:JSON.stringify(value)});
 return r.status;
}
test("R02 authenticated localhost, scoped audit channels, real one-shot hook stdin and rollback",async t=>{
 const j=journal(t),profile=temp(t);
 const hosts=["codex","cursor","claude-code","gemini-cli"].map(id=>({id,detected:true,enabled:true,status:"connected"}));
 const setup=new m.ProfileManager(root,".obsidian",profile,{PATH:path.dirname(process.execPath)},process.execPath);
 const agent=new m.LocalAudit(j,()=>hosts,()=>{},setup);
 assert.equal(agent.enabled,false);agent.setHands(true);agent.setBrain("grok",true);agent.setBrain("claude",true);
 const server=new m.ConstellationEventServer({audit:agent,getAuthToken:()=>"",onEvent(){throw new Error("wrong channel")}});
 t.after(()=>{server.stop();agent.stop()});
 server.start(0);await once(server.server,"listening");
 const port=server.getBoundPort(),keys=JSON.parse(fs.readFileSync(path.join(setup.directory,"channels.json"))).keys;
 assert.ok(port);assert.equal(new Set(Object.values(keys)).size,6);
 assert.equal(await post(port,"0".repeat(64),"/event",{}),401);
 assert.equal(await post(port,keys.grok,"/v1/logs",{}),403);
 assert.equal(await post(port,keys.grok,"/audit/rest",{id:"write",method:"PUT",status:200,path:"/vault/Topic/First.md",body:corp}),200);
 assert.equal(await post(port,keys.claude,"/audit/mcp",{id:4,method:"tools/call",params:{name:"read_file",arguments:{path:"Topic/First.md"}},result:{isError:false,content:corp}}),200);
 assert.ok(j.list().some(v=>v.path==="Topic/First.md"&&v.client==="claude"&&v.evidence==="declared"&&v.op==="read"));
 assert.equal(j.list().find(v=>v.client==="grok").op,"modify");
 const packet={resourceLogs:[{scopeLogs:[{logRecords:[{eventName:"claude_code.api_request",body:{stringValue:corp},attributes:[{key:"input_tokens",value:{intValue:"29"}}]}]}]}]};
 assert.equal(await post(port,keys["claude-code"],"/v1/logs",packet),200);
 assert.ok(j.list().some(v=>v.actor==="claude-code"&&v.input===29));
 const child=spawn(process.execPath,[path.join(setup.directory,"project.cjs"),"codex"],{windowsHide:true,stdio:["pipe","pipe","pipe"]});
 let out="";child.stdout.on("data",b=>out+=b);
 child.stdin.end(JSON.stringify({session_id:"local",turn_id:"turn1",hook_event_name:"PostToolUse",tool_name:"Read",tool_input:{file_path:file},tool_response:{content:corp},tool_use_id:"read01",cwd:root}));
 const [rc]=await once(child,"close");assert.equal(rc,0);assert.deepEqual(JSON.parse(out),{});
 assert.ok(j.list().some(e=>e.actor==="codex"&&e.via==="hook"&&e.path==="Topic/First.md"&&e.op==="read"&&e.state==="success"));
 showLeak(j.list());
 agent.setHands(false);assert.equal(await post(port,keys.codex,"/event",[]),401);
 assert.equal(fs.existsSync(path.join(profile,".cursor/hooks.json")),false);
});

test("R02 Codex incremental reader captures new rows and rewritten logs without replaying previous work",async t=>{
 const dir=temp(t),f=path.join(dir,"rollout-probe.jsonl"),j=journal(t);
 const app={vault:{adapter:{getBasePath:()=>root},getMarkdownFiles:()=>[{path:"Topic/First.md"}]}};
 const writer=x=>JSON.stringify({timestamp:new Date().toISOString(),type:"event_msg",payload:x})+"\n";
 fs.writeFileSync(f,writer(patch("prior")));
 const watcher=new m.CodexSessionWatcher(app,()=>{},()=>[],()=>"en",undefined,undefined,(raw,scope)=>j.ingest(scope,raw));
 t.after(()=>watcher.stop());watcher.configure(true,dir,true);
 while(watcher.scanning)await new Promise(f=>setTimeout(f,20));
 assert.equal(j.size,0);
 fs.appendFileSync(f,writer({type:"task_started",turn_id:"turn2",turn_attribution:{turn_trigger:"goal"}})+writer(patch("new")));
 await watcher.tick();
 assert.ok(j.list().some(r=>r.call==="new"&&r.trigger==="goal"&&r.turn==="turn2"));
 fs.writeFileSync(f,writer(patch("replace","update",file,{content:"x".repeat(60000)})));
 await watcher.tick();
 assert.ok(j.list().some(r=>r.call==="replace"&&r.op==="modify"));assert.ok(!j.list().some(r=>r.call==="prior"));
});
test("R02 passive observation never infers human from focus and attaches no report to an unrelated note",async t=>{
 const j=journal(t),f=new m.TFile("Topic/First.md");
 let body="first";const app={vault:{configDir:".obsidian",cachedRead:async()=>body},workspace:{getActiveFile:()=>f}};
 const witness=new m.VaultWitness(app,j);t.after(()=>witness.stop());
 witness.baseline(f,body);
 body="# New\n\n[[Neighbor]]";
 witness.change(f,"modify");
 await new Promise(f=>setImmediate(f));
 const record=j.list().find(v=>v.op==="modify");
 assert.equal(record.actor,"unknown");assert.equal(record.added,3);assert.equal(record.removed,1);
 const at=Date.now();
 witness.editor={path:f.path,at};
 body="authenticated local keystroke";
 witness.editorChange(f.path,()=>body);
 witness.change(f,"modify");await new Promise(f=>setImmediate(f));
 assert.ok(j.list().some(v=>v.via==="editor"&&v.actor==="human"));
 assert.equal(j.ingest({actor:"chatgpt",via:"report"},{operation:"read",note:"../elsewhere.md",status:"success"}).length,0);
 assert.equal(j.ingest({actor:"unknown",via:"vault"},{op:"modify",path:".obsidian/plugins/bigbboy-agent-pulse-ui/data.json"}).length,0);
});
test("R02 eight label columns and optional setup defaults",()=>{
 const languages=["zh","en","ja","ko","de","fr","es","pt"];
 for(const [k,v] of Object.entries(m.operationLabels)){
  assert.equal(v.length,languages.length,k);
  for(let i=0;i<languages.length;i++)assert.equal(m.tr(languages[i],k),v[i],k);
 }
 assert.deepEqual(m.DEFAULT_SETTINGS.watchPaths,[]);assert.equal(m.DEFAULT_SETTINGS.eventsEnabled,false);
});
