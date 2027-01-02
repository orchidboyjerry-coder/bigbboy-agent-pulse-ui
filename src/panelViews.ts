import { setIcon } from "obsidian";
import type {Operation,TraceAlert,TraceSummary} from "./evidenceLedger";
import type {OperationMonitor} from "./operationMonitor";
import {actorLabel,alertText,dayTime,failureText} from "./operationReport";
import {plan} from "./pulseKernel";
import {hostText} from "./hostI18n";
import type {HostSnapshot} from "./hostModel";

type Hour={hour:number;n:number|null;height:number};
type Share={id:string;n:number;share:number};
type Skill={actor:string;name:string;called?:number;reference?:number;accessed?:number;loaded?:number};
type Device={actor:string;location:string;device:string;collaborator:string;automation:string;count:number;at:number;evidence:string;id:string};
type AlertGroup={kind:string;count:number;items:TraceAlert[];clipped:boolean;severity:"failure"|"warning";start:number;end:number;marks:{pct:number;first:number;last:number;count:number}[]};
type Bar={id:string;tone:number;total:number;parts:{key:string;n:number;share:number}[]};
export interface UsageView{
  total:number|null;cost:number|null;hours:Hour[];days:{day:number;hours:Hour[]}[];
  models:Share[];actors:Share[];points:TraceSummary["usage"]["points"];
}
export interface Dashboard{
  hours:Hour[];bars:Bar[];usage:UsageView;groups:AlertGroup[];childCount:number;
  devices:Device[];skills:Skill[];quotas:Record<string,Operation[]>;recent:string[];
  notes:{path:string;actors:Record<string,number>;n:number}[];
  transfers:(TraceSummary["transfers"][number]&{stage:"taken"|"delegated"})[];
}
type Member={name:string;caption:string;icon:string;unread?:number;active?:number;tone:number;recent:boolean};
type Team={name:string;avatars:Member[];members:number;found:number};
type Channel={label:string;kind:"restricted"|"error"|"offline"|"ok";help:string};
export interface Card{
  id:string;roles:Member[];teams:Team[];indicators:string[];channel:Channel;active:boolean;
  gauges:{key:string;value:number|null;share:number|null}[];
}
export const count=(el:HTMLElement,n:number|string)=>el.createSpan({cls:"bbp-number",text:typeof n==="number"?n.toLocaleString():n});
export function restricted(el:HTMLElement,m:OperationMonitor,key:string,who=""){
  const hint=m.label(key).replace("{host}",who);
  const badge=el.createSpan({cls:"bbp-restricted",attr:{tabindex:"0",title:hint,
    "aria-label":m.label("restricted")+" · "+hint,"data-limit":key}});
  setIcon(badge.createSpan(),"lock");
  badge.createSpan({text:m.label("restricted")});
  return badge;
}
export function channelState(m:OperationMonitor,id:string){
  return plan<Channel>("trace-channel",{channel:m.audit?.state(id)??"off",hookOnly:m.audit?.needsTelemetry(id)});
}
export function hostStatus(el:HTMLElement,m:OperationMonitor,h:HostSnapshot){
  if(h.status==="missing")return restricted(el,m,"whyHost",h.name);
  return el.createSpan({cls:"bbp-host-state",text:hostText(m.language,h.status),attr:{"data-state":h.status}});
}
export function channelStatus(el:HTMLElement,m:OperationMonitor,id:string,model?:Channel){
  const state=model??channelState(m,id);
  if(state.kind==="restricted")return restricted(el,m,state.help,actorLabel(m,id));
  return el.createSpan({cls:"bbp-host-state",text:m.label(state.label),attr:{"data-state":state.kind}});
}
export function cardModels(m:OperationMonitor){
  const hosts=m.hostList.map(h=>({id:h.id,process:h.process,evidence:h.evidence,channel:m.audit?.state(h.id)??"off",
    hookOnly:m.audit?.needsTelemetry(h.id),profile:h.profile&&{roles:h.profile.roles,groups:h.profile.groups}}));
  const models=plan<Card[]>("trace-cards",{hosts,live:m.eye.ongoing.map(e=>e.actor),now:Date.now()});
  return new Map(models.map(c=>[c.id,c]));
}
export function hourPlot(el:HTMLElement,m:OperationMonitor,hours:Hour[],tokens=false){
  const bars=el.createDiv({cls:"bbp-hours"+(tokens?" bbp-token-hours":""),attr:{role:"list","aria-label":m.label(tokens?"tokenHeat":"pulse")}});
  for(const {hour,n,height}of hours){
    const title=String(hour).padStart(2,"0")+":00 · "+(n==null?m.label("noMeasurement"):n.toLocaleString());
    const col=bars.createDiv({attr:{title,role:"listitem","aria-label":title}});
    const slot=col.createDiv({cls:"bbp-hour-slot"});
    const bar=slot.createDiv({cls:"bbp-hour"});
    bar.style.height=height+"%";
    bar.toggleClass("is-empty",!n);
    if(n==null)col.addClass("bbp-not-measured");
    col.createSpan({text:hour%4?"":String(hour)});
  }
}
export function operators(el:HTMLElement,m:OperationMonitor,items:Bar[],choose:(actor:string)=>void){
  const list=el.createDiv({cls:"bbp-actors"});
  const legend=list.createDiv({cls:"bbp-stack-key"});
  for(const key of ["read","search","write","repeated","misses"]){
    const field=legend.createSpan({cls:"bbp-key"});
    field.createSpan({cls:"bbp-dot",attr:{"data-action":key}});
    field.createSpan({text:m.label(key)});
  }
  if(!items.length){list.createDiv({cls:"bbp-hint",text:m.label("noData")});return}
  for(const item of items){
    const row=list.createDiv({cls:"bbp-actor-line"});
    const name=row.createSpan({cls:"bbp-actor-name",attr:{role:"button",tabindex:"0"}});
    name.createSpan({cls:"bbp-dot",attr:{"data-tone":String(item.tone)}});
    name.createSpan({text:actorLabel(m,item.id)});
    name.onclick=()=>choose(item.id);
    name.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose(item.id)}};
    const desc=item.parts.map(p=>m.label(p.key)+" "+p.n.toLocaleString()).join(" · ");
    const chart=row.createDiv({cls:"bbp-stack",attr:{title:desc,role:"img","aria-label":desc}});
    for(const part of item.parts){
      const text=m.label(part.key)+" · "+part.n.toLocaleString();
      const piece=chart.createSpan({cls:"bbp-segment",attr:{"data-action":part.key,"data-count":String(part.n),title:text}});
      piece.style.flexGrow=String(part.n);
    }
    count(row,item.total);
  }
  list.createDiv({cls:"bbp-hint",text:m.label("barHelp")});
}
export function skillLine(el:HTMLElement,m:OperationMonitor,item:Skill){
  const line=el.createDiv({cls:"bbp-skill-stat"});
  line.createEl("strong",{text:[item.actor?actorLabel(m,item.actor):"",item.name].filter(Boolean).join(" · ")});
  for(const k of ["called","reference","accessed","loaded"]as const){
    if(item[k]){
      const mark=line.createSpan({cls:"bbp-inline-stat"});mark.createSpan({text:m.label(k)});count(mark,item[k]!);
    }
  }
}
export function sources(el:HTMLElement,m:OperationMonitor,s:TraceSummary,openTree:()=>void){
  const d=s.dashboard;
  const summary=el.createDiv({cls:"bbp-session-counts"});
  for(const [k,value]of [["sessions",s.sessions],["peak",s.peak[0]]]as const){
    const field=summary.createSpan({cls:"bbp-inline-stat"});field.createSpan({text:m.label(k)});count(field,value);
  }
  const areas=el.createDiv({cls:"bbp-sources"});
  for(const [key,ico,n,why] of [["child","git-fork",d.childCount,"whyChildren"],
    ["deviceOrigin","monitor-smartphone",d.devices.length,"whyDevices"],["skillUsage","book-open",d.skills.length,"whySkills"]]as const){
    const parent=areas.createDiv({cls:"bbp-source",attr:{"data-source":key}});
    const label=parent.createDiv({cls:"bbp-source-name"});setIcon(label.createSpan(),ico);label.createSpan({text:m.label(key)});
    if(!n){
      restricted(parent,m,why);
      parent.createSpan({cls:"bbp-hint bbp-limit-note",text:m.label(why)});
    }else if(key==="child"){
      const jump=parent.createSpan({cls:"bbp-inline-stat bbp-open-tree",attr:{tabindex:"0",role:"button"}});
      count(jump,n);jump.createSpan({text:m.label("sessionTree")});jump.onclick=openTree;
      jump.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openTree()}};
      if(s.peak[1])parent.createSpan({cls:"bbp-hint",text:m.label("peak")+" "+s.peak[1]});
    }else{
      const info=parent.createEl("details",{cls:"bbp-source-data"});
      info.dataset.bbpKey="source-"+key;
      const caption=info.createEl("summary");
      count(caption,n);caption.createSpan({text:m.label("details")});
      if(key==="deviceOrigin"){
        for(const r of d.devices){
          const line=info.createDiv({cls:"bbp-device-stat"});
          line.createEl("strong",{text:[actorLabel(m,r.actor),m.label(r.location),r.device].filter(Boolean).join(" · ")});
          for(const k of ["collaborator","automation"] as const)if(r[k])line.createDiv({text:m.label(k)+" · "+r[k]});
          line.createSpan({cls:"bbp-hint",text:[m.label(r.evidence),dayTime(r.at)].join(" · ")});count(line," × "+r.count);
        }
      }else for(const skill of d.skills)skillLine(info,m,skill);
    }
  }
}
export function alertsView(el:HTMLElement,m:OperationMonitor,groups:AlertGroup[],open:(path:string)=>void){
  if(!groups.length){el.createDiv({cls:"bbp-empty bbp-hint",text:m.label("noData")});return}
  for(const g of groups){
    const wrap=el.createEl("details",{cls:"bbp-alert-group",attr:{"data-kind":g.kind}});
    wrap.dataset.bbpKey="alert-"+g.kind;
    wrap.dataset.severity=g.severity;
    const head=wrap.createEl("summary");
    setIcon(head.createSpan({cls:"bbp-alert-icon"}),"bell");
    const title=head.createEl("strong");title.createSpan({text:m.label(g.kind)});count(title," × "+g.count.toLocaleString());
    const range=dayTime(g.start)+" → "+dayTime(g.end);
    const axis=head.createSpan({cls:"bbp-week",attr:{role:"img","aria-label":range,title:range}});
    const track=axis.createSpan({cls:"bbp-week-track"});
    for(let i=0;i<=7;i++)track.createSpan({cls:"bbp-week-tick"});
    for(const mark of g.marks){
      const when=mark.first===mark.last?dayTime(mark.last):dayTime(mark.first)+" – "+dayTime(mark.last);
      const hint=when+" · "+m.label(g.kind)+" ×"+mark.count;
      const dot=track.createSpan({cls:"bbp-week-dot",attr:{title:hint,"aria-label":hint}});
      dot.style.left=mark.pct+"%";
    }
    axis.createSpan({text:m.label("weekAgo")});axis.createSpan({text:m.label("now")});
    const legend=head.createSpan({cls:"bbp-week-key"});
    for(const [tone,key] of [["failure","failureLegend"],["warning","alert"]]){
      const item=legend.createSpan();item.createEl("i",{attr:{"data-tone":tone}});item.createSpan({text:m.label(key)});
    }
    setIcon(head.createSpan({cls:"bbp-chevron"}),"chevron-down");
    wrap.addEventListener("toggle",()=>{
      if(!wrap.open||wrap.childElementCount>1)return;
      const body=wrap.createDiv({cls:"bbp-alert-items"});
      for(const a of g.items){
        const row=body.createDiv({cls:"bbp-alert"});
        const left=row.createDiv({cls:"bbp-alert-main"});
        left.createEl("time",{text:dayTime(a.at)});
        if(["failed","refused","interrupted"].includes(a.kind)){
          left.createEl("strong",{text:[actorLabel(m,a.caller||a.actor),a.tool||m.label("toolMissing"),m.label(a.op||"missing")].join(" · ")});
          left.createSpan({cls:"bbp-failure",text:failureText(m,a)});
        }else left.createEl("strong",{text:alertText(m,a)});
        if(a.path&&!m.protected(a.path)){
          const aside=row.createSpan({cls:"bbp-alert-path",attr:{role:"button",tabindex:"0","aria-label":a.path}});
          aside.createSpan({text:a.path});setIcon(aside.createSpan(),"file-text");
          aside.onclick=()=>open(a.path);
          aside.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open(a.path)}};
        }
      }
      if(g.clipped)body.createDiv({cls:"bbp-hint",text:m.label("recentAlerts")});
    });
  }
}
function avatar(root:HTMLElement,m:OperationMonitor,v:Member,mini:boolean){
  const title=[v.name,v.unread!=null?m.label("unread")+" "+v.unread:"",v.active?m.label("recent")+" "+dayTime(v.active):""].filter(Boolean).join(" · ");
  const slot=root.createDiv({cls:"bbp-role"+(mini?" is-small":""),attr:{title,"aria-label":title}});
  const face=slot.createSpan({cls:"bbp-role-icon",attr:{"data-tone":String(v.tone)}});
  if(v.icon)face.createSpan({text:v.icon,cls:"bbp-role-glyph"});
  else setIcon(face.createSpan(),"bot");
  if(!mini){
    if(v.unread&&v.unread>0)face.createSpan({cls:"bbp-unread",text:String(v.unread)});
    face.createSpan({cls:"bbp-activity-dot",attr:{"data-active":String(v.recent),title:m.label("activityWindow")}});
    slot.createSpan({cls:"bbp-role-name",text:v.caption});
  }
}
export function roster(el:HTMLElement,m:OperationMonitor,data:Card){
  if(data.roles.length){
    const people=el.createDiv({cls:"bbp-roles",attr:{"aria-label":m.label("agent")}});
    for(const role of data.roles)avatar(people,m,role,false);
  }else restricted(el,m,"whyRoster","Grok Bot");
  for(const team of data.teams){
    const line=el.createDiv({cls:"bbp-group-members"});
    line.createSpan({text:team.name});
    const avatars=line.createDiv({cls:"bbp-member-strip"});
    for(const member of team.avatars)avatar(avatars,m,member,true);
    count(line,team.found+"/"+team.members);
  }
}
export function gauges(el:HTMLElement,m:OperationMonitor,data:Card,who:string){
  const list=el.createDiv({cls:"bbp-gauges"});
  for(const {key,value,share}of data.gauges){
    const item=list.createDiv({cls:"bbp-gauge",attr:{"data-gauge":key}});
    const disk=item.createSpan({cls:"bbp-wheel",attr:{"aria-hidden":"true"}});
    disk.style.setProperty("--bbp-pct",String(share??0)+"%");
    setIcon(disk.createSpan(),key==="cpu"?"cpu":key==="process"?"layers":"memory-stick");
    const label=item.createDiv();
    label.createDiv({cls:"bbp-hint",text:key==="cpu"?"CPU":m.label(key)});
    if(value==null)restricted(label,m,"whyMetrics",who);
    else{
      count(label,value.toLocaleString()+(key==="memory"?" MiB":key==="cpu"?"%":""));
      item.title=key==="cpu"?value.toLocaleString()+"%":m.label("gaugeScope")+" · "+share+"%";
    }
  }
}
