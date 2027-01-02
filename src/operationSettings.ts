import {peerName,describePeer} from "./peerRail";
import {Setting,Notice} from "obsidian";
import type BigBBoyAgentPulsePlugin from "./main";
import type {OperationMonitor} from "./operationMonitor";
import {principalHosts} from "./localAudit";
import {handIds} from "./hostProfiles";
import {productName} from "./evidenceLedger";
export function linkLabel(m:OperationMonitor,id:string){
  const audit=m.audit;
  const state=audit?.state(id)??"off";
  return [m.label(state==="conflict"?"setupConflict":state),
    audit?.needsTelemetry(id)&&state!=="hookOnly"?m.label("hookOnly"):""].filter(Boolean).join(" · ");
}
export function operationSettings(container:HTMLElement,plugin:BigBBoyAgentPulsePlugin,redisplay:()=>void){
  const m=plugin.monitor;
  if(!m)return;
  const t=(k:string)=>m.label(k), audit=m.audit;
  new Setting(container).setName(t("monitor")).setDesc(t("retention")).setHeading();
  new Setting(container).setName(t("timeline")).setDesc(t("unverified"))
   .addButton(b=>b.setButtonText(t("monitor")).onClick(()=>m.open()));
  new Setting(container).setName(t("watch")).setDesc(t("watchHelp")).addTextArea(field=>{
    field.setValue(m.watched.join("\n")).onChange(async v=>{
      plugin.settings.watchPaths=[...new Set(v.split(/\r?\n/).map(p=>p.trim().replace(/\\/g,"/").replace(/\/+$/,"")).filter(p=>!!p&&!/(?:^\/|:|(?:^|\/)\.\.(?:\/|$))/.test(p)))].slice(0,200);
      await plugin.saveSettings();
    });
  });
  const childList=container.createEl("details",{cls:"t1p-settings-details bbp-peers-setting"});
  childList.createEl("summary",{text:t("childrenTitle")});
  childList.createDiv({cls:"bbp-hint",text:t("channelHelp")});
  for(const p of m.peers.view.peers){
    const parent=p.parent==="obsidian"?"Obsidian":productName(p.parent);
    new Setting(childList).setName(parent+" · "+peerName(p)).setDesc(describePeer(p,m.language))
      .addButton(b=>b.setButtonText(t("timeline")).onClick(()=>m.open(undefined,p.id)));
  }
  if(!m.peers.view.peers.length)childList.createDiv({cls:"bbp-hint",text:t("noPeers")});
  if(!audit)return;
  const apply=(action:()=>void)=>{
    try{
      const changed=audit.enabled;
      action();
      if(changed!==audit.enabled||!plugin.events.status().listening)plugin.configureEvents();
      redisplay();
      container.querySelector<HTMLDetailsElement>(".bbp-authorizations")?.setAttribute("open","");
    }catch{new Notice(t("setupConflict"));redisplay()}
  };
  new Setting(container).setClass("bbp-allow-hands").setName(t("approve")).setDesc(t("approveHelp"))
    .addToggle(control=>control.setValue(audit.hands).onChange(on=>apply(()=>audit.setHands(on))));
  const clients=container.createEl("details",{cls:"t1p-settings-details bbp-authorizations"});
  clients.createEl("summary",{text:t("channel")+" · MCP / REST"});
  clients.createDiv({cls:"bbp-hint",text:t("brainHelp")});
  new Setting(clients).setName(t("checkIn")).setDesc(t("checkinHelp")).addButton(b=>b.setButtonText(t("copyEndpoint")).onClick(async()=>{
    const link=plugin.events.status();
    if(!link.listening){new Notice(t("off"));return}
    try{await navigator.clipboard.writeText("http://127.0.0.1:"+link.port+"/check-in");new Notice(t("copied"))}
    catch{new Notice(t("unavailable"))}
  }));
  for(const id of ["chatgpt","claude","grok"]){
    const on=audit.brainEnabled(id);
    const line=new Setting(clients).setName(productName(id)).setDesc(on?linkLabel(m,id):t("off"));
    line.addButton(b=>b.setButtonText(t("receipts")).onClick(()=>m.open(undefined,undefined,id)));
    if(on)line.addButton(b=>b.setButtonText(t("copyKey")).onClick(async()=>{
      try{await audit.copy(id);new Notice(t("copied"))}catch{new Notice(t("unavailable"))}
    }));
    line.addToggle(c=>c.setValue(on).onChange(value=>apply(()=>audit.setBrain(id,value))));
  }
  const controls=(line:Setting,id:string)=>{
    line.addButton(b=>b.setButtonText(t("receipts")).onClick(()=>m.open(undefined,undefined,id)));
    if(audit.allowed(id))line.addButton(b=>b.setButtonText(t("copyKey")).onClick(async()=>{
      try{await audit.copy(id);new Notice(t("copied"))}catch{new Notice(t("unavailable"))}
    }));
    return line;
  };
  if(audit.hands)for(const id of handIds){
    controls(new Setting(clients).setName(productName(id)).setDesc(linkLabel(m,id)),id)
      .addToggle(c=>c.setValue(audit.allowed(id)).onChange(on=>apply(()=>audit.setHand(id,on))));
  }
  new Setting(clients).setName(t("principals")).setDesc(t("principalHelp")).setHeading();
  let title="",host=principalHosts[0],kind:"local"|"mcp"="mcp";
  new Setting(clients).setClass("bbp-client-enroll")
    .addText(field=>field.setPlaceholder(t("caller")).onChange(v=>{title=v}))
    .addDropdown(d=>{for(const id of principalHosts)d.addOption(id,productName(id));d.setValue(host).onChange(v=>{host=v})})
    .addDropdown(d=>d.addOption("mcp","MCP").addOption("local",t("report")).onChange(v=>{kind=v==="mcp"?"mcp":"local"}))
    .addButton(b=>b.setButtonText(t("issue")).onClick(()=>apply(()=>audit.issue(title,host,kind))));
  for(const entry of audit.clients){
    const active=audit.allowed(entry.id);
    const line=controls(new Setting(clients).setClass("bbp-client-entry").setName(entry.name)
      .setDesc([productName(entry.host),entry.kind==="mcp"?"MCP":t("report"),active?t("enabled"):t("revoked")].join(" · ")),entry.id);
    if(active)line.addButton(b=>b.setButtonText(t("revoke")).onClick(()=>apply(()=>audit.revoke(entry.id))));
  }
  const socket=plugin.events.status();
  if(socket.listening)clients.createEl("code",{text:"http://127.0.0.1:"+socket.port+" · /check-in · /event · /audit/mcp · /audit/rest"});
}
