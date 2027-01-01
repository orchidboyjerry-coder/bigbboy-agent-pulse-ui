import {describePeer,peerName} from "./peerRail";
import type {Peer} from "./brainPeers";
import { App,Modal,TFile,setIcon,ButtonComponent } from "obsidian";
import type {OperationMonitor} from "./operationMonitor";
import {pending,type Operation,type TraceSummary} from "./evidenceLedger";
import {actorLabel,dayTime,operationLabel,activityReport} from "./operationReport";
import {OperationReplay} from "./operationReplay";
import {hostText} from "./hostI18n";
import {syncHostIcon} from "./dockPanel";
import {linkLabel} from "./operationSettings";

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
  private t:(k:string)=>string;
  private state?:TraceSummary;
  private windowSize=65;
  private closed=false;
  constructor(app:App,private monitor:OperationMonitor,private focus="",private peer=""){
    super(app);this.page=(focus||peer)?"timeline":"overview";this.t=k=>monitor.label(k);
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
    const m=this.monitor,t=this.t,el=this.contentEl;el.empty();
    const h=el.createDiv({cls:"bbp-history-head"});
    const caption=h.createDiv({cls:"bbp-hint",text:t("retention")});
    if(m.degraded||m.book.clipped)caption.createDiv({cls:"bbp-warning",text:t("limitedHistory")});
    this.live=h.createDiv({cls:"bbp-live"});
    this.index=el.createDiv({cls:"bbp-pages",attr:{role:"tablist"}});
    for(const [name,icon]of [["overview","chart-column"],["timeline","list"],["alerts","bell"],["hosts","plug"],["playback","play"],["daily","calendar"]]){
      const btn=this.button(this.index,t(name),()=>{this.page=name;this.windowSize=65;this.show()},icon);
      btn.dataset.page=name;btn.setAttribute("role","tab");
    }
    const tools=el.createDiv({cls:"bbp-tools bbp-selectors"});
    const range=tools.createEl("select",{attr:{"aria-label":t("timeline")}});
    for(const n of [1,3,6,12,24,48,72,168]){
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
    const scroll=this.body.scrollTop;
    const tab=this.page;
    this.live.empty();
    const jobs=m.eye.ongoing;
    const active=[...new Set(jobs.map(j=>actorLabel(m,j.actor)))].join(" · ");
    this.live.createSpan({text:jobs.length?active+" · "+t("active")+" × "+jobs.length:t("inactive")});
    for(const b of Array.from(this.index.children)){
      const key=(b as HTMLElement).dataset.page;
      b.classList.toggle("is-active",key===tab);
      b.setAttribute("aria-selected",String(key===tab));
    }
    this.body.empty();
    this.contentEl.querySelector<HTMLElement>(".bbp-selectors")?.toggleClass("is-hidden",tab==="hosts"||tab==="daily");
    if(tab==="hosts"){this.hosts();return}
    if(tab==="daily"){
      this.body.createEl("pre",{cls:"bbp-daily",text:activityReport(m)});return;
    }
    const current=m.peers.view.peers.find(p=>p.id===this.peer);
    if(current)this.peerDetail(this.body,current,false);
    const state=this.state=m.book.summary(this.hours,this.focus,this.actor,Date.now(),this.peer);
    if(tab==="overview")this.chart(state);
    const q=this.filter.toLowerCase();
    const events=state.visible.map(id=>m.book.get(id)!).filter(x=>x&&(!q||[x.path,x.previous].some(p=>p?.toLowerCase().includes(q))));
    if(tab==="playback"&&events.length){this.replay=new OperationReplay(m,events,this.body);return}
    if(tab==="alerts"){
      if(!state.alerts.length)this.empty();
      for(const a of [...state.alerts].reverse()){
        const row=this.body.createDiv({cls:"bbp-alert"});
        setIcon(row.createSpan(),"bell");
        const label=row.createDiv();
        label.createEl("strong",{text:t(a.kind)});
        label.createDiv({text:[dayTime(a.at),actorLabel(m,a.actor),a.other&&actorLabel(m,a.other)].filter(Boolean).join(" · "),cls:"bbp-hint"});
        if(a.path)this.button(row,a.path,()=>this.note(a.path));
      }
    }else if(tab!=="overview"){
      if(!events.length)this.empty();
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
    this.body.createDiv({text:t("unverified"),cls:"bbp-hint"});
    const head=this.body.createDiv({cls:"bbp-kpis"});
    for(const [label,n]of [["read",s.total.reads],["search",s.total.searches],["write",s.total.writes],["alerts",s.alertsTotal]]as const){
      const tile=head.createDiv();tile.createSpan({text:t(label)});tile.createEl("strong",{text:txt(n||0)});
    }
    this.title(t("pulse"));
    const pulse=this.body.createDiv({cls:"bbp-hours"}),max=Math.max(1,...s.hours);
    for(const [hour,n] of s.hours.entries()){
      const caption=String(hour).padStart(2,"0")+":00 · "+n;
      const col=pulse.createDiv({attr:{title:caption,"aria-label":caption}});
      const bar=col.createDiv({cls:"bbp-hour"});
      bar.style.height=Math.max(3,n*94/max)+"%";
      bar.toggleClass("is-empty",!n);
      col.createSpan({text:hour%4?"":String(hour)});
    }
    this.body.createDiv({cls:"bbp-hint",text:[t("sessions")+" "+s.sessions,t("peak")+" "+s.peak[0],t("child")+" "+s.children,t("peak")+" "+s.peak[1]].join(" · ")});
    this.title(t("actor"));
    const box=this.body.createDiv({cls:"bbp-matrix"});
    for(const name of ["actor","read","search","write","repeated","misses","contribution"])box.createEl("strong",{text:t(name)});
    for(const [id,v] of Object.entries(s.actors)){
      this.button(box,actorLabel(m,id),()=>{this.actor=id;this.build()});
      for(const key of ["reads","searches","writes","repeated","misses","added"]){
        box.createSpan({text:txt(v[key]??(key==="added"?"—":0))});
      }
    }
    const facts=Object.entries(s.actors).filter(([,v])=>v.cumulative||v.requestTokens||v.cost!=null);
    if(facts.length){
      this.title(t("usage"));
      for(const [id,v]of facts){
        const e=this.body.createDiv({cls:"bbp-row"});
        e.createEl("b",{text:actorLabel(m,id)});
        if(v.cumulative||v.requestTokens)e.createSpan({text:(v.cumulative?t("tokens"):"Token")+" · "+txt(v.cumulative??v.requestTokens)});
        if(v.cost!=null)e.createSpan({text:t("cost")+" · USD "+String(v.cost)});
      }
    }
    for(const [heading,values]of [["models",s.models],["signature",s.claims]]as const){
      if(Object.keys(values).length){
        this.title(t(heading));const high=Math.max(...Object.values(values));
        for(const [key,value]of Object.entries(values))meter(this.body,actorLabel(m,key),value,high);
      }
    }
    const ranking=Object.entries(s.files).map(([path,actors])=>({path,actors,n:Object.values(actors).reduce((v,x)=>v+x,0)})).sort((a,b)=>b.n-a.n);
    if(ranking.length){
      this.title(t("heat"));
      for(const item of ranking.slice(0,20)){
        const bar=meter(this.body,item.path,item.n,ranking[0].n);
        bar.title=Object.entries(item.actors).map(([id,n])=>actorLabel(m,id)+" × "+n).join(" · ");
        bar.tabIndex=0;bar.setAttribute("role","button");
        bar.onclick=()=>this.note(item.path);bar.onkeydown=e=>{if(e.key==="Enter")this.note(item.path)};
      }
    }
    if(s.handoffs.length){this.title(t("handoffs"));for(const id of s.handoffs.slice(-10))this.record(m.book.get(id)!)}
    this.title(t("recent"));
    for(const id of s.visible.slice(-6).reverse())this.record(m.book.get(id)!);
    if(!s.visible.length)this.empty();
  }
  private record(e:Operation){
    const m=this.monitor,t=this.t;
    const card=this.body.createEl("details",{cls:"bbp-event"});
    card.dataset.evidence=e.evidence;card.dataset.state=e.state;
    const summary=card.createEl("summary"),top=summary.createDiv({cls:"bbp-event-top"});
    const peer=e.peerName&&e.peerName!==e.actor?" · "+e.peerName:"";
    top.createEl("strong",{text:actorLabel(m,e.actor)+peer});
    top.createSpan({text:operationLabel(m,e)});
    top.createEl("time",{text:dayTime(e.at)});
    const sub=summary.createDiv({cls:"bbp-event-meta"});
    sub.createSpan({cls:"bbp-proof",text:t(e.evidence)});
    sub.createSpan({text:e.previous?e.previous+" → "+e.path:e.path||e.tool||t("noTarget")});
    const details=card.createDiv({cls:"bbp-facts"});
    const pair=(k:string,v:string)=>{details.createSpan({text:t(k)});details.createSpan({text:v})};
    pair("channel",t(e.via));if(e.past&&pending(e))pair("status",t("past"));
    for(const key of ["client","delegator","executor","agent","session","turn","call","parent","child","project","trigger","batch","task","handoff","protocol","tool","plugin","skill","phase","version","reason","model","effort","tier","goal","policy","reviewer","readOnlyHint","background","duration","input","outputTokens","tokens","context","window","load","quota","used","remaining","reset","cost","count","lines","added","removed","properties","links","tags","miss"] as const){
      const v=e[key];if(v==null||v==="")continue;
      const label=key==="input"?"inputTokens":key==="load"?"context":key==="executor"?"actor":key==="miss"?"misses":key;
      const suffix=key==="duration"?" ms":key==="load"||key==="used"?"%":key==="cost"?" USD":"";
      const value=key==="reset"?dayTime(Number(v)):typeof v==="boolean"?t(v?"yes":"no"):
        key==="phase"||key==="protocol"?t(String(v)):txt(v);
      pair(label,value+suffix);
    }
    if(e.ambiguous)pair("ambiguous",txt(e.candidates??2));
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
  private hosts(){
    const m=this.monitor,t=this.t;
    const local=m.peers.forHost("obsidian");
    if(local.length){
      const box=this.body.createDiv({cls:"bbp-host-data"});
      box.createEl("strong",{text:"Obsidian · "+t("vaultAI")});
      for(const p of local)this.peerDetail(box,p);
    }
    if(!m.hostList.length&&!local.length){this.empty();return}
    for(const host of m.hostList){
      const id=host.id,inv=m.sensors?.inventory.get(id),link=m.audit;
      const card=this.body.createDiv({cls:"bbp-host-data"});
      const head=card.createDiv({cls:"bbp-row"});
      syncHostIcon(head.createSpan({cls:"t1p-host-icon"}),host);
      head.createEl("strong",{text:host.name});
      head.createSpan({text:hostText(m.language,host.role)});
      head.createSpan({text:hostText(m.language,host.status),cls:"bbp-hint"});
      for(const p of m.peers.forHost(id))this.peerDetail(card,p);
      if(!host.enabled||!host.detected)continue;
      const fact=(k:string,value:string)=>{const line=card.createDiv({cls:"bbp-row"});line.createSpan({text:t(k),cls:"bbp-hint"});line.createSpan({text:value})};
      const via=host.evidence;
      const tags=[via.includes("installation")||via.includes("package")?t("installed"):"",via.includes("process")?t("online"):"",
        via.includes("session")?t("logging"):"",m.eye.ongoing.some(e=>e.actor===id)?t("active"):t("inactive")].filter(Boolean);
      card.createDiv({text:tags.join(" · ")});
      if(link){
        fact("channel",linkLabel(m,id));
        if(link.hasTelemetry(id))fact("otel",t("receiving"));
      }
      if(host.process){
        const p=host.process,values=[String(p.count)];
        if(p.cpu!=null)values.push("CPU "+p.cpu+"%");
        if(p.memory!=null)values.push(t("memory")+" "+(p.memory/1048576).toFixed(1)+" MiB");
        if(p.connections!=null)values.push("TCP × "+p.connections);
        if(p.foreground!=null)values.push(t("foreground")+" "+t(p.foreground?"yes":"no"));
        fact("process",values.join(" · "));
      }
      if(host.profile){
        const p=host.profile;
        for(const role of p.roles)fact("agent",[role.name,role.unread!=null?t("unread")+" "+role.unread:"",role.active?dayTime(role.active):""].filter(Boolean).join(" · "));
        for(const g of p.groups)fact("group",g.name+" · "+g.members.join(" / ")+" ("+g.members.length+"/"+g.membersCount+")");
        if(p.automationCount!=null)fact("automation",String(p.automationCount));
      }
      if(inv?.last)fact("recent",dayTime(inv.last));
      if(inv)for(const [key,list]of [["skill",inv.skills],["plugin",inv.plugins]]as const){
        if(!list.length)continue;
        const group=card.createEl("details");
        group.createEl("summary",{text:t("installed")+" · "+t(key)+" × "+list.length});
        group.createDiv({cls:"bbp-hint",text:list.join("  ·  ")});
      }
      const terms=m.book.latest(id,"quota");
      if(terms){
        if(terms.used!=null)meter(card,t("quota"),terms.used,100,"%");
        if(terms.reset)fact("reset",dayTime(terms.reset));
      }
    }
  }
  onClose(){
    this.closed=true;this.removeListener?.();
    if(this.renderTimer!==undefined)window.clearTimeout(this.renderTimer);
    this.replay?.close();this.contentEl.empty();
  }
}
