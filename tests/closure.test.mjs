import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import {once} from "node:events";

const names=["pulseKernel","evidenceLedger","hostProfiles","localAudit","eventServer","operationReport",
  "sessionHistory","handWatcher","operationReplay","codexWatcher","operationI18n"];
const bundle=await build({stdin:{resolveDir:process.cwd(),contents:names.map(n=>'export * from "./src/'+n+'"').join("\n")},
  bundle:true,format:"esm",platform:"node",write:false,external:["electron"],alias:{obsidian:path.resolve("tests/fixtures/obsidian-stub.js")}});
const m=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text+"\n//# sourceURL=closure.mjs").toString("base64"));
globalThis.window={setTimeout,clearTimeout};
const root=path.join(os.tmpdir(),"Review Vault"),note="Draft/Local.md",file=path.join(root,note),corp="NEVER_STORE_BODY";
function ledger(t){
  const book=new m.EvidenceLedger(root,".obsidian",process.platform==="win32");
  t.after(()=>book.close());return book;
}
function temp(t){
  const d=fs.mkdtempSync(path.join(os.tmpdir(),"pulse-review-"));
  t.after(()=>{if(path.dirname(d)===path.resolve(os.tmpdir())&&path.basename(d).startsWith("pulse-review-"))
    fs.rmSync(d,{recursive:true,force:true,maxRetries:3,retryDelay:60})});return d
}
let seq=0;
const ctx=(extra={})=>({actor:"codex",session:"s1",turn:"t1",via:"codex",cwd:root,at:Date.now(),seq:String(++seq),...extra});
const finish=(type,extra={})=>({type:"item_completed",item:{id:"op"+ ++seq,type,status:"completed",...extra}});
const digest=s=>m.plan("trace-digest",s);
test("01/03/04/05/14/15/30/32 · loopback binds principals, stores outcomes, isolates revocation and detects explicit work",async t=>{
  const j=ledger(t),dir=temp(t);
  const local=new m.ProfileManager(root,".obsidian",dir,{PATH:path.dirname(process.execPath)},process.execPath);
  const auth=new m.LocalAudit(j,()=>[],()=>{},local);
  const a=auth.issue("Notes A","claude"),b=auth.issue("Notes B","claude"),g=auth.issue("Graph","grok","local");
  const server=new m.ConstellationEventServer({audit:auth,getAuthToken:()=>"",onEvent(){throw Error("wrong channel")}});
  t.after(()=>{server.stop();auth.stop()});server.start(0);await once(server.server,"listening");
  const port=server.getBoundPort();
  const keys=JSON.parse(fs.readFileSync(path.join(local.directory,"channels.json"))).keys;
  assert.equal(new Set(Object.values(keys)).size,3);
  const send=async(id,route,data,expected=200)=>{
    const response=await fetch("http://127.0.0.1:"+port+route,{method:"POST",
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+(keys[id]??"0".repeat(64))},body:JSON.stringify(data)});
    assert.equal(response.status,expected,route+" "+id);await response.text();
  };
  const invoke=(id,name,extra={})=>({id,method:"tools/call",params:{name,arguments:{path:note,content:corp}},result:{isError:false},...extra});
  await send(a,"/audit/mcp",invoke(1,"read_file",{actor:"grok",client:b,principal:g,device_id:"pc-a",device_scope:"local"}));
  await send(b,"/audit/mcp",invoke(1,"write_file",{actor:"chatgpt",client:a,device_id:"pc-b",device_scope:"other",collaborator_id:"team",automation_id:"rule2"}));
  await send(b,"/audit/mcp",invoke(1,"write_file",{actor:"chatgpt",client:a,device_id:"pc-b",device_scope:"other",collaborator_id:"team",automation_id:"rule2"}));
  await send(a,"/audit/mcp",invoke(2,"write_file"));
  await send(b,"/audit/mcp",invoke(3,"delete_file",{error:{code:403}}));
  await send(b,"/audit/rest",{method:"MOVE",path:"/vault/"+note,destination:"Next.md",status:500,id:4});
  await send(g,"/check-in",{operation:"search",result_count:0,actor:"claude",operation_id:"srch",status:"success"});
  await send(g,"/event",{op:"handoff",executor:"claude",target_client_id:b,handoff_id:"transfer",task_id:"start",status:"success"});
  await send(a,"/event",{op:"read",path:note,handoff_id:"transfer",status:"success",call:"wrong"});
  await send(b,"/event",{op:"read",path:note,handoff_id:"transfer",status:"success",call:"right"});
  await send("invalid","/event",{actor:"claude",path:note,op:"read"},401);
  auth.revoke(a);await send(a,"/event",{op:"read",path:note},401);
  await send(b,"/audit/rest",{method:"DELETE",path:"/vault/"+note,status:403,id:5});
  const all=j.list();
  const first=all.find(x=>x.principal===a&&x.op==="read");
  assert.deepEqual([first.actor,first.caller,first.tool,first.location],["claude","Notes A","read_file","local"]);
  const changes=all.filter(x=>x.principal===b&&x.op==="write");assert.equal(changes.length,1);
  assert.deepEqual([changes[0].device,changes[0].location,changes[0].collaborator,changes[0].automation],["pc-b","other","team","rule2"]);
  assert.ok(all.some(x=>x.op==="delete"&&x.state==="refused"&&x.principal===b));
  assert.ok(all.some(x=>x.op==="move"&&x.state==="failed"&&x.previous===note));
  assert.ok(all.some(x=>x.actor==="grok"&&x.op==="search"&&x.miss));
  assert.equal(all.filter(x=>x.via==="gateway"&&x.actor==="unknown"&&!x.principal).length,2);
  assert.equal(all.find(x=>x.call==="wrong").delegator,undefined);
  assert.equal(all.find(x=>x.call==="right").delegator,"grok");
  const summary=j.summary();
  assert.equal(summary.transfers.length,1);
  assert.deepEqual(summary.transfers[0].actions,[all.find(x=>x.call==="right").id]);
  for(const name of ["coedit","stale"])assert.ok(summary.alerts.some(x=>x.kind===name&&x.declared&&x.path===note));
  assert.equal(summary.total.writes,undefined);
  const focused=j.summary(168,note);
  assert.ok(focused.alerts.some(x=>x.kind==="stale")&&focused.alerts.some(x=>x.kind==="coedit"));
  assert.ok(j.receipts().some(x=>x.principal===a));assert.ok(j.summary(168,"","",Date.now(),"",a).visible.every(id=>j.get(id).principal===a));
  const text=JSON.stringify(j.receipts());
  for(const secret of [corp,...Object.values(keys)])assert.ok(!text.includes(secret));
  const next=new m.LocalAudit(j,()=>[],()=>{},local);
  assert.ok(next.allowed(b)&&!next.allowed(a));next.stop();
  j.prune(Date.now()+8*m.DAY);assert.equal(j.receipts().length,0);
});
test("07/08/11/12/29 · ranges, fenced examples, changing tags, surviving revision hashes and insertions",()=>{
  const clean=digest("plain"),signed=digest('---\ntags: [agent-authored]\nsource: Claude\n---\n<!-- ai-block source="Codex" -->\nABCD\n\n<!-- ai-block source="Cursor" -->xyz<!-- /ai-block -->\nabc');
  assert.equal(signed.tagSource,"claude");assert.deepEqual(signed.blocks.map(v=>[v.actor,v.start,v.end,v.chars]),[["codex",6,6,4],["cursor",8,8,3]]);
  assert.deepEqual(m.plan("trace-contribution",signed).list.map(v=>[v.actor,v.share]),[["codex",400],["cursor",300],["unknown",300]]);
  assert.equal(digest("text #agent-authored").tagSource,"unknown");assert.equal(clean.agentAuthored,false);
  assert.equal(digest('```html\n<!-- ai-block source="Claude" -->\n#agent-authored\n```').agentAuthored,false);
  const a=digest("a\nb\nc\n[[old]]\nend\nlast"),b=digest("a\nnew\nb\nc\n[[next]]\nend");
  const change=m.plan("trace-delta",[a,b]);
  assert.deepEqual(change.hunks.map(h=>h.kind),["add","modify","delete"]);
  assert.deepEqual([change.added,change.removed,change.linksAdded,change.linksRemoved],[2,2,1,1]);
  const revision={path:note,actor:"codex",op:"modify",state:"success",applied:true,evidence:"direct",beforeHash:a.hash,afterHash:b.hash,hunks:change.hunks};
  const calc=x=>m.plan("trace-contribution",{...b,path:note,history:[x]});
  assert.equal(calc(revision).list.find(x=>x.actor==="codex").chars,3);
  assert.equal(calc({...revision,afterHash:"stale"}).list[0].actor,"unknown");
  assert.ok(!JSON.stringify([a,b,change]).includes("[[next]]"));
});
test("09/14/16/17/18/19/23 · sessions, tool states, parent totals and non-overwriting receipts",t=>{
  const j=ledger(t),now=Date.now()-250;
  j.ingest(ctx({session:"before-open",at:now-5000}),{type:"task_started"});
  assert.ok(!j.live().some(x=>x.session==="before-open"));
  let i=0;
  const emit=(session,raw,extra={})=>j.ingest(ctx({session,at:now+ ++i,...extra}),raw);
  const [turn]=emit("root",{type:"task_started"});
  emit("root",{type:"turn_context",model:"local-test"});
  const [approval]=emit("root",{type:"permission_request",call_id:"check"});
  let view=()=>m.sessionGroups(j.list(),j.live()),tree=()=>view().find(x=>x.session==="root");
  assert.equal(tree().state,"awaitApproval");
  emit("root",{type:"approval_response",decision:"deny",call_id:"check"});
  assert.deepEqual(j.receipts().filter(r=>r.id===approval.id).map(x=>x.state),["waiting","refused"]);
  emit("root",{type:"request_user_input",call_id:"prompt"});
  assert.equal(tree().state,"awaitInput");
  emit("root",{type:"user_input_response",call_id:"prompt"});
  emit("root",{type:"task_paused"});assert.equal(tree().state,"paused");assert.equal(j.live().length,0);
  emit("root",{type:"task_resumed"});assert.ok(j.live().some(r=>r.id===turn.id));
  emit("root",finish("SubAgentActivity",{kind:"started",agent_thread_id:"second",agent_nickname:"Scout"}));
  emit("second",finish("SubAgentActivity",{kind:"started",agent_thread_id:"third"}));
  const op=finish("FileChange",{id:"file1",changes:{[file]:{type:"update",unified_diff:"@@ -1 +1,2 @@\n-old\n+new\n+extra"}}});
  emit("third",op);emit("third",op);
  const [local]=emit("root",finish("FileChange",{id:"file2",changes:{[file]:{type:"add",content:"root"}}}));
  assert.equal(local.model,"local-test");
  const [rpc]=emit("second",finish("McpToolCall",{server:"notes",tool:"read_file",pluginId:"docs",arguments:{path:file},result:{isError:true}}));
  assert.deepEqual([rpc.server,rpc.tool,rpc.state],["notes","read_file","failed"]);
  emit("third",{type:"skill_invoked",name:"guide",call_id:"kit"});emit("third",{type:"skill_invoked",name:"guide",call_id:"kit"});
  emit("third",{type:"skill_reference",name:"guide"});
  emit("third",finish("CommandExecution",{command:["cat","/sample/skills/guide/SKILL.md"],exit_code:0}));
  assert.deepEqual(m.plan("trace-skills","$guide $guide `$ignore` $HOME"),["guide"]);
  const all=view(),child=all.find(r=>r.session==="second"),leaf=all.find(r=>r.session==="third");
  assert.equal(child.parent,tree().key);assert.equal(leaf.parent,child.key);
  assert.deepEqual([tree().changes.actions,tree().changes.added,tree().changes.removed,tree().changes.nested],[2,3,1,1]);
  assert.equal(tree().changes.files.length,1);
  assert.deepEqual(leaf.skills[0],{name:"guide",called:1,reference:1,accessed:1,loaded:0});
  emit("root",{type:"task_complete"});assert.equal(j.get(turn.id).state,"success");
  emit("later",{type:"quota_exceeded"});assert.equal(view().find(n=>n.session==="later").state,"limited");
  emit("failed",{type:"turn_failed"});assert.equal(view().find(n=>n.session==="failed").state,"failed");
  for(const n of view())assert.deepEqual(n.ids.map(id=>j.get(id).at),n.ids.map(id=>j.get(id).at).sort((a,b)=>a-b));
});
test("20/21/26/27/30 · request accounting, quota windows, hourly sums, daily evidence and finite conflict window",t=>{
  const j=ledger(t),now=Date.now();
  const at=new Date(now);at.setHours(0,0,0,0);
  const stamp=Math.max(at.valueOf(),now-3000);
  for(const [id,tokens]of [["one",90],["one",90],["two",33]]){
    j.ingest(ctx({at:stamp}),{type:"token_usage_record",model:"alpha",response_id:id,usage:{total_tokens:tokens},
      thread_token_usage:{total_tokens:987654}});
  }
  j.ingest(ctx({at:stamp}),{type:"token_count",info:{total_token_usage:{total_tokens:987654}},
    rate_limits:{primary:{used_percent:17.5,window_minutes:300,resets_at:2000000000},secondary:{used_percent:100}}});
  j.ingest(ctx({via:"otel",actor:"claude-code",session:"other",at:stamp}),{"event.name":"claude_code.api_request",model:"beta",input_tokens:50,output_tokens:10,cost_usd:0.08,request_id:"alpha"});
  const limits=j.list().filter(r=>r.op==="quota");assert.equal(limits.length,2);assert.equal(limits[0].remainingPercent,82.5);
  assert.equal(limits[0].reset,2000000000000);assert.equal(limits[1].limited,true);
  const invoke=(tool,result)=>j.ingest(ctx({at:stamp}),finish("McpToolCall",{tool,server:"notes",arguments:{path:file},result}));
  invoke("read_file",{});invoke("read_file",{});invoke("search",{matches_count:0});invoke("search",{});
  const state=j.summary(24,"","",now+5);
  // Older stores interleaved thread counters with distinct scopes.
  const legacy=ledger(t);
  for(const [i,tokens]of [30000,1000,30100,1050].entries()){
    const [row]=legacy.project(ctx({at:stamp+i}),{type:"token_count",info:{total_token_usage:{total_tokens:tokens}}});
    delete row.metric;legacy.apply([row]);
  }
  assert.equal(legacy.summary().usage.total,null);
  assert.equal(state.usage.total,183);assert.equal(state.usage.actors.codex,123);assert.equal(state.usage.models.beta,60);
  assert.equal(state.usage.cost,0.08);assert.equal(state.usage.points.length,2);
  assert.equal(Object.values(state.usage.heat).flat().reduce((a,b)=>a+(b||0),0),183);
  assert.ok(Object.values(state.usage.heat).flat().some(n=>n===null));
  assert.deepEqual([state.daily.codex.reads,state.daily.codex.repeated,state.daily.codex.misses,state.daily.codex.unknownResults],[2,1,1,1]);
  assert.equal(state.report.top[0].n,2);
  const entries=[{id:"a",actor:"codex",evidence:"direct",state:"success",path:note,op:"read",at:now-120001},
    {id:"b",actor:"cursor",evidence:"direct",state:"success",path:note,op:"modify",at:now}];
  assert.equal(m.plan("trace-collisions",entries).length,0);
  entries[0].at++;assert.equal(m.plan("trace-collisions",entries).length,1);
  assert.equal(ledger(t).summary().usage.total,null);
});
test("22 · Claude Code, Gemini CLI and Cursor adapters handle split bytes, replacement and repeated snapshots",async t=>{
  const base=temp(t),j=ledger(t),app={vault:{adapter:{getBasePath:()=>root},getAbstractFileByPath:q=>q===note?{path:q,extension:"md"}:null}};
  const run=async(host,rel)=>{
    const d=path.join(base,host),f=path.join(d,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,"{}\n");
    const w=new m.HandWatcher(app,()=>{},()=>[],()=>"en",(r,scope)=>j.ingest(scope,r));
    w.configure(host,host,d);t.after(()=>w.stop());await w.tick();
    return {w,f};
  };
  const {f,w}=await run("claude-code","proj/session.jsonl");
  const input={type:"assistant",sessionId:"cl",cwd:root,message:{id:"b1",model:"claude-test",usage:{input_tokens:10,output_tokens:3},
    content:[{type:"tool_use",id:"cl1",name:"Read",input:{file_path:note}}]}};
  const output={type:"user",sessionId:"cl",message:{content:[{type:"tool_result",tool_use_id:"cl1",is_error:false,content:"界"}]}};
  const before=Buffer.from(JSON.stringify(input)+"\n"+JSON.stringify(output)+"\n");
  fs.appendFileSync(f,before.subarray(0,before.length-6));await w.tick();
  assert.equal(j.list().find(e=>e.call==="cl1").state,"running");
  fs.appendFileSync(f,before.subarray(before.length-6));await w.tick();
  assert.equal(j.list().find(e=>e.call==="cl1").state,"success");
  fs.writeFileSync(f,before);await w.tick();assert.equal(j.list().filter(e=>e.call==="cl1").length,1);
  const g=await run("gemini-cli","proj/chats/session-a.json");
  const snapshot={sessionId:"g",directories:[root],messages:[1,2].map(id=>({type:"gemini",id:"m"+id,model:"gemini-sample",
    toolCalls:[{name:"read_file",id:"gem"+id,args:{file_path:note},status:"success"}]}))};
  fs.writeFileSync(g.f,JSON.stringify(snapshot));await g.w.tick();
  fs.writeFileSync(g.f,JSON.stringify(snapshot,null,2));await g.w.tick();
  assert.equal(j.list().filter(r=>r.actor==="gemini-cli"&&r.path===note).length,2);
  const cu=await run("cursor","project/agent-transcripts/s1/s1.jsonl");
  const item={role:"assistant",cwd:root,conversation_id:"c",message:{content:[{type:"tool_use",id:"cu-op",name:"Read",input:{file_path:note}}]}};
  fs.appendFileSync(cu.f,JSON.stringify(item)+"\n"+JSON.stringify({role:"user",conversation_id:"c",
    message:{content:[{type:"tool_result",tool_use_id:"cu-op",is_error:false}]}})+"\n");await cu.w.tick();
  assert.equal(j.list().find(r=>r.call==="cu-op").state,"success");
  assert.equal(j.summary().usage.total,13);assert.doesNotMatch(JSON.stringify(j.receipts()),/界/);
});
test("24 · speed follows elapsed timestamps, preserving all original events and ties",()=>{
  for(const speed of [0.5,1,2,1200]){
    let clock=0;
    const player=Object.assign(Object.create(m.OperationReplay.prototype),{rows:[0,500,500,1200000].map((at,id)=>({at,id})),
      frame:0,anchor:0,cursor:0,speed,now:()=>clock,draw(){},coverage:{setText(){}}});
    clock=499/speed;player.advanceClock();assert.equal(player.frame,0);
    clock=501/speed;player.advanceClock();assert.equal(player.frame,2);
    clock=1200001/speed;player.advanceClock();assert.equal(player.frame,3);
    assert.deepEqual(player.rows.map(e=>e.id),[0,1,2,3]);
  }
});

test("11/23 · split rename waits for both actual revisions before reporting a zero-line delta",t=>{
  for(const same of [true,false]){
    const j=ledger(t),at=Date.now(),v={at,actor:"unknown",via:"vault"};
    const [src]=j.ingest(v,{op:"delete",path:"Draft/Old.md"});
    j.enrichEffect(src.id,{beforeHash:"left",added:0,removed:3},false);
    const [dst]=j.ingest(v,{op:"create",path:note});
    j.ingest(ctx({at}),finish("FileChange",{id:"motion",changes:{[path.join(root,"Draft","Old.md")]:{type:"update",move_path:file}}}));
    assert.equal(j.list().length,1);assert.equal(j.list()[0].added,undefined);
    j.enrichEffect(dst.id,{afterHash:same?"left":"other",added:3,removed:0},false);
    const [result]=j.list();
    assert.equal(j.list().length,1);
    assert.deepEqual([result.op,result.added,result.removed],["rename",same?0:undefined,same?0:undefined]);
  }
});
