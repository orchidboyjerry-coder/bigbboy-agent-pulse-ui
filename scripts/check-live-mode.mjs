// Read-only check for an explicitly chosen, already open vault. This never installs or starts a plugin.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

function capture(expectedVault) {
  const id="bigbboy-agent-pulse-ui";
  const p=app.plugins.plugins[id],m=p?.overlayManager;
  if (app.vault.adapter.getBasePath()!==expectedVault || !p || !m) throw Error("Wrong vault or unloaded plugin");
  const views=[...m.overlays.values()].filter(o=>o.hostEl.isConnected);
  return {time:new Date().toISOString(),pid:process.pid,version:p.manifest.version,dir:p.manifest.dir,
    enabled:app.plugins.enabledPlugins.has(id),testLoopActive:p.testLoopActive,manager:m.isTestLoopRunning(),
    timer:p.codexTestTimer,origin:p.demoRun?.origin??null,activeAgents:m.getActiveAgents().length,
    participants:p.monitor?.rail.people.length??0,
    threads:p.monitor?.rail.people.filter(r=>r.kind==="thread").length??0,
    roles:p.monitor?.rail.people.filter(r=>r.kind==="role").length??0,
    localBrains:p.getHosts().filter(h=>h.enabled && h.detected && h.role==="brain").length,
    views:views.map(o=>({
      eyes:Object.values(o).filter(x=>x instanceof o.codexJellyfish.constructor).length,
      targets:o.demoEyes.size,test:o.codexJellyfish.isTest,
      eyeButtons:o.hostEl.querySelectorAll(".graph-controls .t1p-orb-core").length,
      scans:o.hostEl.querySelectorAll(".graph-controls .t1p-scan").length,
      testButtons:o.hostEl.querySelectorAll('.t1p-orb-test[aria-pressed="false"]').length,
      forbidden:o.hostEl.querySelectorAll(".t1p-orb-test.is-running,.t1p-orb-test.is-active,.t1p-orb-glyph,.bigbboy-orb-demo-ring,.t1p-isolation-pill").length,
      avatarBars:o.hostEl.querySelectorAll(".t1p-dock").length,
      hostAvatars:o.hostEl.querySelectorAll(".bbp-people>.bbp-person").length,
      overflow:Number(o.hostEl.querySelector(".bbp-more-people")?.textContent?.slice(1)??0)
    }))};
}

export function liveErrors(s) {
  const errors=[];
  if(!s.enabled||!s.views?.length)errors.push("Plugin or graph missing");
  if(s.testLoopActive!==false||s.manager!==false||s.timer!==null)errors.push("Demo still active or timer unknown");
  for(const v of s.views||[]) {
    if(v.test||v.targets||v.forbidden||v.testButtons===0)errors.push("Unwanted demo state or controls");
    if(v.eyes!==1||v.eyeButtons!==1||v.scans!==1)errors.push("Eye or native toolbar mismatch");
    if(!s.participants&&v.avatarBars)errors.push("Empty activity bar");
    if(v.hostAvatars+v.overflow!==s.participants)errors.push("Live roster and displayed participant counts differ");
  }
  return errors;
}

function verify(){
  const [cli,vaultId,root]=process.argv.slice(2);
  if(!cli||!root||!/^[a-f0-9]{16}$/.test(vaultId))throw Error("Expected CLI executable, registered vault ID and root");
  const code="JSON.stringify(("+capture.toString()+")("+JSON.stringify(resolve(root))+"))";
  const raw=execFileSync(cli,["vault="+vaultId,"eval","code="+code],{encoding:"utf8",windowsHide:true,timeout:15000});
  const line=raw.split(/\r?\n/).find(x=>x.startsWith("=> {"));
  if(!line)throw Error("No live snapshot");
  const state=JSON.parse(line.slice(3)),errors=liveErrors(state);
  const sha=file=>createHash("sha256").update(readFileSync(file)).digest("hex");
  if(state.dir!==".obsidian/plugins/bigbboy-agent-pulse-ui")throw Error("Unexpected plugin location");
  state.main=sha(resolve(root,state.dir,"main.js"));
  if(state.main!==sha(new URL("../main.js",import.meta.url)))errors.push("Installed file differs from build");
  console.log(JSON.stringify({result:errors.length?"FAIL":"PASS",errors,state},null,2));
  if(errors.length)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)verify();
