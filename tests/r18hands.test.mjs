import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/handWatcher.ts"], platform: "node", bundle: true, format: "esm", write: false,
  alias: { obsidian: path.resolve("tests/fixtures/obsidian-stub.js") }
});
const { HandWatcher, findHandSessions } = await import("data:text/javascript;base64," +
  Buffer.from(bundle.outputFiles[0].text + "\n//# sourceURL=synthetic-hand-sessions.mjs").toString("base64"));

const row = record => JSON.stringify(record) + "\n";
function fixture(t, id, product) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"bbp-hand-"));
  const base=path.join(root,"vault"), emitted=[];
  const note="Folder/Example.md";
  const file={path:note,extension:"md"};
  const app={vault:{adapter:{getBasePath:()=>base},getAbstractFileByPath:q=>q===note?file:null}};
  const watcher=new HandWatcher(app,x=>emitted.push(x),()=>[] ,()=>"en");
  const make=(relative,body)=>{
    const p=path.join(root,relative);
    fs.mkdirSync(path.dirname(p),{recursive:true});
    fs.writeFileSync(p,body);
    return p;
  };
  watcher.configure(id,product,root);
  t.after(()=>{
    watcher.stop();
    if(path.dirname(root)===path.resolve(os.tmpdir()) && path.basename(root).startsWith("bbp-hand-"))
      fs.rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:60});
  });
  return {watcher,emitted,root,base,note,make};
}

test("R18 Claude Code starts at EOF and needs a successful matching tool result for a real vault target",async t=>{
  const {watcher,emitted,root,base,note,make}=fixture(t,"claude-code","Claude Code");
  const file=make("project/thread.jsonl",row({type:"error"}));
  make("project/credentials.jsonl",row({type:"user"}));
  make("project/history.jsonl",row({type:"error"}));
  assert.deepEqual(await findHandSessions("claude-code", root),[file]);
  await watcher.tick();
  assert.deepEqual(emitted,[]);
  const start={type:"assistant",cwd:base,message:{content:[{type:"tool_use",id:"x",name:"Edit",input:{file_path:note,new_string:"NEVER_KEEP_TEXT"}}]}};
  const finish={type:"user",message:{content:[{type:"tool_result",tool_use_id:"x",is_error:false,content:"NEVER_KEEP_TEXT"}]}};
  fs.appendFileSync(file,row(start));
  await watcher.tick();
  assert.equal(emitted[0].state,"thinking");
  assert.deepEqual(emitted[0].targets,[]);
  fs.appendFileSync(file,row(finish));
  await Promise.all([watcher.tick(),watcher.tick()]);
  assert.equal(emitted.length,2);
  assert.equal(emitted[1].observerName,"Claude Code");
  assert.equal(emitted[1].state,"writing");
  assert.deepEqual(emitted[1].targets.map(x=>[x.query,x.mode]),[[note,"write"]]);
  fs.appendFileSync(file,row(start)+row({type:"user",message:{content:[{...finish.message.content[0],is_error:true}]}}));
  await watcher.tick();
  assert.equal(emitted.at(-1).state,"error");
  assert.deepEqual(emitted.at(-1).targets,[]);
  assert.ok(!JSON.stringify(emitted).includes("NEVER_KEEP_TEXT"));
  assert.ok(!JSON.stringify(emitted).includes(root));
});

test("R18 Gemini CLI tracks current JSONL and old snapshot metadata without matching other paths by basename",async t=>{
  const {watcher,emitted,root,base,note,make}=fixture(t,"gemini-cli","Gemini CLI");
  const folder="project/chats/";
  const old=make(folder+"session-old.json",JSON.stringify({messages:[{id:"cold",type:"error"}]}));
  const current=make(folder+"session-live.jsonl",row({sessionId:"test"}));
  make("project/checkpoints/session-change.json",'{"type":"error"}');
  assert.deepEqual((await findHandSessions("gemini-cli",root)).sort(),[old,current].sort());
  await watcher.tick();
  const read=(f,id)=>({type:"gemini",id,toolCalls:[{name:"read_file",id,args:{file_path:f},status:"success"}]});
  fs.writeFileSync(old,JSON.stringify({directories:[base],messages:[read(note,"job")]},null,2));
  await watcher.tick();
  assert.deepEqual(emitted.map(s=>[s.observerName,s.targets[0].query,s.targets[0].mode]),[["Gemini CLI",note,"read"]]);
  const elsewhere=path.join(root,"Other",path.basename(note));
  fs.appendFileSync(current,row(read(elsewhere,"other")));
  await watcher.tick();
  assert.deepEqual(emitted.at(-1).targets,[]);
  fs.appendFileSync(current,row({type:"user",content:"write_file Folder/Example.md NEVER_KEEP_TEXT"}));
  await watcher.tick();
  assert.equal(emitted.at(-1).state,"thinking");
  assert.deepEqual(emitted.at(-1).targets,[]);
  assert.ok(!JSON.stringify(emitted).includes("NEVER_KEEP_TEXT"));
});

test("R18 Cursor transcript changes stay generic without tool metadata; stopped or empty sources are silent",async t=>{
  const {watcher,emitted,root,make}=fixture(t,"cursor","Cursor");
  const plain=make("project/agent-transcripts/id/id.txt","initial");
  const messages=make("project/agent-transcripts/id/id.jsonl",row({role:"assistant"}));
  const other=make("project/unrelated.txt","initial");
  await watcher.tick();
  fs.appendFileSync(plain,"write_file Folder/Example.md DO_NOT_KEEP");
  fs.appendFileSync(other,"write_file Folder/Example.md");
  await watcher.tick();
  assert.deepEqual(emitted.map(s=>[s.state,s.targets]),[["thinking",[]]]);
  const msg=Buffer.from(row({role:"user",message:{content:[{type:"text",text:"DO_NOT_KEEP 字"}]}}));
  fs.appendFileSync(messages,msg.subarray(0,msg.length-6));
  await watcher.tick();
  assert.equal(emitted.length,1);
  fs.appendFileSync(messages,msg.subarray(msg.length-6));
  await watcher.tick();
  assert.equal(emitted.length,2);
  assert.deepEqual(emitted[1].targets,[]);
  assert.ok(!JSON.stringify(emitted).includes("DO_NOT_KEEP"));
  fs.appendFileSync(messages,row({role:"assistant"}));
  const pending=watcher.tick();
  watcher.stop();
  await pending;
  const empty=path.join(root,"empty");fs.mkdirSync(empty);
  watcher.configure("cursor","Cursor",empty);
  await watcher.tick();
  assert.deepEqual(await findHandSessions("cursor",empty),[]);
  assert.equal(emitted.length,2);
});
