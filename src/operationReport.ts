import {pending,productName,type Operation,type TraceAlert} from "./evidenceLedger";
import type {OperationMonitor} from "./operationMonitor";

export function actorLabel(m: OperationMonitor,id:string){
  return ["unknown","human","external","sync"].includes(id)?m.label(id):productName(id);
}
export function alertText(m:OperationMonitor,a:TraceAlert){
  if(!a.op)return [a.actor,a.other].filter(Boolean).map(n=>actorLabel(m,n)).join(" · ");
  return [a.declared?m.label("declared"):"",actorLabel(m,a.otherName||a.other)+" "+m.label(a.otherOp??"read"),
    "→",actorLabel(m,a.caller||a.actor)+" "+m.label(a.op)].filter(Boolean).join(" ");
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
  const s=m.book.summary(25,"","",now);
  const md=["# BigBBoy · "+t("daily")+" · "+new Date(now).toLocaleDateString(),"",t("unverified"),""];
  for(const [group,data]of [["activity",s.daily],["declaredCounts",s.report.reported]]as const){
    if(group==="declaredCounts"&&!Object.keys(data).length)continue;
    md.push("## "+t(group),"","| "+["actor","read","search","write","repeated","misses","unknownResults"].map(t).join(" | ")+" |",
      "| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
    for(const [id,a]of Object.entries(data)){
      md.push("| "+[clean(actorLabel(m,id)),a.reads??0,a.searches??0,a.writes??0,a.repeated??0,a.misses??0,a.unknownResults??0].join(" | ")+" |");
    }
    if(!Object.keys(data).length)md.push("| "+t("noData")+" | — | — | — | — | — | — |");
    const ranking=s.report.top.filter(n=>n.declared===(group==="declaredCounts")&&!m.protected(n.path));
    if(ranking.length){
      md.push("","### "+t("topNotes"),"");
      for(const n of ranking.slice(0,20))md.push("- "+clean(n.path)+" · "+clean(actorLabel(m,n.actor))+" × "+n.n);
    }
    md.push("");
  }
  md.push("","## "+t("alerts"),"");
  const alerts=s.alerts.filter(e=>e.at>=start.valueOf());
  if(!alerts.length)md.push(t("noData"));
  for(const a of alerts.slice(-40))md.push("- "+dayTime(a.at)+" · "+t(a.kind)+" · "+clean(alertText(m,a))+" · "+(m.protected(a.path)?t("missing"):clean(a.path)));
  md.push("","## "+t("timeline"),"");
  for(const id of s.visible.slice(-240)){
    const e=m.book.get(id);
    if(!e||e.at<start.valueOf()||!e.path||m.protected(e.path))continue;
    md.push("- "+dayTime(e.at)+" · "+clean(actorLabel(m,e.actor))+" · "+operationLabel(m,e)+" · "+clean(e.path)+" · "+t(e.evidence));
  }
  return md.join("\n");
}
