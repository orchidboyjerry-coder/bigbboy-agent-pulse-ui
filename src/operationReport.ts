import {plan} from "./pulseKernel";
import {operationLabels} from "./operationI18n";
import {pending,productName,type Operation,type TraceAlert} from "./evidenceLedger";
import type {OperationMonitor} from "./operationMonitor";

export function actorLabel(m: OperationMonitor,id:string){
  return ["unknown","human","external","sync"].includes(id)?m.label(id):productName(id);
}
export function failureText(m:OperationMonitor,a:Pick<TraceAlert,"reasonKey"|"errorCode"|"httpStatus"|"exitCode">){
  const values=[a.reasonKey?m.label(a.reasonKey):a.httpStatus==null&&a.errorCode==null?m.label("reasonMissing"):"",a.httpStatus!=null?"HTTP "+a.httpStatus:"",
    a.exitCode!=null?m.label("exitCode")+" "+a.exitCode:"",a.errorCode!=null?m.label("errorCode")+" "+a.errorCode:""];
  return values.filter(Boolean).join(" · ")||m.label("reasonMissing");
}
export function alertText(m:OperationMonitor,a:TraceAlert){
  const who=actorLabel(m,a.caller||a.actor);
  if(a.otherOp)return [a.declared?m.label("declared"):"",actorLabel(m,a.otherName||a.other)+" "+m.label(a.otherOp),
    "→",who+" "+m.label(a.op??"write")].filter(Boolean).join(" ");
  if(["failed","refused","interrupted"].includes(a.kind))return [who,a.tool||m.label("toolMissing"),
    m.label(a.op||"missing"),failureText(m,a)].join(" · ");
  return [who,a.op&&a.op!==a.kind?m.label(a.op):"",a.tool].filter(Boolean).join(" · ");
}
export function operationLabel(m: OperationMonitor,e:Operation){
  if(e.past&&pending(e))return m.label(e.op)+" · "+m.label("past")+" · "+m.label("missing");
  return m.label(e.op)+(e.state==="unknown"?" · "+m.label("missing"):" · "+m.label(e.state))+
    (e.applied?" · "+m.label("applied"):"");
}
export const dayTime=(t:number)=>new Date(t).toLocaleString();
/** Translate UI strings and supply locale-aware times and native path protection. */
export function activityReport(m:OperationMonitor,now=Date.now()){
  const packet=m.book.report(now);
  const protectedPaths=new Set<string>();
  for(const entry of [...packet.alerts,...packet.timeline,...packet.top]){
    if(entry.path&&m.protected(entry.path))protectedPaths.add(entry.path);
  }
  const names=Object.fromEntries([...m.hostList.map(h=>h.id),"human","external","sync","unknown"].map(id=>[id,actorLabel(m,id)]));
  return plan<string>("trace-report",{packet,protected:[...protectedPaths],names,date:new Date(now).toLocaleDateString(),
    labels:Object.fromEntries(Object.keys(operationLabels).map(k=>[k,m.label(k)])),
    alerts:packet.alerts.map(a=>({time:dayTime(a.at),description:alertText(m,a)})),
    events:packet.timeline.map(e=>({time:dayTime(e.at),description:operationLabel(m,e)}))});
}
