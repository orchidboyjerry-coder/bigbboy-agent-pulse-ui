import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawn} from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
const root=fileURLToPath(new URL('../',import.meta.url));
const chromium=[process.env.CHROME_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(s=>s&&fs.existsSync(s));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const digest=b=>createHash('sha256').update(b).digest('hex');
const dir=process.env.PULSE_CAPTURE_DIR;
const save=(name,contents)=>{if(dir)fs.writeFileSync(path.join(dir,name),contents)};
async function renderFixture(folder){
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
 const built=await build({entryPoints:[path.join(root,'tests/fixtures/r18-host.js')],bundle:true,platform:'browser',format:'iife',write:false,
 loader:{'.png':'dataurl'},alias:{obsidian:path.join(root,'tests/fixtures/obsidian-stub.js')}});
 fs.writeFileSync(path.join(folder,'host.js'),built.outputFiles[0].text);
 for(const name of ['main.js','styles.css'])fs.copyFileSync(path.join(root,name),path.join(folder,name));
 fs.writeFileSync(path.join(folder,'index.html'),[
 '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="styles.css">',
 '<style>*{box-sizing:border-box}body{margin:0;overflow:hidden;color:var(--text-normal);background:var(--background-primary);font:14px "Microsoft YaHei UI",sans-serif;--font-interface:"Microsoft YaHei UI";--font-ui-small:13px;--font-ui-smaller:12px;--font-ui-medium:14px;--cursor:pointer;--font-monospace:Consolas}.view-content,.workspace-leaf-content{height:100vh;width:100vw;position:relative;overflow:hidden}.view-content>canvas{position:absolute;inset:0}.is-hidden,[hidden]{display:none!important}.clickable-icon{color:var(--icon-color);display:flex;justify-content:center;align-items:center}.clickable-icon.is-active{background:var(--background-modifier-hover);color:var(--icon-color-active)}.svg-icon{flex-shrink:0;vertical-align:middle}</style>',
 '<body><script>window.errors=[];window.__notices=[];window.addEventListener("error",e=>errors.push((e.message||"error")+" "+e.lineno+":"+e.colno));window.addEventListener("unhandledrejection",err=>errors.push((err.reason?.stack||String(err.reason)).slice(0,450)))</script>',
 '<script src="host.js"></script><script src="main.js"></script>',
 '<script>window.startFixture('+JSON.stringify(manifest)+').catch(e=>errors.push(String(e.stack)))</script>'
 ].join('\n'));
}
test("R18 packaged desktop UI: one eye, local-only activity, explicit repair and undo, scan animation and fresh startup", {skip:!chromium&&"Chromium unavailable",timeout:70000},async()=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),"bbp-r18-"));
 const profile=path.join(folder,'profile');
 await renderFixture(folder);
 const proc=spawn(chromium,["--headless=new","--disable-background-networking","--no-first-run","--no-default-browser-check","--remote-debugging-port=0","--user-data-dir="+profile,"--window-size=1440,940","about:blank"],{windowsHide:true,stdio:'ignore'});
 let ws;
 const findings={bundle:digest(fs.readFileSync(path.join(folder,"main.js"))),version:JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8')).version,testHost:'Headless Chromium / synthetic Obsidian API, files and native canvas / built-in host theme variables / real compiled bundle and Rust kernel',started:new Date().toISOString()};
 try{
  const wire=path.join(profile,"DevToolsActivePort");
  for(let n=0;n<80&&!fs.existsSync(wire);n++)await wait(100);
  const port=Number(fs.readFileSync(wire,'utf8').split('\n')[0]);
  const pages=await(await fetch("http://127.0.0.1:"+port+"/json")).json();
  const target=pages.find(x=>x.type==='page'&&x.url==='about:blank');
  ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((yes,no)=>{ws.onopen=yes;ws.onerror=no});
  const pending=new Map();let id=0;
  ws.onmessage=msg=>{const x=JSON.parse(msg.data);if(pending.has(x.id)){pending.get(x.id)(x);pending.delete(x.id)}};
  const send=(method,params={})=>new Promise((cb,reject)=>{pending.set(++id,x=>x.error?reject(Error(x.error.message)):cb(x.result));ws.send(JSON.stringify({id,method,params}))});
  const evaluate=async(expression)=>{
    const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  };
  const run=f=>evaluate('('+f.toString()+')(window.testCase)');
  const waitFor=async(expr,timeout=5500)=>{
    const until=Date.now()+timeout;
    do{try{if(await evaluate(expr))return;}catch{}await wait(75)}while(Date.now()<until);
    await capture("diagnostic");findings.diagnostic=await run(h=>h?({nodes:h.ov.lastCoords.size,eyes:h.eyeFrames.length,hidden:document.hidden,active:h.ov.patrolActive,brain:h.eye.getBrainScreenPoint(),count:h.count(),width:h.host.clientWidth,vars:getComputedStyle(h.host).getPropertyValue("--icon-color"),visible:h.eye.isVisible(),wnd:typeof h.eyeframes,dead:h.ov.destroyed,draws:h.frames.slice(-3),demo:h.plugin.testLoopActive,writes:h.touches}):null);
    throw Error('Timed out: '+expr+' / '+JSON.stringify(await evaluate('window.errors?.slice(0,3)')));
  };
  const file=pathToFileURL(path.join(folder,"index.html")).href;
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:940,deviceScaleFactor:1,mobile:false});
  const capture=async(name)=>{if(dir){const img=await send('Page.captureScreenshot',{format:'png',fromSurface:true});save(name+".png",Buffer.from(img.data,"base64"))}};
  const mounted="!!window.testCase && testCase.ov.lastCoords.size>8 && testCase.count().total>2";
  const status=h=>{
    const {host,plugin,manager,ov,controls,settings,demo,eye,eyeFrames,touches}=h;
    const eyeButton=controls.querySelector('.t1p-orb-core'),scan=controls.querySelector('.t1p-scan'),dot=controls.querySelector('.t1p-orb-status-dot');
    const all=[...controls.querySelectorAll('.clickable-icon')]; const cs=getComputedStyle(eyeButton);
    return {at:Date.now(),boot:h.atLoad,dotError:dot.classList.contains("is-err"),theme:document.body.className,version:plugin.manifest.version,iconVariable:cs.getPropertyValue('--icon-color'),iconColors:all.map(el=>getComputedStyle(el).color),
      buttons:all.map(el=>[el.offsetWidth,el.offsetHeight,el.querySelector('svg')?.getAttribute('class'),el.querySelector('svg')?.getBoundingClientRect().width]),
      border:getComputedStyle(controls).borderTopColor,frameBase:getComputedStyle(controls).backgroundColor,
      eyeRenderers:Object.values(ov).filter(x=>x instanceof eye.constructor).length,eyeFrames:eyeFrames.length,eyePositions:new Set(eyeFrames.map(([,x,y])=>[x.toFixed(2),y.toFixed(2)].join(','))).size,
      toolbarAnimations:eyeButton.getAnimations({subtree:true}).length,oneOverlay:host.querySelectorAll('.t1p-overlay-canvas').length,
      button:scan.getAttribute('aria-pressed'),dotVisible:dot.offsetWidth>0,dotSize:dot.offsetWidth,dotPaint:getComputedStyle(dot).backgroundColor,
      demo:plugin.testLoopActive,timer:plugin.codexTestTimer,settingsDemo:demo?.checked,settingsControls:settings.querySelectorAll('.t1p-demo-setting').length,
      panelDemo:host.querySelectorAll('.t1p-orb-test[aria-pressed="'+plugin.testLoopActive+'"]').length,
      isolation:host.querySelectorAll('.t1p-isolation-pill,.t1p-demo-setting').length,
      avatars:host.querySelectorAll('.t1p-dock').length,cards:host.querySelectorAll('.t1p-card').length,position:plugin.settings.toolbarPosition,
      noCodex:!plugin.codexWatcher.isAvailable()&&!plugin.codexWatcher.getStatus().enabled&&!settings.innerText.includes("Codex"),
      mobileSafe:!plugin.hostsSupported&&plugin.getHosts().length===0&&!settings.querySelector(".t1p-host-settings,.t1p-events-setting")&&!touches.watchRoots,
      events:plugin.events.status().listening,active:manager.getActiveAgents().length,protected:plugin.settings.protectedPaths,
      pending:plugin.commands.filter(c=>/dispatch|grok|demo|send-|monitor/.test(c.id)).length,writes:touches.writes,pristine:h.count().pristine,
      healthPanels:host.querySelectorAll('.t1p-health-panel').length,errors:window.errors.slice(0,4)};
  };
  const scan=async name=>{
    const atClick=await run(h=>{
      const o=h.ov,btn=h.controls.querySelector(".t1p-scan");
      let reads=0;const observe=h.manager.observeHealth.bind(h.manager);
      h.manager.observeHealth=(...args)=>{reads++;return observe(...args)};
      const before=Date.now();btn.click();btn.click();const now=Date.now();
      return {before,now,reads,running:o.isRepairScanning,pulse:o.scanPulse,phase:o.patrolPhase,pressed:btn.getAttribute("aria-pressed"),targets:o.patrolInspectNodes.length};
    });
    await waitFor("testCase.frames.some(f=>f.n>0&&f.reach>.95)",3800);
    const visible=await run(h=>({phase:h.ov.patrolPhase,actual:h.frames.slice(-2),count:h.count(),checked:h.ov.patrolCompletedOrder.length}));
    await capture(name);
    await waitFor('!testCase.ov.isRepairScanning');
    const end=await run(h=>({pressed:h.controls.querySelector(".t1p-scan").getAttribute("aria-pressed"),reach:Math.max(0,...h.frames.map(x=>x.reach)),
      strokes:h.count().strokes,frames:h.frames.length,phases:[...new Set(h.frames.map(x=>x.phase))],checked:h.ov.patrolInspectLog.at(-1),active:h.ov.scanPulse,
      scanned:h.ov.repairReport?.totalNotes,issues:h.ov.repairReport?.issues.map(x=>[x.code,x.path]),panels:h.host.querySelectorAll('.t1p-health-panel:not(.is-hidden)').length,
      writes:h.touches.writes,pristine:h.count().pristine,error:window.errors.slice(0,3)}));
    return {atClick,visible,end};
  };
  await send("Page.navigate",{url:file+'#dark'});
  await waitFor(mounted);await wait(500);
  findings.dark=await run(status);
  findings.darkScan=await scan("dark");
  findings.beforeFix=await run(h=>[...h.host.querySelectorAll(".t1p-rp-actions [role=button]")].map(b=>b.textContent));
  findings.repair=await run(async h=>{
    const {host,ov}=h;
    const act=host.querySelector(".t1p-rp-actions .is-primary");
    const before=await h.app.vault.read(h.app.vault.getAbstractFileByPath(h.first));
    if(!act)return {missing:true};
    act.click();let n=0;
    while((ov.writingRepair||!ov.repairUndoSnap)&&++n<80)await new Promise(r=>setTimeout(r,35));
    const after=await h.app.vault.read(h.app.vault.getAbstractFileByPath(h.first));
    const undo=[...host.querySelectorAll(".t1p-rp-actions .t1p-ip-btn")].find(btn=>btn.textContent.includes("撤销"));
    const fixed={changed:before!==after,original:before.includes("[[缺页/晨间计划]]"),repaired:after.includes("[[晨间计划]]"),undo:!!undo,rounds:ov.repairUndoRounds,writes:h.touches.writes};
    if(undo){undo.click();n=0;while(ov.writingRepair&&++n<90)await new Promise(r=>setTimeout(r,35))}
    return {...fixed,restored:h.count().pristine,afterWrites:h.touches.writes,history:ov.repairUndoRounds,notices:window.__notices.slice(-3)};
  });
  findings.roles=await run(async h=>{
    const {manager,host}=h;
    const tick=()=>new Promise(f=>setTimeout(f,45));const event={bot_id:"proofreader",bot_name:"校对员",state:"reading",target_path:h.first,task_id:"local-case",phase:"start"};
    const count=()=>[host.querySelectorAll(".t1p-dock").length,host.querySelectorAll(".t1p-card").length];
    const initial=count();
    manager.handleEvent(event);await tick();const during=count(),active=manager.getActiveSessions().has(event.bot_id);
    manager.handleEvent({...event,phase:"done",state:"idle"});await tick();
    return {initial,during,active,after:count(),history:manager.getReplayBufferSnapshot?.()?.length||manager.store.getReplayBufferSnapshot().length};
  });
  await run(h=>{h.host.querySelector('.t1p-health-panel .t1p-ip-close')?.click();h.demo.click()});
  await wait(80);findings.demo=await run(status);
  findings.demoStateStored=await evaluate('Object.keys(JSON.parse(localStorage.getItem("r18-settings")||"{}")).filter(k=>/demo|testloop|timer/i.test(k))');
  await run(h=>{h.plugin.onunload();return true});
  findings.unloaded=await run(h=>({active:h.plugin.testLoopActive,timer:h.plugin.codexTestTimer,oldWand:h.oldWand.parentElement===h.controls,detached:h.manager.overlays.size===0}));
  await send("Page.navigate",{url:file+'?newBoot=1#light'});
  await waitFor('location.search.includes("newBoot")&&'+mounted);
  await wait(420);findings.light=await run(status);
  findings.lightScan=await scan("light");
  findings.assertions={
   mobileSafe:findings.dark.mobileSafe&&findings.light.mobileSafe,
   bothThemes:findings.light.iconVariable!==findings.dark.iconVariable&&[findings.light,findings.dark].every(s=>s.frameBase==="rgba(0, 0, 0, 0)"),
   staticToolbar:[findings.dark,findings.light].every(x=>x.buttons.length===3&&x.buttons.every(([w,h,,s])=>w===32&&h===32&&s===18)&&x.toolbarAnimations===0&&x.buttons[0][2].includes("lucide-eye")&&x.buttons[2][2].includes("scan-search")),
   oneEye:[findings.dark,findings.light,findings.demo].every(x=>x.eyeRenderers===1&&x.oneOverlay===1&&x.eyePositions>1),
   noExternalDependency:[findings.dark,findings.light].every(x=>x.noCodex&&!x.events&&!x.avatars&&!x.cards&&!x.pending&&!x.protected.length&&x.healthPanels===1&&!x.errors.length),
   actualVessels:[findings.darkScan,findings.lightScan].every(({atClick:b,end:a})=>b.running&&b.pulse&&b.pressed==="true"&&b.reads===1&&a.strokes>0&&a.reach>.95&&!a.active&&a.pressed==="false"&&a.scanned===88&&a.panels===1&&a.checked&&a.writes===0&&a.pristine&&!a.error.length),
   explicitRepair:findings.repair.changed&&findings.repair.repaired&&findings.repair.restored&&findings.repair.undo&&findings.repair.writes>0&&findings.repair.history===0,
   avatars:JSON.stringify(findings.roles.initial)==='[0,0]'&&findings.roles.active&&JSON.stringify(findings.roles.during)==='[0,0]'&&JSON.stringify(findings.roles.after)==='[0,0]'&&findings.roles.history>=2,
   manualDemoShortcut:!findings.demo.dotError&&findings.demo.demo&&findings.demo.settingsDemo&&findings.demo.dotVisible&&findings.demo.dotSize===14&&findings.demo.settingsControls===1&&findings.demo.panelDemo===1&&!findings.demo.isolation&&!findings.demoStateStored.length,
   liveAfterRestart:findings.unloaded.detached&&findings.unloaded.oldWand&&!findings.unloaded.active&&findings.unloaded.timer===null&&!findings.light.demo&&findings.light.timer===null&&!findings.light.settingsDemo&&findings.light.panelDemo===1&&!findings.light.boot.demo&&!findings.light.boot.checked&&findings.light.boot.timer===null&&findings.light.boot.dotHidden&&(!findings.light.dotVisible||findings.light.dotError)
  };
  for(const [key,ok] of Object.entries(findings.assertions))assert.equal(ok,true,key);
 }catch(err){findings.failure=String(err.message).slice(0,450);throw err}
 finally{
  save("desktop.json",JSON.stringify(findings,null,2));
  if(ws?.readyState===1){ws.send(JSON.stringify({id:997001,method:'Browser.close'}));ws.close()}
  if(proc.exitCode==null)await Promise.race([new Promise(f=>proc.once("exit",f)),wait(1800)]);
  if(proc.exitCode==null)proc.kill();
  if(path.dirname(folder)===os.tmpdir()&&path.basename(folder).startsWith("bbp-r18-"))await fs.promises.rm(folder,{recursive:true,force:true,maxRetries:6,retryDelay:100}).catch(()=>{});
 }
});
