import {setIcon} from "obsidian";
import type {Peer} from "./brainPeers";
import {productName} from "./evidenceLedger";
import {tr} from "./operationI18n";

const labels:Record<Peer["kind"],string>={mcp:"mcp",plugin:"vaultAI",report:"checkIn"};
export const peerName=(peer:Peer)=>peer.name===peer.parent?productName(peer.name):peer.name;
export function describePeer(peer:Peer,lang:string){
  const word=(s:string)=>tr(lang,s);
  const detail=[peerName(peer),word(labels[peer.kind])];
  if(peer.installed)detail.push(word("installed")+(peer.version?" "+peer.version:""));
  if(peer.enabled!=null)detail.push(word(peer.enabled?"enabled":"disabled"));
  if(peer.kind==="mcp")detail.push(word(peer.state==="connected"?"connected":peer.state==="offline"?"offline":"connectionUnknown"));
  if(peer.metadata&&!peer.reported)detail.push(word("fileSignal"));
  if(peer.reported)detail.push(word("declared"));
  if(peer.kind==="report"&&peer.state==="offline")detail.push(word("offline"));
  if(peer.kind==="plugin"&&peer.installed)detail.push(word("unknownWriter"));
  if(peer.recent)detail.push(word("recent"));
  if(peer.last)detail.push(new Date(peer.last).toLocaleString());
  if(peer.reads+peer.writes)detail.push(word("declaredCounts")+" · "+word("read")+" "+peer.reads+" · "+word("write")+" "+peer.writes);
  return detail.join(" · ");
}

import { plan } from "./pulseKernel";
import type { Participant,Owner,RailState } from "./operationMonitor";
import type { HostSnapshot } from "./hostModel";

type Assignment=Owner&{path:string;state:"read"|"write"};
type Work=Participant["state"]|"running";
type Rank={index:number;state:Work};
type Row=Rank&{top:number;size:number;width:number;wide:boolean};
type Fit={top:number;direct:number;overflow:number;left:number;height:number;width:number;
  span:number;next:number;visible:Row[];ranked:Rank[];routes:Record<string,string>;traces:number[][]};
export class ParticipantRail{
  private entries=new Map<string,HTMLElement>();
  private selected="";
  private state:RailState={people:[],owners:{}};
  private duty:Assignment[]=[];
  private turn=0;
  private lang="auto";
  private hosts:readonly HostSnapshot[]=[];
  private pop?:HTMLElement;
  private more?:HTMLElement;
  private last="";
  private box?:Fit;
  private full=false;
  private links=true;
  private handoffs:string[]=[];
  private circuit?:SVGSVGElement;
  private traceKey="";
  private hint?:HTMLElement;
  private view?:HTMLElement;
  constructor(private host:HTMLElement,private dock:HTMLElement,private cards:HTMLElement,
    private renderIcon:(el:HTMLElement,h:HostSnapshot)=>void,private changed:()=>void,private inspect:(id:string)=>void){}

  private hovered?:string;
  pointAt(key?:string){
    if(this.hovered===key)return;
    this.hovered=key;
    for(const [id,el] of this.entries)el.toggleClass("bbp-pointed",id===key);
    this.more?.toggleClass("bbp-pointed",!!key&&!this.entries.has(key));
  }
  get focus(){return this.selected}
  get participants(){return this.state.people}
  get assignments(){return this.duty}
  get paths(){
    if(!this.selected)return [];
    return this.duty.length?this.duty.filter(d=>d.key===this.selected).map(d=>d.path):
      this.state.people.find(p=>p.key===this.selected)?.paths??[];
  }
  sync(state:RailState,hosts:readonly HostSnapshot[],lang:string,full=false,handoffs=new Set<string>(),links=true){
    this.full=full;this.handoffs=[...handoffs];this.links=links;
    const signature=JSON.stringify([state.people,hosts.map(h=>[h.id,h.icon?.length]),lang,full,this.handoffs,links]);
    this.state=state;this.hosts=hosts;this.lang=lang;
    if(signature===this.last&&this.view?.isConnected)return;
    this.last=signature;
    if(this.selected&&!state.people.some(a=>a.key===this.selected)){this.selected="";this.changed()}
    this.dock.addClass("bbp-roster");this.dock.removeClass("is-rail-left","is-obstructed","bbp-rail-scroll");
    this.view??=this.cards.createDiv({cls:"bbp-people",attr:{role:"group","aria-label":tr(lang,"actor")}});
    this.view.setAttribute("aria-label",tr(lang,"actor"));
    this.fit();
  }
  handoffPort(id:string,left:boolean,host:DOMRect){
    const key=this.box?.routes[id],el=key&&this.entries.get(key);
    if(!el||!el.isConnected)return null;
    const r=el.getBoundingClientRect();
    return {x:(left?r.left:r.right)-host.left,y:r.top+r.height/2-host.top};
  }
  fit(){
    if(!this.view||!this.dock.isConnected)return;
    const area=this.host.getBoundingClientRect(),control=this.host.querySelector<HTMLElement>(".graph-controls");
    const bar=control?.getBoundingClientRect();
    const right=!!bar&&bar.right>area.right-56;
    const expanded=!!control&&!control.classList.contains("is-close");
    const box=plan<Fit>("trace-rail-fit",{width:area.width,height:area.height,full:this.full,
      people:this.state.people.map(({key,kind,state,ports})=>({key,kind,state,ports})),
      duty:this.duty.map(({key,state})=>({key,state})),handoffs:this.handoffs,
      bottom:bar?bar.bottom-area.top:0,controlRight:right,expanded,inset:bar?area.right-bar.left:0});
    this.dock.style.setProperty("--t1p-rail-top",box.top+"px");
    this.dock.style.setProperty("--bbp-rail-space",Math.max(38,area.height-box.top-6)+"px");
    this.dock.style.setProperty("--bbp-roster-right",box.left+"px");
    this.dock.style.setProperty("--bbp-list-height",box.height+"px");
    this.dock.style.setProperty("--bbp-list-width",box.width+"px");
    this.dock.style.setProperty("--bbp-rail-width",box.span+"px");
    this.view.style.height=(box.overflow?box.next+36:Math.max(0,box.next-10))+"px";
    this.box=box;this.paint();
  }
  private paintTraces(box:Fit,moved:boolean){
    const traces=this.links?box.traces:[];
    const key=JSON.stringify(traces);
    if(key===this.traceKey&&!moved)return;
    this.traceKey=key;
    if(!traces.length){this.circuit?.remove();this.circuit=undefined;return}
    const doc=this.dock.ownerDocument,ns="http://www.w3.org/2000/svg";
    const svg=this.circuit??=doc.createElementNS(ns,"svg");
    svg.setAttribute("class","bbp-rail-pcb");
    svg.setAttribute("aria-hidden","true");
    svg.replaceChildren();
    for(const points of traces){
      const line=doc.createElementNS(ns,"polyline");
      line.setAttribute("points",points.join(" "));
      svg.append(line);
      for(const offset of [0,10]){
        const pad=doc.createElementNS(ns,"circle");
        pad.setAttribute("cx",String(points[offset]));pad.setAttribute("cy",String(points[offset+1]));
        pad.setAttribute("r","1.8");svg.append(pad);
      }
    }
    if(!svg.parentElement)this.dock.prepend(svg);
    if(moved)svg.animate?.([{opacity:0,offset:0},{opacity:0,offset:.7},{opacity:1}],{duration:230});
  }
  private select(key:string){
    this.selected=this.selected===key?"":key;
    this.paint();this.changed();
  }
  private update(btn:HTMLElement,p:Participant,state:Work){
    btn.dataset.work=state;btn.dataset.kind=p.kind;
    btn.style.setProperty("--bbp-owner",p.mark*30+"deg");
    btn.setAttribute("aria-pressed",String(this.selected===p.key));
    btn.toggleClass("bbp-quiet",!!this.selected&&this.selected!==p.key);
    btn.title=p.title;btn.setAttribute("aria-label",p.title+" · "+tr(this.lang,state==="idle"?"inactive":state)+" · "+tr(this.lang,"isolateActor"));
  }
  private fill(el:HTMLElement,p:Participant){
    if(p.glyph){el.setText(p.glyph);return}
    const h=this.hosts.find(v=>v.id===p.host);
    if(p.kind==="channel")setIcon(el,p.channel==="mcp"?"cable":p.channel==="plugin"?"blocks":"bot");
    else if(h)this.renderIcon(el,h);else setIcon(el,"bot");
  }
  private bind(el:HTMLElement,p:Participant){
    const select=(e:Event)=>{e.preventDefault();e.stopPropagation();this.select(p.key)};
    el.addEventListener("click",select);
    el.addEventListener("keydown",e=>{if(!e.repeat&&(e.key==="Enter"||e.key===" "))select(e)});
    if(p.peer)el.addEventListener("contextmenu",e=>{e.preventDefault();e.stopPropagation();this.inspect(p.peer!)});
  }
  private paint(){
    const rail=this.view,box=this.box;if(!rail||!box)return;
    const people=this.state.people;
    const active=box.visible.map(row=>people[row.index]);
    const motion=!this.host.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let moved=false;
    for(const [key,el] of this.entries)if(!active.some(p=>p.key===key)){el.remove();this.entries.delete(key)}
    for(const [i,p]of active.entries()){
      let el=this.entries.get(p.key);
      if(!el){
        el=rail.createSpan({cls:"bbp-person",attr:{tabindex:"0",role:"button"}});
        el.createSpan({cls:"bbp-face t1p-host-avatar"});
        this.entries.set(p.key,el);this.bind(el,p);
        const show=()=>{
          if(this.pop||el!.hasClass("bbp-capsule"))return;
          this.hideHint();
          this.hint=this.dock.createSpan({cls:"bbp-person-hint",text:el!.title});
          this.hint.style.top=(el!.getBoundingClientRect().top-this.dock.getBoundingClientRect().top+3)+"px";
        };
        el.addEventListener("mouseenter",show);el.addEventListener("mouseleave",this.hideHint);
        el.addEventListener("focus",show);el.addEventListener("blur",this.hideHint);
      }
      if(rail.children[i]!==el)rail.insertBefore(el,rail.children[i]??null);
      const row=box.visible[i],old=Number.parseFloat(el.style.top);
      this.update(el,p,row.state);
      this.fill(el.firstElementChild as HTMLElement,p);
      el.toggleClass("bbp-pointed",this.hovered===p.key);
      el.toggleClass("bbp-capsule",row.wide);
      el.style.width=row.width+"px";el.style.height=row.size+"px";el.style.top=row.top+"px";
      if(row.wide){
        const copy=(el.children[1] as HTMLElement|undefined)??el.createSpan({cls:"bbp-caption"});
        if(!copy.childElementCount){copy.createSpan({cls:"bbp-name"});copy.createSpan({cls:"bbp-verb"})}
        copy.children[0].textContent=p.title;
        copy.children[1].textContent=tr(this.lang,row.state);
      }else el.children[1]?.remove();
      if(motion&&Number.isFinite(old)&&old!==row.top){
        moved=true;
        el.animate?.([{transform:"translateY("+(old-row.top)+"px)"},{transform:"none"}],
          {duration:190,easing:"cubic-bezier(.2,.8,.3,1)"});
      }
    }
    this.paintTraces(box,moved);
    if(box.overflow){
      if(!this.more){
        const more=this.more=rail.createSpan({cls:"bbp-more-people",attr:{role:"button",tabindex:"0"}});
        more.addEventListener("mouseenter",this.expand);
        more.addEventListener("focus",this.expand);
        more.addEventListener("keydown",e=>{if(e.key==="Escape")this.collapse()});
        this.dock.addEventListener("mouseleave",this.collapse);
        this.dock.addEventListener("focusout",this.focusOut);
      }
      this.more.style.top=box.next+"px";this.more.setText("+"+box.overflow);
      this.more.setAttribute("aria-label",tr(this.lang,"showAllActors")+" · "+people.length);
      if(this.pop)this.renderList();
    }else{this.collapse();this.more?.remove();this.more=undefined}
  }
  private hideHint=()=>{this.hint?.remove();this.hint=undefined};
  private focusOut=(e:FocusEvent)=>{if(!this.dock.contains(e.relatedTarget as Node|null))this.collapse()};
  private collapse=()=>{this.pop?.remove();this.pop=undefined;this.more?.setAttribute("aria-expanded","false")};
  private expand=()=>{
    if(this.pop)return;
    this.hideHint();
    this.pop=this.dock.createDiv({cls:"bbp-people-popover",attr:{role:"group","aria-label":tr(this.lang,"showAllActors")}});
    this.pop.addEventListener("wheel",e=>e.stopPropagation(),{passive:true});
    this.pop.addEventListener("keydown",e=>{if(e.key==="Escape"){e.stopPropagation();this.collapse()}});
    this.more?.setAttribute("aria-expanded","true");
    this.renderList();
  };
  private renderList(){
    const list=this.pop;if(!list)return;
    const top=list.scrollTop;list.empty();
    for(const {index,state} of this.box!.ranked){
      const p=this.state.people[index];
      const row=list.createDiv({cls:"bbp-person-row",attr:{role:"button",tabindex:"0"}});
      this.fill(row.createSpan({cls:"bbp-small-person"}),p);
      row.createSpan({text:p.title});this.update(row,p,state);this.bind(row,p);
    }
    list.scrollTop=top;
  }
  demo(paths:string[],modes:string[]){
    this.duty=plan<Assignment[]>("trace-demo-owners",{people:this.state.people,offset:this.turn,
      tasks:paths.map((path,i)=>({path,mode:modes[i]}))});
    this.turn+=this.duty.length;this.fit();
  }
  end(){
    this.duty=[];this.turn=0;this.selected="";this.pointAt();this.fit();
  }
  clear(){
    this.dock.removeEventListener("mouseleave",this.collapse);
    this.dock.removeEventListener("focusout",this.focusOut);
    this.collapse();this.hideHint();this.circuit?.remove();this.view?.remove();this.entries.clear();this.duty=[];
  }
}
