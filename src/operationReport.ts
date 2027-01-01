import {pending,productName,type Operation} from "./evidenceLedger";
import type {OperationMonitor} from "./operationMonitor";

export function actorLabel(m: OperationMonitor,id:string){
  return ["unknown","human","external","sync"].includes(id)?m.label(id):productName(id);
}
export function operationLabel(m: OperationMonitor,e:Operation){
  if(e.past&&pending(e))return m.label(e.op)+" · "+m.label("past")+" · "+m.label("missing");
  return m.label(e.op)+(e.state==="unknown"?" · "+m.label("missing"):" · "+m.label(e.state))+
    (e.applied?" · "+m.label("applied"):"");
}
export const dayTime=(t:number)=>new Date(t).toLocaleString();
function clean(s:string){return s.replace(/[<>\[\]`*_#|\r\n]/g," ").slice(0,140)}
/** Daily activity and the on-screen panel consume the same verified projection. */
export function activityReport(m:OperationMonitor,now=Date.now()){
  const t=(k:string)=>m.label(k), start=new Date(now);
  start.setHours(0,0,0,0);
  const s=m.book.summary(24,"","",now);
  const md=["# BigBBoy · "+t("daily")+" · "+new Date(now).toLocaleDateString(),"",t("unverified"),"",
    "| "+[t("actor"),t("read"),t("search"),t("write")].join(" | ")+" |","| --- | ---: | ---: | ---: |"];
  for(const [id,a]of Object.entries(s.daily)){
    md.push("| "+[clean(actorLabel(m,id)),a.reads??0,a.searches??0,a.writes??0].join(" | ")+" |");
  }
  if(!Object.keys(s.daily).length)md.push("| "+t("noData")+" | — | — | — |");
  md.push("","## "+t("alerts"),"");
  const alerts=s.alerts.filter(e=>e.at>=start.valueOf());
  if(!alerts.length)md.push(t("noData"));
  for(const a of alerts.slice(-40))md.push("- "+dayTime(a.at)+" · "+t(a.kind)+" · "+clean(actorLabel(m,a.actor))+" · "+(m.protected(a.path)?t("missing"):clean(a.path)));
  md.push("","## "+t("timeline"),"");
  for(const id of s.visible.slice(-240)){
    const e=m.book.get(id);
    if(!e||e.at<start.valueOf()||!e.path||m.protected(e.path))continue;
    md.push("- "+dayTime(e.at)+" · "+clean(actorLabel(m,e.actor))+" · "+operationLabel(m,e)+" · "+clean(e.path)+" · "+t(e.evidence));
  }
  return md.join("\n");
}
