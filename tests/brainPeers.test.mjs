import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {once} from "node:events";
import {build} from "esbuild";

const compiled=await build({stdin:{resolveDir:process.cwd(),contents:[
  "evidenceLedger","eventServer","localAudit","brainPeers","hostProfiles","peerRail","pulseKernel","operationI18n"
].map(n=>'export * from "./src/'+n+'"').join('\n')},bundle:true,platform:"node",format:"esm",write:false,
 alias:{obsidian:path.resolve("tests/fixtures/obsidian-stub.js")},external:["electron"]});
const m=await import("data:text/javascript;base64,"+Buffer.from(compiled.outputFiles[0].text+"\n//# sourceURL=brain-peers.mjs").toString("base64"));
globalThis.window={setTimeout,clearTimeout};
const trap="PRIVATE_BODY_CANNOT_APPEAR";
const root=path.resolve(os.tmpdir(),"Sample notes");
function temp(t){
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"pulse-peer-"));
 t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d;
}
function ledger(t){
 const j=new m.EvidenceLedger(root,".obsidian",process.platform==="win32");
 t.after(()=>j.close());return j;
}
function inventory(t,j,hosts=[]){
 const d=new m.BrainPeers({vault:{}},j,()=>hosts,()=>{});
 t.after(()=>d.stop());return d;
}
const info=(id,role="brain")=>({id,name:m.productName(id),role,detected:true,enabled:true,status:"connected",process:{count:1},evidence:["process"]});
const report=(j,owner,subagent,extra={})=>j.checkIn(owner,[{subagent,op:"read",status:"success",path:"Research/Note.md",...extra}]);

test("R02 child MCP metadata never opens log contents or attributes an operation to a file timestamp",async t=>{
 const dir=temp(t);
 for(const name of ["mcp-server-Obsidian-One.log","mcp-server-obsidian-two.log","mcp-server-drive.log","mcp-server-notes.log","mcp.log","renderer.log"])fs.writeFileSync(path.join(dir,name),trap);
 const F=fs.promises;
 const open=t.mock.method(F,"open",async()=>{throw Error("unexpected open")});
 const read=t.mock.method(F,"readFile",async()=>{throw Error("unexpected read")});
 const rows=await m.channelStamps({claude:[dir],chatgpt:[path.join(dir,"missing")]},[info("claude")]);
 assert.equal(open.mock.callCount(),0);assert.equal(read.mock.callCount(),0);
 assert.equal(rows.length,4);
 const channels=m.plan("trace-channel-files",{entries:rows,bindings:["mcp:claude:notes"],now:Date.now()});
 assert.equal(channels.length,3);
 assert.ok(channels.every(x=>x.state==="missing"&&x.metadata&&x.reads===0&&!x.path));
 assert.ok(channels.some(x=>x.name==="Obsidian-One"));assert.doesNotMatch(JSON.stringify(rows),new RegExp(trap));
 const j=ledger(t),d=inventory(t,j,[info("claude")]);
 await d.logsChanged({claude:[dir]});
 assert.equal(d.view.peers.length,2);assert.deepEqual(d.view.rays,[]);
 assert.equal(j.size,0);
 j.checkIn("claude",[{protocol:"mcp",channel:"Notes",connection:"connected"}]);d.refresh();
 assert.equal(d.view.peers.length,3);
 assert.equal(d.view.peers.find(r=>r.name.toLowerCase()==="notes").state,"connected");
});
test("R02 vault manifests identify AI plugins and independently confirm enablement without reading code, data or notes",async()=>{
 let enabled='["copilot","other"]';const read=[];
 const app={vault:{configDir:".custom",adapter:{
  list:async()=>({folders:["copilot","smart-connections","other","ghost","bigbboy-agent-pulse-ui"].map(id=>".custom/plugins/"+id)}),
  exists:async p=>!p.includes("/ghost/"),
  read:async p=>{
    read.push(p);if(p.endsWith("community-plugins.json"))return enabled;
    assert.match(p,/\/manifest\.json$/);
    const name=p.split("/")[2];
    return JSON.stringify({id:name,name,version:"1.0",description:["other","copilot","smart-connections"].includes(name)?"A tool":"AI tool"});
  }
 }}};
 let rows=await m.vaultPlugins(app);
 assert.deepEqual(rows.map(r=>[r.plugin,r.installed,r.enabled]),[["copilot",true,true],["smart-connections",true,false]]);
 enabled="invalid";
 rows=await m.vaultPlugins(app);
 assert.ok(rows.every(r=>r.enabled===undefined&&r.state==="missing"));
 assert.ok(read.every(f=>f.endsWith("community-plugins.json")||f.endsWith("manifest.json")));
});
test("R02 plugin discovery is never a claim on an unattributed physical change",t=>{
 const j=ledger(t),d=inventory(t,j);
 d.plugins=m.plan("trace-plugins",{installed:[{id:"similarity",name:"Similarity",description:"AI",main:true}],enabled:["similarity"]});
 j.ingest({actor:"unknown",via:"vault"},{op:"modify",path:"Research/Note.md"});
 d.refresh(true);
 assert.equal(j.list()[0].actor,"unknown");assert.equal(j.list()[0].evidence,"unknown");assert.equal(d.view.peers.length,1);
 assert.equal(d.view.peers[0].writes,0);assert.equal(d.view.rays.length,0);
 j.checkIn("external",[{plugin_id:"similarity",op:"write",path:"Research/Note.md",status:"success"}]);d.refresh();
 assert.equal(d.view.peers.length,1);assert.equal(d.view.peers[0].writes,1);assert.equal(d.view.rays.length,1);
 assert.equal(j.summary().total.writes,1);
 assert.equal(j.list().find(e=>e.applied).actor,"unknown");
 assert.ok(!j.list().find(e=>e.peer).applied);
});
test("R02 channel keys, direct callers and agents stay distinct while retries are idempotent and old links expire",t=>{
 const j=ledger(t),d=inventory(t,j),stamp=Date.now();
 const x={id:"op.1",at:stamp,body:trap,notes:trap,token:trap};
 report(j,"grok","research",x);report(j,"grok","research",x);
 report(j,"grok","editor",x);report(j,"claude","editor",x);
 j.checkIn("grok",[{op:"read",path:"Other/Note.md",status:"success"}]);
 d.refresh();
 assert.equal(d.view.peers.length,4);assert.equal(d.view.rays.length,4);assert.equal(j.list().length,4);
 assert.equal(j.summary(168,"","",Date.now(),"report:grok:editor").visible.length,1);
 assert.equal(j.summary().total.reads,undefined);
 assert.ok(d.view.peers.every(x=>x.reads===1));
 assert.doesNotMatch(JSON.stringify(j.list()),new RegExp(trap));
 d.refresh(false,stamp+14000);assert.equal(d.view.rays.length,0);
 assert.equal(j.live().length,0);
 const h=m.groupHosts([info("codex","hand")],d.view.peers);
 assert.equal(h.filter(x=>x.role==="brain").length,2);
 assert.ok(h.filter(x=>x.role==="brain").every(x=>x.evidence.includes("channel")));
});
test("R02 MCP connections, independent subagent, errors, withdrawal, stale reports and disabled parent",t=>{
 const j=ledger(t),claude=info("claude"),d=inventory(t,j,[claude]);
 const ch={protocol:"mcp",channel:"notes",path:"Research/Note.md"};
 report(j,"claude","",ch);d.refresh();
 assert.equal(d.view.peers.length,1);assert.equal(d.view.rays.length,1);
 j.checkIn("claude",[{protocol:"mcp",channel:"notes",connection:"disconnected"}]);d.refresh();
 assert.equal(d.view.rays.length,0);assert.equal(d.view.peers[0].state,"offline");
 report(j,"claude","Reader",{...ch,status:"failed"});d.refresh();assert.equal(d.view.rays.length,0);
 report(j,"claude","Reader",{...ch,id:"ok",status:"success"});d.refresh();
 assert.equal(d.view.peers.length,2);assert.equal(d.view.rays[0].id,"report:claude:reader");
 claude.enabled=false;d.refresh();assert.equal(d.view.peers.length,0);assert.equal(d.view.rays.length,0);
 const expired=ledger(t);expired.checkIn("grok",[{agent:"retired",path:"Research/Note.md",op:"read",at:Date.now()-92000,status:"success"}]);
 assert.deepEqual(m.plan("trace-peers",{reports:expired.reports(),now:Date.now()}).rays,[]);
});
test("R02 existing local receiver accepts authenticated check-ins only, no authority over notes",async t=>{
 const j=ledger(t),key="test-shared-identity",d=inventory(t,j);
 const server=new m.ConstellationEventServer({getAuthToken:()=>key,onEvent:()=>assert.fail("check-in went to a tool"),checkIn:rows=>j.checkIn("external",rows)});
 t.after(()=>server.stop());server.start(0);await once(server.server,"listening");
 assert.equal(server.server.address().address,"127.0.0.1");
 const url="http://127.0.0.1:"+server.getBoundPort()+"/check-in";
 const send=async(body,token=key,headers={})=>fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...headers},body:JSON.stringify(body)});
 const good={brain:"grok",subagent:"Reader",operation:"read",note:"Research/Note.md",status:"success",body:trap};
 assert.equal((await send(good,"wrong")).status,401);assert.equal((await send(good,key,{Origin:"https://example.invalid"})).status,403);
 assert.equal((await fetch(url)).status,405);
 for(const bad of [{}, {...good,note:"../outside.md"}, {...good,note:"//host/other.md"}, {...good,subagent:"sk-invalid"}, {...good,is_test:true}, {...good,actor:"local-edit",is_local_edit:true}]){
   const r=await send([good,bad]);assert.equal(r.status,400);
 }
 assert.equal(j.size,0);
 const result=await send([good,{plugin_id:"copilot",op:"write",path:"Other/Note.md",status:"success",text:trap}]);
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{ok:true,accepted:2});
 d.refresh();
 assert.deepEqual(new Set(d.view.peers.map(x=>x.id)),new Set(["report:grok:reader","plugin:obsidian:copilot"]));
 assert.ok(j.list().every(row=>row.evidence==="declared"&&!row.applied));
 assert.doesNotMatch(JSON.stringify(j.list()),new RegExp(trap));
});
test("R02 caller is bound to its own brain. Generic names do not replace client identity",async t=>{
 const j=ledger(t),dir=temp(t);
 const manager=new m.LocalAudit(j,()=>[info("grok")],()=>{},new m.ProfileManager(root,".obsidian",dir,{PATH:path.dirname(process.execPath)},process.execPath));
 manager.setBrain("grok",true);
 const target=new m.ConstellationEventServer({audit:manager,getAuthToken:()=>"",onEvent:()=>assert.fail()});
 t.after(()=>{target.stop();manager.stop()});target.start(0);await once(target.server,"listening");
 const identity=JSON.parse(fs.readFileSync(path.join(manager.profiles.directory,"channels.json"))).keys.grok;
 const request=(endpoint,data)=>fetch("http://127.0.0.1:"+target.getBoundPort()+endpoint,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+identity},body:JSON.stringify(data)});
 const r=await request("/check-in",{brain:"claude",agent_id:"a",op:"write",path:"Research/Note.md",status:"success"});
 assert.equal(r.status,200);
 assert.equal(j.list()[0].peer,"report:grok:a");assert.equal(j.list()[0].actor,"grok");
 const receipt=await request("/audit/mcp",{id:"m1",server:"obsidian-test",method:"tools/call",params:{name:"read_file",arguments:{path:"Other/Note.md"}},result:{isError:false}});
 assert.equal(receipt.status,200);assert.ok(j.list().some(row=>row.peer==="mcp:grok:obsidian-test"));
 manager.setBrain("grok",false);
 assert.equal((await request("/check-in",{op:"read",note:"Research/Note.md"})).status,401);
});
test("R02 luminous connections use the exact visible file, the actual child center and the current graph coordinates",t=>{
 const j=ledger(t),d=inventory(t,j);report(j,"claude","a");
 d.refresh();
 const host={getBoundingClientRect:()=>({left:20,top:40,width:750,height:540})};
 const rail=new m.PeerRail(host,()=>{});
 rail.view=d.view;
 const source={isConnected:true,closest:()=>null,parentElement:{getBoundingClientRect:()=>({left:60,right:190,top:100,bottom:150})},
 getBoundingClientRect:()=>({left:90,top:120,width:26,height:26})};
 rail.children.set("report:claude:a",source);
 const ctx=new Proxy({},{get:(_,k)=>()=>{}});
 const coords=new Map([["Other/Note.md",{x:200,y:200}]]);
 assert.equal(rail.draw(ctx,coords,Date.now(),false),false);
 coords.set("Research/Note.md",{x:360,y:248});
 assert.ok(rail.draw(ctx,coords,Date.now(),false));assert.equal(rail.lines.length,1);
 assert.deepEqual(rail.lines[0].from,{x:83,y:93});
 assert.deepEqual(rail.lines[0].to,{x:360,y:248});
 coords.set("Research/Note.md",{x:429,y:207});
 rail.draw(ctx,coords,Date.now(),true);assert.equal(rail.lines[0].to.x,429);
 assert.equal(rail.draw(ctx,coords,Date.now()+40000,false),false);
});
test("R02 child status labels localized in eight languages",()=>{
 for(const lang of ["zh","en","ja","ko","de","fr","es","pt"]){
   for(const k of ["checkIn","unknownWriter","vaultAI","enabled","disabled","connectionUnknown","checkinHelp","channelOnly","declaredCounts","copyEndpoint","noPeers"]){
    const word=m.tr(lang,k);assert.ok(word&&word!==k);
   }
 }
});
