import {Setting,Notice} from "obsidian";
import type BigBBoyAgentPulsePlugin from "./main";
import type {OperationMonitor} from "./operationMonitor";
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
  if(!audit)return;
  const apply=(action:()=>void)=>{
    try{
      action();plugin.configureEvents();redisplay();
    }catch{new Notice(t("setupConflict"));redisplay()}
  };
  new Setting(container).setClass("bbp-allow-hands").setName(t("approve")).setDesc(t("approveHelp"))
    .addToggle(control=>control.setValue(audit.hands).onChange(on=>apply(()=>audit.setHands(on))));
  const clients=container.createEl("details",{cls:"t1p-settings-details bbp-authorizations"});
  clients.createEl("summary",{text:t("channel")+" · MCP / REST"});
  clients.createDiv({cls:"bbp-hint",text:t("brainHelp")});
  for(const id of ["chatgpt","claude","grok"]){
    const on=audit.brainEnabled(id);
    const line=new Setting(clients).setName(productName(id)).setDesc(on?linkLabel(m,id):t("off"));
    if(on)line.addButton(b=>b.setButtonText(t("copyKey")).onClick(async()=>{
      try{await audit.copy(id);new Notice(t("copied"))}catch{new Notice(t("unavailable"))}
    }));
    line.addToggle(c=>c.setValue(on).onChange(value=>apply(()=>audit.setBrain(id,value))));
  }
  if(audit.bound)clients.createEl("code",{text:"http://127.0.0.1:"+audit.bound+" · /event · /audit/mcp · /audit/rest"});
}
