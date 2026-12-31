import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { r09RepairCases } from "./r09repair.cases.mjs";
import { r09BizCases } from "./r09biz.cases.mjs";
import { r09StateCases } from "./r09state.cases.mjs";
import { r08Cases } from "./r08.cases.mjs";
import { r07Cases } from "./r07.cases.mjs";

export function r06Cases({ mod, vault, drain, answer, msg, botFixture, pauseRpc }) {
  const { TFile, Modal, ButtonComponent, FuzzySuggestModal } = mod;
  // Minimal Obsidian controls. Click through the real TaskPanel/host callbacks.
  function panelVault(t) {
    const v = vault(t);
    const files = new Map(), registry = new Map(), saved = new Map();
    let picker;
    const make = (p, body) => { const f = Object.assign(new TFile(p),{body});files.set(p,f);return f; };
    const callbacks = new Map();
    const on = (name, f) => { callbacks.set(name, f); };
    const app = {
      vault: {
        getName:()=> "fixture", adapter:{getBasePath:()=>"/vault"}, on,
        getAbstractFileByPath:p=>files.get(p),getMarkdownFiles:()=>[...files.values()],
        read:async f=>f.body,
      },
      workspace:{ on,getActiveFile:()=>files.get("A.md") },
      loadLocalStorage:k=>saved.get(k),
      saveLocalStorage:(k,x)=>saved.set(k,structuredClone(x)),
    };
    const elements = [];
    function el(tag="",props={}) {
      const e={tag,text:props.text||"",cls:props.cls||"",value:"",disabled:false,
        createEl:(k,x)=>el(k,x),createDiv:x=>el("div",x),createSpan:x=>el("span",x),
        get textContent(){return this.text},setText(text){this.text=text;}, appendText(text){this.text+=text;},
        addClass(name){this.cls+=" "+name;},addClasses(names){this.cls=names.join(" ")},
        setAttribute(k,v){this[k]=v}, toggleClass(){},addEventListener(k,fn){this["on"+k]=fn},hide(){},show(){},focus(){},
        replaceChildren(){},empty(){this.text="";if(tag==="")elements.length=0;},querySelector:s=>s==="textarea"?elements.find(i=>i.tag==="textarea"):null,
        ownerDocument:{createElementNS:()=>({setAttribute(){}})}};
      elements.push(e);return e;
    }
    Object.assign(ButtonComponent.prototype,{
      setButtonText(text){this.buttonEl=el("button",{text});return this;},
      onClick(cb){this.buttonEl.click=()=>!this.buttonEl.disabled&&cb();return this;},
    });
    Object.assign(Modal.prototype,{
      open(){this.app=app;this.titleEl=el();this.modalEl=el();this.contentEl=el();this.onOpen();},
      close(){this.onClose();},
    });
    FuzzySuggestModal.prototype.open=function(){this.app=app;picker=this};
    const ui=new mod.CodexUI({app,addStatusBarItem:()=>el(),registerDomEvent(){},addCommand(c){registry.set(c.id,c)},registerEvent(){}},()=>"en",()=>{});
    ui.tasks.dial=v.tasks.dial;
    t.after(()=>ui.close());
    const click = name => {
      const b=elements.find(e=>e.tag==="button"&&(e.text===name||e.cls.includes(name)));
      assert.ok(b,"missing control "+name);return b.click();
    };
    const rename=(f,to)=>{const from=f.path;files.delete(from);f.path=to;files.set(to,f);callbacks.get("rename")?.(f,from);};
    const remove=(f)=>{files.delete(f.path);callbacks.get("delete")?.(f);};
    const sent=()=>v.calls.filter(c=>c.method==="turn/start").map(c=>c.p.input[0].text);
    const choose=f=>{click("Add a note");picker.onChooseItem(f);};
    const settle=async()=>{await drain();await drain()};
    return {v,ui,make,rename,remove,click,choose,files,app,callbacks,sent,settle,saved,elements,registry};
  }
  for (const mode of ["before-send","during-read","during-final-check","folder","replaced","deleted","reselected","same-title"]) {
    test("R06-01: selected file identity / "+mode,async t=>{
      const a=panelVault(t);
      const one=a.make("A.md","chosen-one"), two=a.make("notes/B.md","chosen-two"), x=a.make("X.md","unwanted-X");
      const paths=mode==="before-send"?[two.path]:[one.path,two.path];
      a.ui.compose(paths,true); await a.settle();
      const substitute=()=>{a.rename(two,"archive/C.md");a.rename(x,"notes/B.md")};
      if(mode==="before-send")substitute();
      if(mode==="during-read")a.app.vault.read=async f=>{if(f===one)substitute();return f.body};
      if(mode==="during-final-check"){
        const rpc=a.v.wire.request;
        a.v.wire.request=async(m,p)=>{const r=await rpc(m,p);if(m==="thread/start"){a.remove(two);a.rename(x,"notes/B.md")}return r};
      }
      if(mode==="folder"){
        a.files.delete(two.path);two.path="moved/B.md";a.files.set(two.path,two);
        a.callbacks.get("rename")({path:"moved"},"notes");a.rename(x,"notes/B.md");
      }
      if(mode==="replaced"||mode==="deleted"){a.remove(two);if(mode==="replaced")a.rename(x,"notes/B.md")}
      if(mode==="same-title")a.choose(a.make("else/B.md","same-title-selected"));
      if(mode==="reselected"){a.click("×");a.choose(a.make("new.md","explicit-new"))}
      a.click("t1p-cx-send");await a.settle();
      const items=a.sent();t.diagnostic(JSON.stringify({mode,sends:items.length,wrong:items.some(s=>s.includes("unwanted-X"))}));
      assert.ok(items.every(x=>!x.includes("unwanted-X")));
      if(["deleted","replaced","during-final-check"].includes(mode)){assert.equal(items.length,0);return;}
      assert.equal(items.length,1);assert.match(items[0],/chosen-two/);
      const task=a.ui.tasks.rows[0];
      assert.ok(task.paths.includes(two.path));
      if(mode==="before-send"||mode==="during-read")assert.match(items[0],/"title":"C.md"/);
      if(mode==="same-title")assert.match(items[0],/same-title-selected/);
      if(mode==="reselected"){assert.match(items[0],/explicit-new/);assert.doesNotMatch(items[0],/chosen-one/);}
    });
  }

  test("R06-S01 F01: confined new Markdown note, portable names, protected paths, literal untrusted result",()=>{
    assert.equal(mod.artifactPath("参考/最新","春季小结.md",[]),"参考/最新/春季小结.md");
    for(const [dir,file] of [["",""],["../a","x"],[".obsidian","a"],["A","x/y"],["","a:b"],["","x."],["","CON.md"],["/","r"],["","[bad]"],["","one\\b"],["","a\nb"]])
      assert.throws(()=>mod.artifactPath(dir,file,[]),/badTitle/);
    assert.throws(()=>mod.artifactPath("ReadOnly","ok",["readonly"]),/blocked/);
    assert.throws(()=>mod.artifactPath("项目/12345678-abcd-abcd-abcd-123456789abc","ok",[]),/blocked/);
    const text="![[other]]\n<script>test</script>\n~~~~\n[run](obsidian://something)\n~~~\n![](https://example.invalid)";
    const body=mod.artifactBody("安全",""+text,"test UTC",["east/同名.md","west/同名.md"],"bad/url");
    assert.ok(body.includes("- S1 · [[east/同名]]\n- S2 · [[west/同名]]"));
    assert.ok(body.includes("\n~~~~~text\n"+text+"\n~~~~~\n"));
    assert.doesNotMatch(body,/bad\/url/);
    assert.throws(()=>mod.artifactBody("X","C:\\Users\\private\\file","",["A.md"]),/sensitive/);
    assert.throws(()=>mod.artifactBody("X","safe","",["../bad.md"]),/missingSource/);
  });

  test("R06-S01 F01+06: cancel, collision, refused write, single create, no source edit, manual edits retained",async t=>{
    const a=panelVault(t),source=a.make("A.md","no edits"),born=[],writes=[];
    a.ui.graph={created:(f,s)=>born.push([f,s]),highlight(){},protectedPaths:()=>[]};
    a.app.fileManager={getNewFileParent:()=>({path:"/"})};
    let refuse=true;
    Object.assign(a.app.vault,{getAllFolders:()=>[],create:async(p,x)=>{
      if(refuse)throw Error("read only");writes.push(p);assert.equal(a.files.has(p),false);return a.make(p,x);
    }});
    a.ui.compose([source],true);await a.settle();a.click("t1p-cx-send");await a.settle();
    const task=a.ui.tasks.rows[0];a.v.final(task,"completed",answer("all text"));
    const open=async()=>{a.click("t1p-artifact-action");await a.settle();assert.ok(a.ui.saving)};
    await open();a.ui.saving.close();assert.deepEqual(born,[]);a.ui.panel.update(task);
    await open();
    const field=a.elements.find(x=>x.cls==="t1p-result-name"),save=a.elements.find(x=>x.cls.includes("t1p-result-create"));
    field.value="A";field.oninput();assert.equal(save.disabled,true);
    field.value="Result";field.oninput();assert.equal(save.disabled,false);
    save.click();await a.settle();assert.deepEqual(born,[]);assert.ok(!task.artifact);
    a.app.workspace.getLeavesOfType=type=>type==="graph"?[{view:{containerEl:{offsetWidth:680,offsetHeight:590}}}]:[];
    refuse=false;save.click();save.click();await a.settle();
    assert.equal(a.ui.panel,undefined,"successful create must uncover the graph");
    assert.equal(task.artifact.path,"Result.md");assert.equal(born.length,1);
    assert.equal(born[0][1][0],source);assert.deepEqual(writes,["Result.md"]);
    const f=a.files.get("Result.md");assert.ok(f.body.includes("[[A]]")&&f.body.includes("all text"));
    f.body+="manual";a.rename(f,"moved/Report.md");assert.equal(task.artifact.path,f.path);
    let opened;a.app.workspace.getLeaf=()=>({openFile:async file=>{opened=file}});
    a.ui.history();await a.settle();a.click("t1p-cx-row");await a.settle();
    a.click("t1p-artifact-action");await a.settle();assert.equal(opened,f);
    assert.ok(f.body.endsWith("manual"));assert.equal(source.body,"no edits");assert.equal(a.sent().length,1);
  });

  test("R06-S01 F02: exact scoped quote requires a valid source, line, unique text and more than a number",()=>{
    const text="A 128\n中段 128\n重合内容\n重合内容",src={file:{},state:"unchanged",offset:100,text};
    const refs=mod.citations("【S1:2|中段 128】【S2:1|A 128】【S1:3|重合内容】【S1:2|128】【S1】【S1:2|A 128】【S1:9|missing】");
    assert.equal(refs.length,7);
    assert.deepEqual(mod.verifyMark(refs[0],src),{state:"located",start:106,end:112});
    assert.deepEqual(refs.slice(1).map(m=>mod.verifyMark(m,m.index===0?src:undefined).state),
      ["unverified","noteOnly","noteOnly","noteOnly","unverified","unverified"]);
    assert.equal(mod.verifyMark(refs[0],{state:"changed",file:{}}).state,"changed");
    assert.equal(mod.verifyMark(refs[0],{state:"missingSource"}).state,"missingSource");
    assert.equal(mod.citations("no references at all").length,0);
  });

  function editorFixture(f){
    const before="outside-left-819\n", selected="选段 α + 😄\n|表格|40|\n~~~js\n1 < 2\n~~~\n- [ ] Test #1", after="\nother-786";
    const e={from:before.length,selected,selectionCount:1,getSelection(){return this.selected},
      listSelections(){return Array.from({length:this.selectionCount})},getCursor:()=>0,posToOffset(){return this.from},
      getValue(){return before+this.selected+after}};
    return {e,ctx:{file:f},before,selected,after};
  }
  test("R06-S01 F03+05: editor-menu and command preview send only the unsaved, multiline selection",async t=>{
    const a=panelVault(t),f=a.make("selected.md","unrelated-saved-copy"),{e,ctx,before,selected}=editorFixture(f);
    const command=a.registry.get("codex-send-selection");assert.ok(command.editorCheckCallback(true,e,ctx));
    const menu=new mod.Menu();a.callbacks.get("editor-menu")(menu,e,ctx);
    assert.equal(menu.items.length,1);menu.items[0].cb();await a.settle();a.rename(f,"folder/new.md");
    a.click("t1p-preview-toggle");await a.settle();
    assert.equal(a.sent().length,0);assert.equal(a.elements.find(el=>el.cls==="t1p-input-text").text,selected);
    a.click("t1p-cx-send");await a.settle();
    assert.equal(a.sent().length,1);
    const sent=a.sent()[0];assert.doesNotMatch(sent,/outside-left|other-786|unrelated-saved-copy|folder\//);
    const notes=JSON.parse(sent.split("<notes>\n")[1].split("\n</notes>")[0]);
    assert.deepEqual(notes,[{id:"S1",title:"new.md",text:selected,scope:"selection"}]);
    const task=a.ui.tasks.rows[0];
    assert.equal(task.origin,"selection");
    assert.equal(task.sources[0].range.offset,before.length);
    assert.equal(JSON.stringify([...a.saved.values()]).includes("Test #1"),false);
    assert.equal(mod.verifyMark(mod.citations("【S1:2||表格|40|】")[0],{file:f,state:"unchanged",text:selected,offset:before.length}).start,
      before.length+selected.indexOf("|表格"));
  });
  test("R06-S01 F03: empty, moved or multiple ranges, a different editor and detached note block submission",async t=>{
    const a=panelVault(t),f=a.make("A.md","other"),{e,ctx}=editorFixture(f);
    const cmd=a.registry.get("codex-send-selection");
    e.selected=" ";assert.equal(cmd.editorCheckCallback(false,e,ctx),false);
    e.selected="abc";e.selectionCount=2;assert.equal(mod.chooseText(e,f),undefined);
    e.selectionCount=1;const picked=mod.chooseText(e,f,()=>ctx.file);assert.ok(mod.selectionReady(picked));
    e.from++;assert.ok(!mod.selectionReady(picked));e.from--;e.selected="changed";assert.ok(!mod.selectionReady(picked));
    e.selected="abc";ctx.file=a.make("X.md","not authorized");assert.ok(!mod.selectionReady(picked));
    ctx.file=f;cmd.editorCheckCallback(false,e,ctx);await a.settle();a.remove(f);a.make("A.md","not authorized");a.click("t1p-cx-send");
    await a.settle();assert.equal(a.sent().length,0);
  });

  test("R06-S01 F04: box uses current CSS coordinates, clips hidden nodes, adds, removes and retains identities",t=>{
    const a=panelVault(t),g=new mod.NoteGraph(),f=a.make("A.md","A"),b=a.make("other/A.md","B"),c=a.make("C.md","C");
    const p=(x,y)=>({x,y}),points=new Map([[f.path,p(50,100)],[b.path,p(110,30)],[c.path,p(-5,12)],["file.png",p(18,19)],["#tag",p(10,20)]]);
    g.begin(5,p(162,155),false,null);
    const hits=(x,y)=>{g.box.b=p(x,y);g.hits(points,130,121,i=>a.files.get(i))};
    hits(-10,0);assert.deepEqual([...g.box.pending],[f,b]);
    points.set(b.path,p(135,30));hits(0,0);g.finish();assert.deepEqual([...g.selected],[f]);
    points.set(b.path,p(120,100));g.begin(7,p(130,120),true,null);hits(100,80);g.finish();
    assert.deepEqual([...g.selected],[f,b]);
    g.begin(8,p(50,100),false,f);hits(50,100);g.finish();assert.deepEqual([...g.selected],[b]);
    const substitute=a.make(b.path,"wrong");
    assert.ok(!g.selected.has(substitute));a.ui.compose([...g.selected],true);
    assert.ok(!a.ui.panel);assert.equal(a.sent().length,0);
  });

  test("R06-S01 F05: changed text after preview plus new question requires viewing the updated input",async t=>{
    const a=panelVault(t),f=a.make("A.md","old body"),second=a.make("dir/A.md","peer");
    a.ui.compose([f,second],true);await a.settle();a.click("t1p-preview-toggle");await a.settle();
    assert.ok(a.elements.some(e=>e.cls==="t1p-input-text"&&e.text==="old body"));assert.equal(a.sent().length,0);
    f.body="new body";const ask=a.elements.find(e=>e.tag==="textarea");ask.value="specific question";ask.oninput();
    a.click("t1p-cx-send");await a.settle();assert.equal(a.sent().length,0);
    assert.ok(a.elements.some(e=>e.cls==="t1p-input-text"&&e.text==="new body"));
    a.click("t1p-cx-send");await a.settle();
    assert.equal(a.sent().length,1);assert.match(a.sent()[0],/specific question/);assert.match(a.sent()[0],/new body/);
    assert.doesNotMatch(a.sent()[0],/old body/);
  });
  test("R06-S01 F05: preview is local, bounded by count and UTF-8 payload, secret locations only",async t=>{
    const a=panelVault(t),f=a.make("A.md","short");
    const prepare=(files,request="analysis")=>a.ui.tasks.prepare({files,paths:files.map(f=>f.path),request,id:"only"});
    const short=await prepare([f,f]);assert.equal(short.notes.length,1);
    assert.equal(short.wireBytes,Buffer.byteLength("[BBP:only]\n"+short.payload));
    await assert.rejects(prepare(Array.from({length:65},(_,i)=>a.make(i+".md","a"))),/tooMany/);
    f.body="中".repeat(180000);await assert.rejects(prepare([f]),/large/);
    f.body="password="+"k".repeat(24);await assert.rejects(prepare([f]),err=>err.field==="text"&&err.note===1&&!JSON.stringify(err).includes(f.body));
    await assert.rejects(prepare([f],f.body),err=>err.field==="request");
    assert.deepEqual(a.v.calls,[]);
  });


  test("R06-S01 F06: no fictitious node, no unresolved beam, finite pulse and filtered-graph exit",t=>{
    const a=panelVault(t),g=new mod.NoteGraph(),f=a.make("A.md","old"),note=a.make("new.md","[[A]]");
    const points=new Map([[f.path,{x:30,y:90}]]),calls=[],links={};
    a.app.metadataCache={resolvedLinks:links};let hidden=0;
    const ctx=new Proxy({createRadialGradient(){return {addColorStop(){}}}},{get:(obj,k)=>obj[k]||((...args)=>calls.push([k,...args]))});
    const draw=ms=>{calls.length=0;g.draw(ctx,a.app,points,ms,true,()=>8,600,500);return calls.filter(x=>x[0]==="lineTo").length};
    const start=Date.now();assert.equal(draw(start),0);assert.equal(calls.length,0);
    g.created(note,[f],()=>hidden++);g.created(note,[f],()=>hidden++);assert.equal(g.births.length,1);
    assert.equal(draw(start+120),0);assert.equal(g.births[0].start,undefined);
    points.set(note.path,{x:330,y:95});assert.equal(draw(start+240),0);assert.ok(g.births[0].start);
    links[note.path]={[f.path]:1};assert.equal(draw(start+800),1);
    assert.equal(draw(start+4200),0);assert.equal(g.active,false);assert.equal(hidden,0);
    g.accent([f.path,note.path],true);assert.equal(draw(start+4300),1);
    delete links[note.path];assert.equal(draw(start+4400),0);g.accent([]);assert.equal(g.active,false);
    g.created(note,[f],()=>hidden++);points.delete(note.path);draw(start+12000);draw(start+13000);
    assert.equal(hidden,1);assert.equal(g.active,false);assert.equal(points.size,1);assert.equal(a.sent().length,0);
  });

  test("R06-S01 F07: real direct, inbound, shortest path, cycle, attachment exclusion and cancellation",async()=>{
    const links={A:{B:1,X:1},B:{A:1,D:1},C:{B:1},D:{C:1},X:{E:1}},files=new Set("ABCDE");
    const find=(a,b)=>mod.linkPath(links,files,a,b);
    assert.deepEqual(await find("A","B"),[{from:"A",to:"B",forward:true,reverse:true}]);
    assert.deepEqual(await find("A","C"),[{from:"A",to:"B",forward:true,reverse:true},{from:"B",to:"C",forward:false,reverse:true}]);
    assert.equal(await find("A","E"),null);assert.equal(await find("A","X"),null);
    assert.equal(await mod.linkPath(links,files,"A","C",()=>true),null);
    const large=Object.fromEntries(Array.from({length:2500},(_,i)=>[String(i),{[i+1]:1}]));
    assert.equal((await mod.linkPath(large,new Set(Object.keys(large)),"0","2499")).length,2499);
  });

  test("R06-S01 F08: same bytes, rename, edit, remove, path reuse, unknown legacy, cross-session mismatch",async t=>{
    const a=panelVault(t),f=a.make("A.md","true");const stamp=mod.sourceStamp(f.path,mod.fileKey(a.app,f),f.body);
    const inspect=async(f,st=stamp)=>(await mod.inspectSource(a.app,f,st)).state;
    f.stat.mtime++;assert.equal(await inspect(f),"unchanged");
    a.rename(f,"moved/A.md");assert.equal(await inspect(f),"moved");
    f.body="edit";assert.equal(await inspect(f),"changed");assert.equal(await inspect(f,{}),"legacy");
    a.remove(f);assert.equal(await inspect(null),"missingSource");
    const replacement=a.make(f.path,"true");assert.equal(await inspect(replacement,{...stamp,key:"volume:file:born"}),"replaced");
    assert.equal(await inspect(replacement),"unverified");
  });

  test("R06-S01 F08: edits outside selection, unique relocation, ambiguous relocation and changed excerpt",async t=>{
    const a=panelVault(t),f=a.make("A.md","before selected after"),sel={file:f,from:7,text:"selected"};
    const stamp=mod.sourceStamp(f.path,mod.fileKey(a.app,f),sel.text,sel);
    const inspect=()=>mod.inspectSource(a.app,f,stamp);
    f.body+=" extra";assert.equal((await inspect()).state,"unchanged");
    f.body="insert "+f.body;assert.equal((await inspect()).offset,14);
    f.body+=" selected";assert.equal((await inspect()).state,"rangeLost");
    f.body="edited";assert.equal((await inspect()).state,"rangeLost");
    assert.equal(a.sent().length,0);
  });

  test("R06-S01 F08+10: fresh analysis has a new thread, explicit input and previous link, follow-up sends no notes",async t=>{
    const a=panelVault(t),f=a.make("A.md","old value");
    a.ui.compose([f],false);await a.settle();a.click("t1p-cx-send");await a.settle();
    const original=a.ui.tasks.rows[0];a.v.final(original,"completed",answer("old result"));
    f.body="fresh value";a.ui.panel.update(original);await a.settle();
    assert.equal(a.elements.find(e=>e.cls==="t1p-source-chip")["data-source-state"],"changed");
    assert.equal(a.sent().length,1);
    a.click("t1p-reanalyze");await a.settle();assert.equal(a.sent().length,1);
    a.click("t1p-preview-toggle");await a.settle();
    assert.equal(a.elements.find(e=>e.cls==="t1p-input-text").text,"fresh value");
    a.click("t1p-cx-send");await a.settle();
    const newest=a.ui.tasks.rows[0];assert.equal(newest.previous,original.id);assert.notEqual(newest.threadId,original.threadId);
    assert.equal(a.sent().length,2);assert.doesNotMatch(a.sent()[1],/old value|old result/);
    assert.match(a.sent()[1],/fresh value/);a.v.final(newest,"completed",answer("new result"));
    assert.equal(original.answer,"old result");assert.equal(newest.answer,"new result");
    a.click("Continue thread");await a.settle();const q=a.elements.find(e=>e.tag==="textarea");
    q.value="explain";q.oninput();a.click("t1p-cx-send");await a.settle();const follow=a.ui.tasks.rows[0];
    assert.equal(follow.parent,newest.id);assert.equal(follow.threadId,newest.threadId);
    assert.equal(a.sent().length,3);assert.doesNotMatch(a.sent()[2],/old value|fresh value|<notes>/);
  });

  test("R06-S01 F09: local comparison preserves duplicates, paths, Chinese, exact Markdown tasks and long text",async t=>{
    const shared="共同资料\nEnglish\n",left=shared+"English\n- [x] 中文",right=shared+"- [ ] 中文\n独有";
    const [a,b]=mod.compareLines(left,right);
    assert.deepEqual(a.map(x=>x.shared),[true,true,false,false]);
    assert.deepEqual(b.map(x=>x.shared),[true,true,false,false]);assert.ok(a[3].todo&&b[2].todo);
    assert.equal(mod.compareLines("a\n".repeat(7000),"b")[0].filter(x=>!x.shared).length,7000);
    const v=panelVault(t),one=v.make("东/记录.md",left),two=v.make("西/记录.md",right);
    v.ui.pair("compare",[one,two]);await v.settle();
    assert.deepEqual(v.elements.filter(e=>e.cls==="t1p-link-open").map(e=>e.text),[one.path,two.path]);
    assert.equal(v.v.calls.length,0);assert.equal(one.body,left);assert.equal(two.body,right);
  });

  test("R06-S01 F10: concurrent completions, per-node inbox and stored unread flags stay scoped",async t=>{
    const a=panelVault(t),one=a.make("A.md","left"),two=a.make("B.md","right");
    for(const f of [one,two]){
      a.ui.compose([f],false);await a.settle();a.click("t1p-cx-send");await a.settle();a.ui.panel.close();
    }
    const [b,c]=a.ui.tasks.rows;
    a.v.final(b,"completed",answer("answer B"));a.v.final(c,"completed",answer("answer A"));
    assert.equal(a.ui.tasks.list().filter(r=>r.unread).length,2);
    a.ui.history("A.md");await a.settle();
    assert.equal(a.elements.filter(e=>e.cls.includes("t1p-cx-row")).length,1);
    a.click("t1p-cx-row");await a.settle();
    assert.equal(c.unread,false);assert.equal(b.unread,true);assert.equal(a.v.count("thread/turns/list"),0);
    const stored=[...a.saved.entries()].find(([key])=>key.endsWith(":tasks"))[1];
    assert.deepEqual(stored.map(t=>t.unread),[true,false]);
    assert.ok(stored.every(t=>!t.answer));
    a.v.workspace("other");a.ui.history();await a.settle();
    assert.equal(a.ui.tasks.list().length,0);assert.ok(!a.elements.some(e=>e.text.includes("answer ")));
    assert.equal(a.sent().length,2);
  });


  test("R06-S01 F05: an OS file replacement under the same TFile and path cannot enter the request",async t=>{
    const a=panelVault(t),dir=fs.mkdtempSync(path.join(os.tmpdir(),"r06-swap-")),prev=globalThis.window;
    globalThis.window={require:createRequire(import.meta.url)};
    t.after(()=>{globalThis.window=prev;fs.rmSync(dir,{recursive:true,force:true})});
    const f=a.make("A.md","orig"),p=path.join(dir,f.path);fs.writeFileSync(p,f.body);
    a.app.vault.adapter.getFullPath=x=>path.join(dir,x);
    a.ui.compose([f],true);await a.settle();fs.renameSync(p,p+".old");fs.writeFileSync(p,"swap");f.body="swap";
    a.click("t1p-cx-send");await a.settle();
    assert.equal(a.sent().length,0);assert.equal(a.ui.tasks.rows[0].error,"sourceChanged");
  });
  test("R06-S01 F10: sending a simple draft after idle rechecks automatically and never retries",async t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:200000});
    const a=panelVault(t),f=a.make("A.md","body");a.ui.compose([f],true);await a.settle();
    const checks=a.v.count("account/read");t.mock.timers.tick(48000);
    assert.equal(a.ui.tasks.verified,false);a.click("t1p-cx-send");await a.settle();
    assert.ok(a.v.count("account/read")>checks);assert.equal(a.sent().length,1);
    a.v.final(a.ui.tasks.rows[0]);await a.settle();
    const task=a.ui.tasks.rows[0],dest=a.make("created.md","written");
    a.app.saveLocalStorage=()=>{throw Error("quota")};assert.equal(a.ui.tasks.rememberArtifact(task,dest),false);
    assert.equal(task.artifact.path,"created.md");assert.equal(task.error,"storage");assert.equal(a.sent().length,1);
  });


  test("R06-S01 F02+07: open evidence in an editor group while keeping the native graph visible",()=>{
    const graph={parent:{},view:{getViewType:()=>"graph",containerEl:{ownerDocument:{}}}};
    const peer={parent:{},view:{containerEl:{ownerDocument:graph.view.containerEl.ownerDocument,offsetWidth:260}}};
    const w={activeLeaf:graph,getLeavesOfType:()=>[peer],setActiveLeaf(l){this.activeLeaf=l},getLeaf:(kind,dir)=>[kind,dir]};
    assert.deepEqual(mod.reviewLeaf({workspace:w}),["tab",undefined]);assert.equal(w.activeLeaf,peer);
    w.activeLeaf=graph;peer.view.containerEl.offsetWidth=0;
    assert.deepEqual(mod.reviewLeaf({workspace:w}),["split","vertical"]);
  });

  test("R06-01: a file-menu callback cannot rebind after delete/recreate",async t=>{
    const a=panelVault(t),f=a.make("B.md","original"),menu=new mod.Menu();
    a.callbacks.get("file-menu")(menu,f);a.remove(f);a.make("B.md","unwanted-X");
    menu.items[0].cb();await a.settle();if(a.ui.panel)a.click("t1p-cx-send");await a.settle();
    assert.equal(a.sent().length,0);
  });
  test("R06-02: idle history and previously rendered actions cannot expose the previous user's text",async t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:100000});
    const a=panelVault(t);a.make("A.md","chosen");a.ui.compose(["A.md"],true);await a.settle();
    a.click("t1p-cx-send");await a.settle();const first=a.ui.tasks.rows[0];
    a.v.start(first);a.v.final(first,"completed",answer("private-old-answer"));
    a.ui.history();await a.settle();
    const row=a.elements.find(e=>e.cls==="t1p-cx-row");assert.ok(row);
    const count=a.v.count("account/read");t.mock.timers.tick(46000);a.v.user("second");
    row.click();await a.settle();
    t.diagnostic(JSON.stringify({freshReads:a.v.count("account/read")-count,oldShown:a.elements.some(e=>e.text==="private-old-answer")}));
    assert.ok(a.v.count("account/read")>count);
    assert.ok(!a.elements.some(e=>e.text==="private-old-answer"));
    assert.equal(first.answer,undefined);
    await assert.rejects(a.ui.tasks.openThread(first),/account/);
    a.v.user("first");await a.ui.tasks.check();a.ui.history();await a.settle();
    a.click("t1p-cx-row");await a.settle();
    assert.ok(a.elements.some(e=>e.text==="private-old-answer"));
    const copy=a.elements.find(e=>e.text==="Copy answer"),cont=a.elements.find(e=>e.text==="Continue thread");
    t.mock.timers.tick(46000);assert.ok(!a.elements.some(e=>e.text==="private-old-answer"));
    a.v.workspace("another");
    const prev=Object.getOwnPropertyDescriptor(globalThis,"navigator");let copies=0;
    Object.defineProperty(globalThis,"navigator",{configurable:true,value:{clipboard:{writeText:async()=>{copies++}}}});
    try{copy.click();await a.settle();cont.click();await a.settle();assert.equal(copies,0);assert.ok(!a.elements.some(e=>e.text==="private-old-answer"))}
    finally{if(prev)Object.defineProperty(globalThis,"navigator",prev);else delete globalThis.navigator}
  });
  test("R06-02: silent workspace change inside the last account reply blocks the body",async t=>{
    const v=vault(t);await v.tasks.check();const rpc=v.wire.request;let post=0;
    v.wire.request=async(m,p)=>{const r=await rpc(m,p);if(m==="account/read"&&v.count("thread/start")&&++post===2)v.workspace("other-workspace");return r};
    const job=v.tasks.start(v.draft());await drain();
    assert.equal(v.count("turn/start"),0);assert.equal(job.error,"account");
  });
  for (const when of ["early","late","already-complete","ambiguous","other-actor","cancel"]) {
    test("R06-03: single timed-out submission / "+when,async t=>{
      t.mock.timers.enable({apis:["Date","setTimeout"],now:80000});
      const v=vault(t);await v.tasks.check();const rpc=v.wire.request;
      let job;
      v.wire.request=async(m,p)=>{
        const r=await rpc(m,p);
        if(m!=="turn/start")return r;
        const rows=v.threads.get(p.threadId),turn=rows[0];
        if(when==="ambiguous")rows.push({id:"other",status:"inProgress",items:[msg(job.id)]});
        if(when==="already-complete"){turn.status="completed";turn.items.push(answer("verified"))}
        if(when==="early"){
          v.send(job,"item/completed",{turnId:turn.id,item:answer("verified")});
          v.send(job,"turn/completed",{turn:{id:turn.id,status:"completed"}});
        }
        if(when==="other-actor")v.user("changed");
        await new Promise(res=>setTimeout(res,30000));
        throw new mod.CodexError("disconnected");
      };
      job=v.tasks.start(v.draft());await drain();t.mock.timers.tick(30000);await drain();
      const known=v.threads.get(job.threadId)[0];
      if(when==="cancel")v.tasks.cancel(job);
      v.send(job,"turn/completed",{turn:{id:"different",status:"completed",items:[answer("wrong")]}});
      if(when==="late"||when==="ambiguous"||when==="other-actor"){
        v.send(job,"item/completed",{turnId:known.id,item:answer("verified")});
        v.send(job,"turn/completed",{turn:{id:known.id,status:"completed"}});
      }
      if(when==="cancel")v.send(job,"turn/completed",{turn:{id:known.id,status:"interrupted"}});
      await drain();t.diagnostic(JSON.stringify({when,stage:job.state,bound:job.turnId===known.id,sends:v.count("turn/start")}));
      if(when==="ambiguous"||when==="other-actor"){assert.equal(job.state,"unknown");assert.equal(job.answer,undefined)}
      else if(when==="cancel"){assert.equal(job.state,"cancelled");assert.equal(v.count("turn/interrupt"),1)}
      else{assert.equal(job.turnId,known.id);assert.equal(job.answer,"verified");assert.equal(v.rows()[0].state,"completed")}
      assert.equal(v.count("turn/start"),1);
    });
  }
  function replay(t) {
    const b=botFixture(t), logs=[], eye=new mod.CodexJellyfishRenderer();
    const ov={getCodexInspectSnapshot:()=>({history:eye.history}),ingestCodexSignal:s=>eye.ingestSignal(s),
      wakeLoop(){},clearCodexTestSignals(){eye.clearTestSignals()},endTimelinePreview(){eye.endTimelinePreview()},codexJellyfish:eye};
    const manager=Object.assign(Object.create(mod.NativeGraphOverlayManager.prototype),{
      store:b.store,cb:b.store.cb,overlays:new Map([["one",ov]]),frozen:false,replayPaused:false,
      physicalFeedback:{trigger(){}},broadcastDomSync(){},relayTracker:{getAllRelays:()=>[],recordCodexTouch(){logs.push("relay")}},
      phase1:{noteCodexSignal(){logs.push("phase1")}},unifiedReplayTimers:[],unifiedReplaying:false,
    });
    b.store.cb.isFrozen=()=>manager.isFrozen();
    return {...b,manager,eye,logs};
  }
  test("R06-04: pause across the last deadline, resume and expose B without manual stop", t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:72000});const {event,store,manager:m,active}=replay(t);
    event("A","start","thinking");event("A","done","idle");m.replayRecentActivity("A");
    t.mock.timers.tick(0);assert.equal(active(),"A");m.toggleReplayPause();const progress=m.getReplayProgress();
    t.mock.timers.tick(4000);assert.equal(m.getReplayProgress(),progress);m.toggleReplayPause();
    event("B","start","thinking");
    for(let i=0;i<15;i++){t.mock.timers.tick(1000);store.sweepExpiredSessions()}
    t.diagnostic(JSON.stringify({visible:active(),live:store.getRealSessions().get("Q").taskId,replay:m.isReplaying()}));
    assert.equal(active(),"B");assert.equal(m.isReplaying(),false);assert.equal(m.getReplayProgress(),0);
  });
  test("R06-04: seek forward and back while paused; final frame and manual stop keep live events intact", t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:72000});const {event,store,manager:m,active}=replay(t);
    event("A","start","thinking");event("B","start","thinking");event("A","done","idle");event("B","done","idle");
    m.replayRecentActivity();t.mock.timers.tick(0);m.toggleReplayPause();
    m.seekReplay(0.7);assert.equal(active(),"B");m.seekReplay(0);assert.equal(active(),"A");
    event("C","start","thinking");m.seekReplay(1);assert.equal(active(),undefined);
    t.mock.timers.tick(5000);assert.equal(m.isReplayPaused(),true);assert.equal(m.isReplaying(),true);
    m.toggleReplayPause();t.mock.timers.tick(1000);assert.equal(active(),"C");assert.equal(m.isReplaying(),false);
    m.replayRecentActivity("A");t.mock.timers.tick(0);m.stopReplay();t.mock.timers.tick(3500);
    assert.equal(active(),"C");assert.equal(store.getReplayBufferSnapshot().length,5);
  });
  test("R06-04: mixed replay observes one timeline and never re-enters history or live consumers", t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:72000});const {manager:m,eye,event,logs,store}=replay(t);
    event("sample","start","thinking");event("sample","done","idle");
    eye.ingestSignal({taskId:"other",state:"thinking",targets:[{query:"U.md",mode:"read"}]});
    const states=[];
    for(let i=0;i<2;i++){
      m.replayRecentActivity();states.push(m.isReplaying());t.mock.timers.tick(0);t.mock.timers.tick(3000);t.mock.timers.tick(1000);
      assert.equal(m.isReplaying(),false);assert.equal(m.getReplayProgress(),0);
      states.push(eye.history.length);
    }
    t.diagnostic(JSON.stringify({states,logs}));
    assert.deepEqual(states,[true,1,true,1]);assert.deepEqual(logs,[]);
    const filtered=mod.mergeUnifiedTimeline({botRecords:store.getReplayBufferSnapshot(),codexHistory:eye.history,relays:[{createdAt:72000,nodeId:"U.md",botId:"Q"}],filterTaskId:"sample"});
    assert.deepEqual(filtered.map(x=>x.source),["bot","bot"]);
    assert.deepEqual(mod.mergeUnifiedTimeline({botRecords:[],codexHistory:eye.history,filterTaskId:"other"}).map(x=>x.source),["codex"]);
  });
  test("R06-04: scoped playback omits unassociated Codex and relay records even with the same path",()=>{
    const result=mod.mergeUnifiedTimeline({botRecords:[{ts:1000,taskId:"T",notePath:"a.md",botId:"b"}],
      codexHistory:[{ts:1001,state:"reading",targets:[{nodeId:"a.md"}]},{ts:1002,state:"thinking",taskId:"T",targets:[]}],
      relays:[{createdAt:1003,nodeId:"a.md",botId:"b"}],filterTaskId:"T"});
    assert.deepEqual(result.map(x=>x.ts),[1000,1002]);
  });
  const line=(type,turn_id,extras={})=>JSON.stringify({type:"event_msg",payload:{type,turn_id,...extras}});
  function watcher(t){
    const hits=[],o=new mod.CodexSessionWatcher(
      {vault:{getMarkdownFiles:()=>[],adapter:{getBasePath:()=>"/fixture"}}},
      s=>hits.push(s.state),()=>[],()=>"en",(_id,turn)=>turn==="plugin-old");
    o.enabled=true;t.after(()=>o.stop());return {hits,o};
  }
  test("R06-05: evicted file resumes exactly once, cold history skipped, rotation and very long line survive",async t=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),"r06-watch-"));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const {hits,o}=watcher(t);o.sessionsDir=root;
    const name=path.join(root,"rollout-001.jsonl");
    const write=(file,content,mode="a")=>fs.writeFileSync(file,content+"\n",{flag:mode});
    write(name,line("task_complete","prior"));await o.discoverAndTail(true);assert.deepEqual(hits,[]);
    const base=Date.now()/1000;
    for(let k=0;k<3;k++){const tmp=path.join(root,"next-"+k+".jsonl");write(tmp,line("token_count"));fs.utimesSync(tmp,base+1+k,base+1+k)}
    await o.discoverAndTail(false);assert.equal(o.tracked.has(name),false);
    write(name,[line("task_started","external"),line("approval"),line("task_complete","external")].join("\n"));
    fs.utimesSync(name,base+6,base+6);await o.discoverAndTail(false);await o.discoverAndTail(false);
    t.diagnostic(JSON.stringify({afterReturn:hits}));assert.deepEqual(hits.slice(-2),["waiting","complete"]);
    const c=hits.length;write(name,line("approval","replaced"),"w");fs.utimesSync(name,base+7,base+7);
    await o.discoverAndTail(false);assert.equal(hits.length,c+1);
    write(name,[line("task_started","burst"),line("approval","burst"),line("message",null,{text:"长".repeat(106000)}),line("task_complete","burst")].join("\n"));
    fs.utimesSync(name,base+8,base+8);
    for(let n=0;n<5;n++)await o.discoverAndTail(false);
    assert.deepEqual(hits.slice(-2),["waiting","complete"]);
    assert.equal(o.tracked.get(name).offset,fs.statSync(name).size);
    o.stop();assert.equal(o.tracked.size,0);
  });
  test("R06-05: a delayed owned task_started cannot hijack an untagged desktop approval",t=>{
    const {o,hits}=watcher(t),tr={sessionId:"same",eventCount:0,cwd:""};
    o.processLines(tr,[line("task_started","desktop"),line("task_started","plugin-old"),line("approval"),line("task_complete","plugin-old"),line("task_complete","desktop")]);
    assert.deepEqual(hits,["waiting","complete"]);
  });
  for(const testing of [false,true])test("R06-06: old start after 80 and 180 events cannot take the active slot, test="+testing,t=>{
    t.mock.timers.enable({apis:["Date","setTimeout"],now:20000});const {event,effects,store,active}=botFixture(t,testing);
    event("A","start","thinking");event("B","start","thinking");event("A","done","idle");
    for(let i=1;i<=180;i++){
      event("B","progress","reviewing");
      if(i===80||i===180){
        effects.length=0;
        for(const [phase,state] of [["start","writing"],["progress","writing"],["done","idle"]])event("A",phase,state,{target_path:"A.md"});
        t.diagnostic(JSON.stringify({at:i,actual:active(),effects}));assert.equal(active(),"B");assert.deepEqual(effects,[]);
      }
    }
    event("C","start","reading");assert.equal(active(),"C");event("C","done","idle");
    store.handleEvent({bot_id:"Q",is_test:!testing,task_id:"A",phase:"start",state:"reading"});
    assert.equal((testing?store.getRealSessions():store.getTestSessions()).get("Q").taskId,"A");
    t.mock.timers.tick(1800000);store.sweepExpiredSessions();event("A","start","reading");assert.equal(active(),"A");
  });
  function repairs(t){
    const files=new Map(),stored=new Map();let clock=300;
    const add=(p,body)=>{const f=Object.assign(new TFile(p),{body});f.stat.ctime=++clock;files.set(p,f);return f};
    const adapter={exists:async p=>stored.has(p),read:async p=>stored.get(p),write:async(p,s)=>stored.set(p,s),remove:async p=>stored.delete(p)};
    const app={vault:{adapter,getAbstractFileByPath:p=>files.get(p),read:async f=>f.body,
      modify:async(f,s)=>{f.body=s;},process:async(f,cb)=>{f.body=cb(f.body);return f.body;}}};
    const append=async(f,existing=null,target="demo/B")=>mod.applyYellowCandidate(app,{path:f.path,tier:"confirm"},{kind:"append-link",toTarget:target},[],existing);
    const undo=async(paths=[])=>{let report;const restored=await mod.undoLastRepair(app,null,paths,r=>{report=r});return {restored,report}};
    const history=()=>mod.loadUndoHistoryFromPluginDir(app);
    return {files,stored,app,add,append,undo,history};
  }
  test("R06-07 A/B: immediate undo and exact removal of only the appended link after handwriting",async t=>{
    const b=repairs(t),f=b.add("A.md","原段落");
    await b.append(f);assert.equal((await b.undo()).restored,1);assert.equal(f.body,"原段落");
    await b.append(f);f.body+="手工添加";const r=await b.undo();
    t.diagnostic(JSON.stringify({restored:r.restored,after:f.body}));
    assert.ok(f.body.includes("手工添加"));assert.equal(r.restored,1);assert.equal(f.body,"原段落\n手工添加");
    assert.equal((await b.history()).length,0);
  });
  for(const mode of ["same paragraph","external overwrite","same-name replacement","deleted","renamed","became protected","edit inside process"]) {
    test("R06-07 C/D/E/J: skip and retain "+mode,async t=>{
      const b=repairs(t),f=b.add("a/A.md","原段落");
      await b.append(f);let guards=[];
      if(mode==="same paragraph")f.body=f.body.replace("原段落","原段落手工修改");
      if(mode==="external overwrite")f.body="其他应用写入";
      if(mode==="same-name replacement"){const other=b.add(f.path,f.body);other.stat.ctime=f.stat.ctime}
      if(mode==="deleted")b.files.clear();
      if(mode==="renamed"){b.files.clear();f.path="b/A.md";b.files.set(f.path,f)}
      if(mode==="became protected")guards=["a/"];
      if(mode==="edit inside process")b.app.vault.process=async (file,callback)=>{file.body="new edit";file.body=callback(file.body);return file.body;};
      const before=mode==="edit inside process"?"new edit":b.files.get(f.path)?.body;
      const r=await b.undo(guards);
      assert.equal(r.restored,0);assert.equal(b.files.get(f.path)?.body,before);
      assert.equal((await b.history()).at(-1).entries.length,1);
      assert.equal(r.report.conflicts.length+r.report.unavailable.length,1);
    });
  }
  test("R06-07 F: mixed auto repair restores safe siblings and keeps conflicted entries retryable",async t=>{
    const b=repairs(t),a=b.add("A.md","abc\x07"),x=b.add("X.md","x\x07y");
    const issues=[a,x].map(f=>({path:f.path,tier:"auto",autoFix:{kind:"strip-control-chars"}}));
    const exec=await mod.applyAutoFixes(b.app,{issues},[]);
    assert.equal(exec.fixedCount,2);assert.equal(a.body,"abc");
    x.body="new user text";
    const r=await b.undo();assert.equal(r.restored,1);assert.equal(a.body,"abc\x07");assert.equal(x.body,"new user text");
    assert.deepEqual(r.report.conflicts,["X.md"]);
    assert.deepEqual((await b.history()).at(-1).entries.map(i=>i.path),["X.md"]);
    x.body="xy";assert.equal((await b.undo()).restored,1);assert.equal(x.body,"x\x07y");
  });
  test("R06-07 G/H: separate rounds on one file, serialized snapshot and latest safe edit",async t=>{
    const b=repairs(t),f=b.add("A.md","0");
    const a=await b.append(f);const after1=f.body;
    await b.append(f,a.undoSnapshot,"demo/C");
    assert.equal((await b.history()).length,2);
    assert.equal((await b.undo()).restored,1);assert.equal(f.body,after1);
    assert.equal((await b.undo()).restored,1);assert.equal(f.body,"0");
  });
  test("R06-07 H: durable filesystem identity survives a new TFile after reload and rejects a different file",async t=>{
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"r06-id-")),prior=globalThis.window;
    globalThis.window={require:createRequire(import.meta.url)};
    t.after(()=>{globalThis.window=prior;fs.rmSync(d,{recursive:true,force:true})});
    const b=repairs(t);b.app.vault.adapter.getFullPath=n=>path.join(d,n);
    const f=b.add("A.md","first"),P=path.join(d,"A.md");fs.writeFileSync(P,f.body);
    b.app.vault.process=async (file,cb)=>{const result=cb(fs.readFileSync(P,"utf8"));fs.writeFileSync(P,result);file.body=result;return result};
    await b.append(f);const re=b.add(f.path,f.body);re.stat.ctime=f.stat.ctime;
    assert.equal((await b.undo()).restored,1);assert.equal(re.body,"first");
    await b.append(re);fs.renameSync(P,P+".original");fs.writeFileSync(P,re.body);
    assert.equal((await b.undo()).restored,0);assert.match(fs.readFileSync(P,"utf8"),/demo\/B/);
  });
  test("R06-07 I/J: unverified legacy data never overwrites; permanent locks hold at apply",async t=>{
    const b=repairs(t),f=b.add("a.md","current");
    b.stored.set(".obsidian/plugins/bigbboy-agent-pulse-ui/last-repair-undo.json",JSON.stringify({createdAt:1,entries:[{path:f.path,beforeContent:"unsafe"}]}));
    assert.equal((await b.undo()).restored,0);assert.equal(f.body,"current");assert.equal((await b.history()).length,1);
    const locked=b.add("项目/12345678-abcd-abcd-abcd-123456789abc/A.md","read-only");
    assert.equal((await b.append(locked)).ok,false);assert.equal(locked.body,"read-only");
  });
  r07Cases({mod,panelVault,repairs,editorFixture,vault,drain,answer,botFixture});
  r08Cases({mod,panelVault,repairs,answer,botFixture});
  r09StateCases(mod,botFixture);
  r09RepairCases({mod,repairs});
  r09BizCases({mod,panelVault,answer,vault,drain});
}
