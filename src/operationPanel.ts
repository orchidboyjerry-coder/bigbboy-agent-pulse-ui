import {usageChart} from "./usageChart";
import {sessionHistory} from "./sessionHistory";
import {noteOrigins,noteDiff} from "./activityDetails";
import {describePeer,peerName} from "./peerRail";
import type {Peer} from "./brainPeers";
import { App,Modal,TFile,setIcon,ButtonComponent,Component,MarkdownRenderer } from "obsidian";
import type {OperationMonitor} from "./operationMonitor";
import {pending,isWrite,type Operation,type TraceSummary} from "./evidenceLedger";
import {actorLabel,dayTime,operationLabel,activityReport,failureText} from "./operationReport";
import {OperationReplay} from "./operationReplay";
import {hostText} from "./hostI18n";
import {syncHostIcon} from "./dockPanel";
import {alertsView,cardModels,channelStatus,count,gauges,hostStatus,hourPlot,operators,restricted,roster,sources} from "./panelViews";

function meter(el:HTMLElement,name:string,value:number,max:number,unit=""){
  const row=el.createDiv({cls:"bbp-meter"});
  row.createSpan({text:name,attr:{title:name}});
  const bar=row.createEl("progress",{attr:{max:String(Math.max(1,max)),value:String(value),"aria-label":name}});
  bar.title=String(value)+unit;
  row.createEl("strong",{text:value.toLocaleString()+unit});
  return row;
}
const txt=(v:string|number|boolean)=>typeof v==="number"?v.toLocaleString():String(v);
export class OperationPanel extends Modal{
  private page:string;
  private actor="";
  private hours=168;
  private filter="";
  private body!:HTMLElement;
  private index!:HTMLElement;
  private live!:HTMLElement;
  private removeListener?:()=>void;
  private replay?:OperationReplay;
  private renderTimer?:number;
  private previousPage="";
  private daily?:{text:string;el:HTMLElement;owner:Component};
  private releaseReport(){
    const prior=this.daily;
    this.daily=undefined;
    prior?.owner.unload();
  }
  private displayReport(text:string,scroll:number){
    const el=this.body.createDiv({cls:"bbp-daily markdown-rendered",attr:{"aria-busy":"true"}});
    const owner=new Component();
    owner.load();this.daily={text,el,owner};
    void MarkdownRenderer.render(this.app,text,el,"",owner).then(()=>{
      if(this.closed||this.daily?.el!==el)return;
      for(const table of Array.from(el.querySelectorAll<HTMLTableElement>("table"))){
        const labels=Array.from(table.tHead?.rows[0]?.cells??[],th=>th.textContent??"");
        if(!labels.length)continue;
        for(const part of Array.from(table.tBodies))for(const row of Array.from(part.rows)){
          for(const cell of Array.from(row.cells))cell.dataset.label=labels[cell.cellIndex]??"";
        }
        table.addClass("bbp-report-table");
      }
      el.removeAttribute("aria-busy");
      this.body.scrollTop=scroll;
    }).catch(()=>{
      if(this.closed||this.daily?.el!==el)return;
      el.empty();el.removeAttribute("aria-busy");
      el.createDiv({cls:"bbp-warning",text:this.t("reportError")});
      this.releaseReport();
    });
  }
  private t:(k:string)=>string;
  private state?:TraceSummary;
  private windowSize=65;
  private closed=false;
  constructor(app:App,private monitor:OperationMonitor,private focus="",private peer="",private principal=""){
    super(app);this.page=principal?"receipts":(focus||peer)?"timeline":"overview";this.t=k=>monitor.label(k);
  }
  onOpen(){
    this.modalEl.addClass("bbp-history");
    this.titleEl.setText(this.t("monitor"));
    this.build();
    this.removeListener=this.monitor.book.listen(()=>{
      if(this.closed||this.page==="playback"||this.renderTimer!==undefined)return;
      this.renderTimer=window.setTimeout(()=>{
        this.renderTimer=undefined;
        if(this.closed||this.page==="playback"||this.body.querySelector("details[open]"))return;
        this.show();
      },750);
    });
  }
  private button(parent:HTMLElement,label:string,run:()=>void,icon?:string){
    const b=new ButtonComponent(parent).buttonEl;
    b.setAttribute("aria-label",label);b.title=label;
    if(icon)setIcon(b.createSpan(),icon);
    b.createSpan({text:label});b.addEventListener("click",run);return b;
  }
  private build(){
    this.releaseReport();
    const m=this.monitor,t=this.t,el=this.contentEl;el.empty();
    const h=el.createDiv({cls:"bbp-history-head"});
    const caption=h.createDiv({cls:"bbp-hint",text:t("retention")});
    if(m.degraded||m.book.clipped)restricted(caption,m,"limitedHistory");
    this.live=h.createDiv({cls:"bbp-live"});
    this.index=el.createDiv({cls:"bbp-pages",attr:{role:"tablist"}});
    for(const [name,icon]of [["overview","chart-column"],["usage","chart-no-axes-combined"],["timeline","list"],["sessionTree","git-fork"],["changes","file-diff"],["receipts","receipt-text"],["alerts","bell"],["hosts","plug"],["playback","play"],["daily","calendar"]]){
      const btn=this.button(this.index,t(name),()=>{this.page=name;this.windowSize=65;this.show()},icon);
      btn.dataset.page=name;btn.setAttribute("role","tab");
    }
    const tools=el.createDiv({cls:"bbp-tools bbp-selectors"});
    const range=tools.createEl("select",{attr:{"aria-label":t("timeline")}});
    for(const n of [1,2,3,6,12,24,48,72,96,120,144,168]){
      const option=range.createEl("option",{text:n<48?n+" "+t("hours"):n/24+" "+t("days"),value:String(n)});
      option.selected=n===this.hours;
    }
    range.onchange=()=>{this.hours=Number(range.value);this.show()};
    const filter=tools.createEl("select",{attr:{"aria-label":t("actor")}});
    filter.createEl("option",{text:t("all"),value:""});
    const actors=new Set(m.book.list().map(e=>e.actor));
    for(const id of actors){
      const option=filter.createEl("option",{text:actorLabel(m,id),value:id});
      option.selected=id===this.actor;
    }
    filter.onchange=()=>{this.actor=filter.value;this.show()};
    if(this.principal){
      const name=m.audit?.clients.find(c=>c.id===this.principal)?.name??actorLabel(m,this.principal);
      this.button(tools,name+" ×",()=>{this.principal="";this.build()});
    }
    if(this.peer){
      const selected=m.peers.view.peers.find(p=>p.id===this.peer);
      this.button(tools,(selected?peerName(selected):t("child"))+" ×",()=>{this.peer="";this.build()});
    }
    if(this.focus)this.button(tools,this.focus+" ×",()=>{this.focus="";this.build()});
    else{
      const query=tools.createEl("input",{attr:{type:"search",placeholder:t("filter"),"aria-label":t("filter")}});
      query.value=this.filter;
      query.onchange=()=>{this.filter=query.value.trim();this.page="timeline";this.show()};
    }
    this.button(tools,t("refresh"),()=>this.build(),"refresh-cw");
    this.body=el.createDiv({cls:"bbp-page",attr:{role:"tabpanel"}});
    this.show();
  }
  private show(){
    const m=this.monitor,t=this.t;
    this.replay?.close();this.replay=undefined;
    const tab=this.page;
    const same=this.previousPage===tab;
    const scroll=same?this.body.scrollTop:0;
    this.previousPage=tab;
    this.live.empty();
    const jobs=m.eye.ongoing;
    const active=[...new Set(jobs.map(j=>actorLabel(m,j.actor)+" · "+t(j.state==="waiting"&&j.op==="approval"?"awaitApproval":
      j.state==="waiting"&&j.op==="input"?"awaitInput":j.state)))].join(" · ");
    this.live.createSpan({text:jobs.length?active+" × "+jobs.length:t("inactive")});
    for(const b of Array.from(this.index.children)){
      const key=(b as HTMLElement).dataset.page;
      b.classList.toggle("is-active",key===tab);
      b.setAttribute("aria-selected",String(key===tab));
    }
    const markdown=tab==="daily"?activityReport(m):undefined;
    if(markdown!==undefined&&this.daily?.text===markdown&&this.daily.el.parentElement===this.body)return;
    this.releaseReport();
    this.body.empty();
    this.body.scrollTop=0;
    this.contentEl.querySelector<HTMLElement>(".bbp-selectors")?.toggleClass("is-hidden",tab==="hosts"||tab==="daily");
    if(tab==="hosts"){this.hosts(m.book.summary(168,"","",Date.now(),"","",{panel:true}));return}
    if(markdown!==undefined){this.displayReport(markdown,scroll);return}
    const current=m.peers.view.peers.find(p=>p.id===this.peer);
    if(current)this.peerDetail(this.body,current,false);
    const filter={hours:this.hours,path:this.focus,actor:this.actor,now:Date.now(),peer:this.peer,
        principal:this.principal,q:this.filter,changes:tab==="changes",panel:true};
    const state=this.state=m.book.summary(this.hours,this.focus,this.actor,filter.now,this.peer,this.principal,filter);
    if(tab==="usage"){usageChart(this.body,m,state.dashboard.usage);return}
    if(tab==="overview")this.chart(state);
    if(this.focus&&["timeline","changes"].includes(tab))noteOrigins(this.body,m,this.focus);
    const events=tab==="receipts"?m.book.receipts(filter):state.matches.map(id=>m.book.get(id)!);
    if(tab==="sessionTree"){sessionHistory(this.body,m,events,p=>this.note(p));return}
    if(tab==="playback"&&events.length){this.replay=new OperationReplay(m,events,this.body);return}
    if(tab==="alerts"){
      alertsView(this.body,m,state.dashboard.groups,p=>this.note(p));
    }else if(tab!=="overview"){
      if(!events.length)this.empty();
      if(tab==="changes"&&state.unknownChanges){
        this.body.createDiv({cls:"bbp-hint bbp-source-hint",text:t("unknownChanges").replace("{n}",state.unknownChanges.toLocaleString())});
      }
      for(const r of events.slice(-this.windowSize).reverse())this.record(r);
      if(events.length>this.windowSize)this.button(this.body,t("more"),()=>{this.windowSize+=80;this.show()});
    }
    this.body.scrollTop=scroll;
  }
  private note(path:string){this.focus=path;this.filter="";this.page="timeline";this.build()}
  private empty(){this.body.createDiv({text:this.t("noData"),cls:"bbp-hint bbp-empty"})}
  private title(text:string){this.body.createEl("h4",{text})}
  private chart(s:TraceSummary){
    const m=this.monitor,t=this.t;
    const about=this.body.createDiv({cls:"bbp-hint"});
    for(const part of t("unverified").split(/(\S*’\S+)/u)){
      if(part.includes("’"))about.createSpan({text:part,cls:"bbp-nobreak"});
      else about.append(part);
    }
    const head=this.body.createDiv({cls:"bbp-kpis"});
    for(const [label,n]of [["read",s.total.reads],["search",s.total.searches],["write",s.total.writes],["alerts",s.alertsTotal]]as const){
      const tile=head.createDiv();count(tile,n??0);tile.createSpan({cls:"bbp-kpi-label",text:t(label)});
    }
    this.title(t("pulse"));
    hourPlot(this.body,m,s.dashboard.hours);
    sources(this.body,m,s,()=>{this.page="sessionTree";this.show()});
    this.title(t("actor"));
    operators(this.body,m,s.dashboard.bars,id=>{this.actor=id;this.build()});
    for(const [heading,values]of [["models",s.models],["signature",s.claims]]as const){
      if(Object.keys(values).length){
        this.title(t(heading));const high=Math.max(...Object.values(values));
        for(const [key,value]of Object.entries(values))meter(this.body,actorLabel(m,key),value,high);
      }
    }
    const ranking=s.dashboard.notes;
    if(ranking.length){
      this.title(t("heat"));
      for(const item of ranking){
        const bar=meter(this.body,item.path,item.n,ranking[0].n);
        bar.title=Object.entries(item.actors).map(([id,n])=>actorLabel(m,id)+" × "+n).join(" · ");
        bar.tabIndex=0;bar.setAttribute("role","button");
        bar.onclick=()=>this.note(item.path);bar.onkeydown=e=>{if(e.key==="Enter")this.note(item.path)};
      }
    }
    if(s.dashboard.transfers.length){
      this.title(t("handoffs"));
      for(const transfer of s.dashboard.transfers){
        const x=m.book.get(transfer.id);if(!x)continue;
        const taken=transfer.actions.map(id=>m.book.get(id)).filter((r):r is Operation=>!!r);
        const label=transfer.target;
        const group=this.body.createEl("details",{cls:"bbp-transfer"});
        group.createEl("summary",{text:[actorLabel(m,transfer.source)+" → "+actorLabel(m,label),
          t(transfer.stage),x.handoff||x.task,t(x.evidence)].filter(Boolean).join(" · ")});
        group.addEventListener("toggle",()=>{
          if(!group.open||group.childElementCount>1)return;
          for(const r of [x,...taken]){
            const line=group.createDiv({cls:"bbp-row"});
            line.createSpan({text:[dayTime(r.at),actorLabel(m,r.caller||r.actor),operationLabel(m,r),r.task,r.session,r.call].filter(Boolean).join(" · ")});
            if(r.path)this.button(line,r.path,()=>this.note(r.path!));
          }
        });
      }
    }
    this.title(t("recent"));
    for(const id of s.dashboard.recent)this.record(m.book.get(id)!);
    if(!s.visible.length)this.empty();
  }
  private record(e:Operation){
    const m=this.monitor,t=this.t;
    const card=this.body.createEl("details",{cls:"bbp-event"});
    card.dataset.evidence=e.evidence;card.dataset.state=e.state;
    const summary=card.createEl("summary"),top=summary.createDiv({cls:"bbp-event-top"});
    const peer=e.caller&&e.caller!==e.actor?" · "+e.caller:e.peerName&&e.peerName!==e.actor?" · "+e.peerName:"";
    const unknown=e.actor==="unknown";
    const groupUnknown=this.page==="changes"&&unknown&&!peer;
    const target=e.previous?e.previous+" → "+e.path:e.path||e.tool||t("noTarget");
    top.createEl("strong",{text:groupUnknown?target:actorLabel(m,e.actor)+peer});
    top.createSpan({text:[e.protocol==="mcp"?[e.server||e.plugin,e.tool].filter(Boolean).join("/"):"",operationLabel(m,e)].filter(Boolean).join(" · ")});
    top.createEl("time",{text:dayTime(e.at)});
    if(!groupUnknown){
      const sub=summary.createDiv({cls:"bbp-event-meta"});
      if(!unknown||e.evidence!=="unknown")sub.createSpan({cls:"bbp-proof",text:t(e.evidence)});
      sub.createSpan({text:target});
    }
    const details=card.createDiv({cls:"bbp-facts"});
    const pair=(k:string,v:string,numeric=false)=>{details.createSpan({text:t(k)});details.createSpan({text:v,cls:numeric?"is-numeric":""})};
    pair("channel",t(e.via));
    pair("operationId",e.id);
    if(isWrite(e.op)||e.device||e.collaborator||e.automation)pair("location",t(e.location??"missing"));if(e.past&&pending(e))pair("status",t("past"));
    for(const key of ["caller","principal","device","collaborator","automation","server","parentSession","parentTurn","linksAdded","linksRemoved","client","delegator","executor","agent","session","turn","call","parent","child","project","trigger","batch","task","handoff","protocol","tool","plugin","skill","phase","version","reason","model","effort","tier","goal","policy","reviewer","readOnlyHint","background","duration","input","outputTokens","tokens","context","window","load","quota","used","remaining","remainingPercent","windowMinutes","reset","cost","count","lines","added","removed","properties","links","tags","miss"] as const){
      const v=e[key];if(v==null||v==="")continue;
      const label=key==="input"?"inputTokens":key==="load"?"context":key==="executor"?"actor":key==="miss"?"misses":key;
      const suffix=key==="duration"?" ms":key==="load"||key==="used"||key==="remainingPercent"?"%":key==="cost"?" USD":"";
      const value=key==="reset"?dayTime(Number(v)):typeof v==="boolean"?t(v?"yes":"no"):
        key==="phase"||key==="protocol"||key==="quota"?t(String(v)):txt(v);
      pair(label,value+suffix,typeof v==="number");
    }
    if(["failed","refused","interrupted"].includes(e.state))pair("failureCause",failureText(m,e));
    if(e.hunks?.length)card.addEventListener("toggle",()=>{
      if(card.open&&!card.querySelector(".bbp-diff"))noteDiff(card,m,e);
    });
    if(e.ambiguous)pair("ambiguous",txt(e.candidates??2),true);
    if(e.path){
      const actions=card.createDiv({cls:"bbp-tools"});
      this.button(actions,t("noteHistory"),()=>this.note(e.path!));
      const f=this.app.vault.getAbstractFileByPath(e.path);
      if(f instanceof TFile)this.button(actions,t("openNote"),()=>{this.close();void this.app.workspace.getLeaf(false).openFile(f)});
    }
  }
  private peerDetail(owner:HTMLElement,p:Peer,open=true){
    const row=owner.createDiv({cls:"bbp-peer-info",attr:{"data-peer":p.id}});
    const label=peerName(p);
    if(open){
      const name=row.createEl("strong",{text:label,attr:{role:"button",tabindex:"0"}});
      const inspect=()=>{this.actor="";this.focus="";this.filter="";this.peer=p.id;this.page="timeline";this.build()};
      name.onclick=inspect;
      name.onkeydown=ev=>{if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();inspect()}};
    }else row.createEl("strong",{text:p.parent==="obsidian"?"Obsidian":actorLabel(this.monitor,p.parent)});
    row.createSpan({text:describePeer(p,this.monitor.language)});
  }
  private hosts(state:TraceSummary){
    const m=this.monitor,t=this.t;
    const local=m.peers.forHost("obsidian");
    if(local.length){
      const box=this.body.createDiv({cls:"bbp-host-data"});
      box.createEl("strong",{text:"Obsidian · "+t("vaultAI")});
      for(const p of local)this.peerDetail(box,p);
    }
    if(!m.hostList.length&&!local.length){this.empty();return}
    const models=cardModels(m);
    for(const host of m.hostList){
      const id=host.id,inv=m.sensors?.inventory.get(id),link=m.audit;
      const data=models.get(id)!;
      const card=this.body.createDiv({cls:"bbp-host-data",attr:{"data-host":id}});
      const head=card.createDiv({cls:"bbp-row"});
      syncHostIcon(head.createSpan({cls:"t1p-host-icon"}),host);
      head.createEl("strong",{text:host.name});
      head.createSpan({text:hostText(m.language,host.role)});
      hostStatus(head,m,host);
      for(const p of m.peers.forHost(id))this.peerDetail(card,p);
      if(!host.enabled||!host.detected)continue;
      const fact=(k:string,value:string)=>{const line=card.createDiv({cls:"bbp-row"});line.createSpan({text:t(k),cls:"bbp-hint"});line.createSpan({cls:"bbp-number",text:value})};
      const tags=[...data.indicators.map(t),t(data.active?"active":"inactive")];
      card.createDiv({cls:"bbp-hint",text:tags.join(" · ")});
      if(link){
        const line=card.createDiv({cls:"bbp-row"});
        line.createSpan({cls:"bbp-hint",text:t("channel")});
        channelStatus(line,m,id,data.channel);
        if(link.hasTelemetry(id))fact("otel",t("receiving"));
      }
      if(id==="grok"){
        roster(card,m,data);
        if(host.profile?.automationCount!=null)fact("automation",String(host.profile.automationCount));
      }
      if(host.process){
        const p=host.process;
        gauges(card,m,data,host.name);
        if(p.connections!=null)fact("TCP",String(p.connections));
        if(p.foreground!=null)fact("foreground",t(p.foreground?"yes":"no"));
      }
      if(inv?.last)fact("recent",dayTime(inv.last));
      if(inv)for(const [key,list]of [["skill",inv.skills],["plugin",inv.plugins]]as const){
        if(!list.length)continue;
        const group=card.createEl("details");
        group.createEl("summary",{text:t("installed")+" · "+t(key)+" × "+list.length});
        group.createDiv({cls:"bbp-hint",text:list.join("  ·  ")});
      }
      const pools=state.dashboard.quotas[id]??[];
      if(!pools.length){
        const quota=card.createDiv({cls:"bbp-row"});
        quota.createSpan({text:t("quota")});restricted(quota,m,"whyQuota",host.name);
      }
      for(const terms of pools){
        const pool=terms.quota||"quota";
        const desc=[t(pool),terms.windowMinutes?terms.windowMinutes+" min":"",terms.limited?t("limited"):"",dayTime(terms.at)].filter(Boolean);
        card.createDiv({cls:"bbp-hint",text:desc.join(" · ")});
        if(terms.used!=null)meter(card,t("used"),terms.used,100,"%");
        if(terms.remainingPercent!=null)fact("remaining",terms.remainingPercent+"%");
        if(terms.remaining!=null)fact("remaining",txt(terms.remaining));
        if(terms.reset)fact("reset",dayTime(terms.reset));
      }
    }
  }
  onClose(){
    this.closed=true;this.removeListener?.();this.releaseReport();
    if(this.renderTimer!==undefined)window.clearTimeout(this.renderTimer);
    this.replay?.close();this.contentEl.empty();
  }
}
