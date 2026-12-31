import test from "node:test";
import assert from "node:assert/strict";

export function r09BizCases({mod,panelVault,answer,vault,drain}) {
  const raw = [
    "| 库别 | 交接号 | 送达数 | 破损数 | 可用数 |",
    "|---|---|---:|---:|---:|",
    "| 东库 | A【S1:1|东库交接号】 | 47 只 | 8 只 | 39 只 |",
    "| 西库 | B【S2:1|西库交接号】 | 42 只 | 6 只 | 36 只 |",
    "| 合计 | — | 89 只 | 14 只 | 75 只 |",
    "", "凭据【S3:1|交接凭据】",
  ].join("\n");
  const guarded = raw.replaceAll(/(【S[12]:1)\|/g,"$1\\|");
  const body = text=>mod.artifactBody("交接",text,"UTC",["A.md","B.md","C.md"]).split("\n\n").slice(3).join("\n\n").slice(0,-1);
  test("R09 preserve table column boundaries without altering original citation offsets",()=>{
    assert.equal(body(raw),guarded);
    assert.equal(body(guarded),guarded);
    const quote = t=>mod.citations(t).map(({index,line,quote})=>[index,line,quote]);
    assert.deepEqual(quote(raw),[[0,1,"东库交接号"],[1,1,"西库交接号"],[2,1,"交接凭据"]]);
    assert.deepEqual(quote(guarded),quote(raw));
    for(const mark of mod.citations(raw)) assert.ok(raw.includes(mark.token));
  });
  test("R09 aligned and borderless tables handle nested quoted pipes, CRLF and escaped pipes",()=>{
    const value="说明【S2:L3|📦】 | 值\r\n---|:---:\r\n【S1:2||A|B|】 | 39\r\n【S1:2｜A\\|B】 | 36";
    const want="说明【S2:L3\\|📦】 | 值\r\n---|:---:\r\n【S1:2\\|\\|A\\|B\\|】 | 39\r\n【S1:2｜A\\|B】 | 36";
    assert.equal(body(value),want);
    assert.equal(body(want),want);
  });
  test("R09 preserve non-table text, literal code and ordinary cell separators",()=>{
    for (const text of [
      "正文 | 【S1:1|甲】\n\n单行【S2:1|乙】",
      "A | B | C\n:-|--\n【S1:1|甲】 | 2",
      "    | A | B |\n    | - | - |\n    | 【S1:2|甲】 | 39 |",
      "| A | B |\n| - | - |\n| 12 | 4 |\n\n【S1:1|乙】",
    ]) assert.equal(body(text),text);
    for(const text of ["```md\n"+raw+"\n```","~~~md\n"+raw+"\n~~~","![[x]]\n"+raw]) {
      assert.ok(body(text).includes("\n"+text+"\n"));
      assert.ok(body(text).startsWith("~~~"));
    }
  });
  for (const hash of [false,true]) {
    test("R09 ambiguous host destination only blocks actual links / "+(hash?"hash fallback":"wiki link"),async t=>{
      const a=panelVault(t), source=a.make(hash?"交接#甲.md":"交接甲.md","东库交接号"), other=a.make("交接.md","other");
      a.app.metadataCache={getFirstLinkpathDest:()=>other};
      a.app.fileManager={getNewFileParent:()=>({path:"/"})};
      a.app.vault.getAllFolders=()=>[];
      a.app.vault.create=async (p,b)=>a.make(p,b);
      a.ui.compose([source],true);await a.settle();a.click("t1p-cx-send");await a.settle();
      const task=a.ui.tasks.rows[0];
      a.v.final(task,"completed",answer(raw));
      const prev=Object.getOwnPropertyDescriptor(globalThis,"navigator");
      let copied;
      Object.defineProperty(globalThis,"navigator",{configurable:true,value:{clipboard:{writeText:async text=>{copied=text}}}});
      try{a.click("Copy answer");await a.settle();assert.equal(copied,raw)}
      finally{if(prev)Object.defineProperty(globalThis,"navigator",prev);else delete globalThis.navigator}
      a.click("t1p-artifact-action");await a.settle();
      const save=a.elements.find(e=>e.cls.includes("t1p-result-create"));
      assert.equal(save.disabled,!hash);
      if(!hash)return;
      const shown=a.elements.find(e=>e.cls.includes("result-preview")).text;
      assert.ok(shown.includes(guarded)&&shown.includes("` 交接#甲.md `"));
      assert.ok(!shown.includes("[[交接")&&!shown.includes("%23"));
      save.click();await a.settle();
      assert.equal(a.files.get(task.artifact.path).body,shown);
      assert.equal(task.answer,raw);
      assert.equal(a.sent().length,1);
    });
  }
  test("R09 installed host shares concurrent checks and revalidates an idle draft without double dispatch",async t=>{
    t.mock.timers.enable({apis:["setTimeout"]});
    const v=vault(t),dial=v.tasks.dial;
    let connects=0;
    v.tasks.dial=(event,lost,path)=>{assert.equal(path,undefined);connects++;return dial(event,lost,path)};
    await Promise.all([v.tasks.check(),v.tasks.check()]);
    assert.equal(connects,1);
    const d=v.draft(),reads=v.count("account/read");
    t.mock.timers.tick(46000);
    assert.equal(v.tasks.verified,false);
    const task=v.tasks.start(d);
    assert.equal(v.tasks.start(d),task);
    await drain();
    assert.equal(connects,2);
    assert.ok(v.count("account/read")>reads);
    assert.equal(v.count("turn/start"),1);
    v.final(task);
    assert.equal(task.state,"completed");
  });
  test("R09 pin only the selected route before yielding even when every file clock is identical",async t=>{
    const a=panelVault(t),left=a.make("A.md","a"),right=a.make("B.md","b"),mid=a.make("M.md","old");
    const links={"A.md":{"M.md":1},"M.md":{"B.md":1}};
    for(let i=0;i<2050;i++)links["A.md"][a.make("unused"+i+".md","x").path]=1;
    a.app.metadataCache={resolvedLinks:links};
    const identities=new Map([["A.md",1n],["B.md",2n],["M.md",3n]]), checked=new Set();
    a.app.vault.adapter.getFullPath=p=>p;
    const previous=globalThis.window;
    globalThis.window={require:()=>({statSync:p=>{
      checked.add(p);
      return {isFile:()=>true,dev:1n,ino:identities.get(p),size:3n,birthtimeNs:1n,ctimeNs:1n,mtimeNs:1n};
    }})};
    t.after(()=>{globalThis.window=previous});
    a.ui.pair("route",[left,right]);
    assert.deepEqual(checked,new Set(identities.keys()));
    identities.set("M.md",4n);
    mid.body="new";
    await new Promise(r=>setTimeout(r,12));await a.settle();
    assert.ok(!a.elements.some(el=>el.tag==="input"));
    assert.equal(a.sent().length,0);
  });
}
