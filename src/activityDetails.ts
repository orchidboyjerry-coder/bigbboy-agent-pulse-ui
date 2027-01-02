import type { Operation } from "./evidenceLedger";
import type { OperationMonitor } from "./operationMonitor";
import { actorLabel } from "./operationReport";

export function noteOrigins(owner:HTMLElement,m:OperationMonitor,path:string){
  const t=(key:string)=>m.label(key);
  const box=owner.createDiv({cls:"bbp-origin"});
  void m.witness.contribution(path).then(state=>{
    if(!box.isConnected)return;
    if(!state){box.remove();return}
    box.createEl("strong",{text:t("originShare")});
    const bar=box.createDiv({cls:"bbp-origin-strip"});
    for(const item of state.list){
      const label=[actorLabel(m,item.actor),item.evidence==="unknown"?"":t(item.evidence),(item.share/10).toLocaleString()+"%",item.chars.toLocaleString()+" "+t("characters")].filter(Boolean).join(" · ");
      const part=bar.createSpan({attr:{title:label,"aria-label":label,"data-kind":item.evidence}});
      part.style.flexGrow=String(item.chars);
      const line=box.createDiv({cls:"bbp-origin-actor"});
      line.createSpan({text:label});
    }
    if(state.agentAuthored)box.createDiv({text:"#agent-authored · "+t("declared")+" · "+actorLabel(m,state.tagSource||"unknown")});
    for(const block of state.blocks)box.createDiv({cls:"bbp-hint",text:[
      t("lines")+" "+block.start+(block.end===block.start?"":"–"+block.end),actorLabel(m,block.actor),t("declared")
    ].join(" · ")});
    box.createDiv({cls:"bbp-hint",text:t("originHelp")});
  }).catch(()=>box.remove());
}
export function noteDiff(owner:HTMLElement,m:OperationMonitor,event:Operation){
  const t=(key:string)=>m.label(key),hunks=event.hunks;
  if(!hunks?.length)return;
  const body=owner.createDiv({cls:"bbp-diff"});
  const samples=m.witness.preview(event);
  for(const [i,h]of hunks.entries()){
    const range=(n:number,size:number)=>size>1?n+"–"+(n+size-1):String(n);
    body.createEl("strong",{text:[t(h.kind==="add"?"added":h.kind),h.before?"− "+range(h.oldLine,h.before):"",
       h.after?"+ "+range(h.newLine,h.after):""].filter(Boolean).join(" · ")});
    const pair=samples?.[i];
    if(!pair)continue;
    for(const [kind,values] of [["−",pair.minus],["+",pair.plus]] as const){
      for(const line of values??[])body.createEl("pre",{cls:kind==="+"?"bbp-plus":"bbp-minus",text:kind+" "+line});
    }
  }
  if(event.truncated||!samples||hunks.some((h,i)=>h.before>(samples[i]?.minus?.length??0)||h.after>(samples[i]?.plus?.length??0)))
    body.createDiv({cls:"bbp-hint",text:t("previewLimits")});
}