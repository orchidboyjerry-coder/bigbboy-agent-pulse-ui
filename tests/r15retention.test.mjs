import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {build} from "esbuild";
const {outputFiles}=await build({
  stdin:{
    contents:["sessionStore","types","scanReads","phase4InsightsRuntime","localCodingAgentWatcher"]
      .map(k=>'export * from "./src/'+k+'";').join("\n")+'\nexport {TFile} from "obsidian";',
    resolveDir:process.cwd()
  },
  bundle:true,platform:"node",format:"esm",write:false,
  alias:{obsidian:path.resolve("tests/fixtures/obsidian-stub.js")}
});
const {TFile,DEFAULT_SETTINGS,SessionStore,LocalCodingAgentWatcher,Phase4InsightsRuntime,invalidateObservation}=
  await import("data:text/javascript;base64,"+Buffer.from(outputFiles[0].text+"\n//# sourceURL=retention.mjs").toString("base64"));
const old=globalThis.window;globalThis.window=globalThis;
test.after(()=>{globalThis.window=old});
const bot={id:"qa",name:"QA",duty:"",color:"#868686",avatarUrl:"",accentRgb:"5,5,5"};
function host(t) {
  let demo=false;
  const files=new Map(["a.md","b.md","c.md"].map(p=>[p,new TFile(p)]));
  const app={vault:{getMarkdownFiles:()=>[...files.values()],getAbstractFileByPath:p=>files.get(p)??null},
    metadataCache:{resolvedLinks:{},getFileCache:()=>({})}};
  const settings={...DEFAULT_SETTINGS,agents:[bot],language:"zh",protectedPaths:[],nodeHeat7d:{}};
  const store=new SessionStore(app,{
    getSettings:()=>settings,isFrozen:()=>false,saveSettings:async()=>{},isTestLoopRunning:()=>demo,
    onSessionEvent(){},onStateChanged(){},onHandoff(){}
  });
  t.after(()=>store.destroy());
  return {store,settings,files,app,changeDemo(v){demo=v}};
}

test("R15 hover and focus share ranking across frames, respecting demo, deletion, rename and new activity",t=>{
  const {store,changeDemo}=host(t);
  const history=store.nodeTouchHistory;
  for(let i=0;i<4096;i++)history.set("note"+i+".md",[{botId:bot.id,ts:i+1}]);
  let rankings=0;
  const entries=history.entries.bind(history);
  history[Symbol.iterator]=()=>{rankings++;return entries()};
  for(let i=0;i<240;i++){
    const paths=store.getRecentNodesForBot(bot.id,i%2?6:24);
    assert.equal(paths.length,i%2?6:24);
    assert.equal(paths[0],"note4095.md");
    paths.shift();
  }
  t.diagnostic("history traversals for 240 hover/focus queries: "+rankings);
  assert.equal(rankings,1);
  store.handleNoteRenamed("note4095.md","renamed.md");
  assert.equal(store.getRecentNodesForBot(bot.id)[0],"renamed.md");
  store.handleNoteDeleted("renamed.md");
  assert.equal(store.getRecentNodesForBot(bot.id)[0],"note4094.md");
  changeDemo(true);
  assert.deepEqual(store.getRecentNodesForBot(bot.id),[]);
  changeDemo(false);
  store.handleEvent({bot_id:bot.id,task_id:"read",phase:"start",state:"reading",input_path:"b.md"});
  assert.equal(store.getRecentNodesForBot(bot.id)[0],"b.md");
  assert.equal(store.getRecentNodesForBot(bot.id,64).length,64);
});

test("R15 seven-day heat never enumerates the entire book per signal",t=>{
  const {store,settings}=host(t);
  let walks=0;
  const now=Date.now(),week=7*86400000;
  const table=Object.fromEntries(Array.from({length:2000},(_,i)=>["p"+i,{ts:now,r:1,w:0}]));
  table.expired={ts:now-week-1,r:100,w:1};
  table.near={ts:now-week+5000,r:1,w:0};
  settings.nodeHeat7d=new Proxy(table,{ownKeys(t){walks++;return Reflect.ownKeys(t)}});
  for(let i=0;i<240;i++)store.recordNodeHeat("a.md","read",now+i);
  t.diagnostic("heat table enumerations for 240 updates: "+walks);
  assert.equal(walks,1);
  assert.equal(table["a.md"].r,240);
  assert.equal(table.expired,undefined);
  store.recordNodeHeat("b.md","write",now+61000);
  assert.equal(walks,2);assert.equal(table.near,undefined);
  assert.equal(store.getNodeHeatMap().get("b.md"),1.6);
});

test("R15 continuous demo keeps a bounded synthetic link sample without discarding real suggestions",t=>{
  const {store,changeDemo}=host(t);
  for(let i=0;i<2;i++)store.trackCoOccurrence("qa",{isTest:false,taskId:"real"},i,["a.md"],["b.md"]);
  const live=store.getMissingLinkCandidates();
  assert.equal(live.length,1);
  changeDemo(true);
  for(let i=0;i<3000;i++)store.trackCoOccurrence("qa",{isTest:true,taskId:"s"+i},i,["demo"+i+".md"],["c.md"]);
  t.diagnostic("synthetic pairs retained for 3000 distinct events: "+store.testMissingLinks.size);
  assert.equal(store.testMissingLinks.size,120);
  assert.ok(store.testMissingLinks.has("demo2999.md->c.md"));
  store.clearTestBucket();changeDemo(false);
  assert.deepEqual(store.getMissingLinkCandidates(),live);
  store.handleNoteDeleted("a.md");
  assert.deepEqual(store.getMissingLinkCandidates(),[]);
});

test("R15 periodic analysis reuses only current, successfully completed vault metadata",async t=>{
  const {app,files}=host(t);
  let calls=0,resolve,fail=false;
  const settings={phase4SimilarNotes:false,phase4GotchaRadar:true};
  const rt=new Phase4InsightsRuntime(app,()=>settings,()=>{});
  app.metadataCache.on=(_event,cb)=>resolve=cb;
  app.metadataCache.offref=()=>{};
  app.vault.cachedRead=async()=>{if(fail)throw Error("busy");return "A note"};
  app.vault.getMarkdownFiles=()=>{calls++;return [...files.values()]};
  rt.start();
  t.after(()=>rt.stop());
  for(let i=0;i<13;i++)await rt.scan(true);
  t.diagnostic("full enumerations across 13 scheduled scans: "+calls);
  assert.equal(calls,1);
  await rt.scan();assert.equal(calls,2);
  settings.exemptFolders=["archive"];await rt.scan(true);assert.equal(calls,3);
  resolve();await rt.scan(true);assert.equal(calls,4);
  invalidateObservation(app,files.get("b.md"));fail=true;
  await rt.scan(true);assert.equal(calls,5);
  fail=false;await rt.scan(true);assert.equal(calls,6);
  await rt.scan(true);assert.equal(calls,6);
});

test("R15 non-Codex watchers drop dormant byte buffers and expire log cursors",async t=>{
  const {app}=host(t);
  let lists=0;
  app.vault.getMarkdownFiles=()=>{lists++;return []};
  const watch=new LocalCodingAgentWatcher(app,()=>{});
  t.after(()=>watch.stop());
  for(let i=0;i<60;i++)watch.consume("claude",["", "{}",'{"is_error":true}']);
  t.diagnostic("vault enumerations for 60 batches without .md paths: "+lists);
  assert.equal(lists,0);
  watch.consume("aider",["a.md","b.md"]);
  assert.equal(lists,1);
  const now=Date.now(),tr={seenAt:now-60000,offset:1024,remainder:Buffer.from("中文")};
  watch.tracked.set("recent",tr);
  for(let i=0;i<600;i++)watch.tracked.set("old"+i,{offset:i,seenAt:now-7*3600000});
  await watch.scan();
  assert.equal(watch.tracked.size,1);assert.equal(tr.offset,1018);assert.equal(tr.remainder,undefined);
});
