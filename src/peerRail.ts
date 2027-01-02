import type {Flow} from "./livingVessel";
import {setIcon} from "obsidian";
import type {Peer,PeerView} from "./brainPeers";
import {productName} from "./evidenceLedger";
import {tr} from "./operationI18n";
import {ink} from "./theme";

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
function icon(peer:Peer){
  if(peer.kind==="mcp")return "cable";
  if(peer.kind==="report")return "bot";
  if(peer.plugin==="similarity")return "binary";
  if(peer.plugin?.includes("copilot"))return "sparkles";
  if(peer.plugin?.includes("smart-connections"))return "network";
  return "blocks";
}
type Point={x:number;y:number};
export type PeerLine={id:string;path:string;from:Point;to:Point;write:boolean};
export class PeerRail{
  private holders=new Map<string,HTMLElement>();
  private children=new Map<string,HTMLElement>();
  private hub?:HTMLElement;
  private view?:PeerView;
  readonly lines:PeerLine[]=[];
  constructor(private host:HTMLElement,private open:(id:string)=>void){}
  sync(view:PeerView|undefined,lang:string,parents:Map<string,HTMLElement>,rail?:HTMLElement){
    this.view=view;
    const peers=view?.peers??[];
    const ids=new Set(peers.map(p=>p.id)),groups=new Set(peers.map(p=>p.parent));
    for(const [id,child]of this.children)if(!ids.has(id)){child.remove();this.children.delete(id)}
    for(const [id,holder]of this.holders)if(!groups.has(id)){holder.remove();this.holders.delete(id)}
    if(groups.has("obsidian")&&rail){
      if(!this.hub){
        this.hub=rail.createSpan({cls:"bbp-vault-hub",attr:{role:"group"}});
        setIcon(this.hub,"vault");
      }
      if(this.hub.parentElement!==rail)rail.appendChild(this.hub);
      this.hub.title="Obsidian · "+tr(lang,"vaultAI");
      this.hub.setAttribute("aria-label",this.hub.title);
    }else{this.hub?.remove();this.hub=undefined}
    for(const peer of peers){
      const anchor=peer.parent==="obsidian"?this.hub:parents.get(peer.parent);
      if(!anchor)continue;
      let holder=this.holders.get(peer.parent);
      if(!holder){
        holder=anchor.createSpan({cls:"bbp-child-strip",attr:{"data-brain":peer.parent}});
        holder.addEventListener("pointerdown",e=>e.stopPropagation());
        holder.addEventListener("dblclick",e=>e.stopPropagation());
        holder.addEventListener("wheel",e=>{
          if(holder!.scrollWidth<=holder!.clientWidth)return;
          holder!.scrollLeft+=e.deltaX||e.deltaY;e.preventDefault();e.stopPropagation();
        },{passive:false});
        this.holders.set(peer.parent,holder);
      }else if(holder.parentElement!==anchor)anchor.appendChild(holder);
      let chip=this.children.get(peer.id);
      if(!chip){
        chip=holder.createSpan({cls:"bbp-child-avatar",attr:{role:"button",tabindex:"0","data-peer-id":peer.id,"data-peer-kind":peer.kind}});
        setIcon(chip,icon(peer));
        const open=(e:Event)=>{e.preventDefault();e.stopPropagation();this.open(peer.id)};
        chip.addEventListener("click",open);
        chip.addEventListener("keydown",e=>{if(!e.repeat&&(e.key==="Enter"||e.key===" "))open(e)});
        this.children.set(peer.id,chip);
      }else if(chip.parentElement!==holder)holder.appendChild(chip);
      chip.dataset.peerState=peer.state;
      chip.classList.toggle("is-recent",!!peer.recent);
      if(peer.enabled!==undefined)chip.dataset.enabled=String(peer.enabled);else delete chip.dataset.enabled;
      const title=describePeer(peer,lang);
      if(chip.title!==title){chip.title=title;chip.setAttribute("aria-label",title)}
    }
    if(!view?.rays.length)this.lines.length=0;
  }
  // Keep endpoints in the same coordinate space as the live native graph.
  // The connection has no node of its own and cannot claim an ambiguous name.
  draw(ctx:CanvasRenderingContext2D,coords:Map<string,Point>,now:number,reduce:boolean,flow?:Flow):boolean{
    this.lines.length=0;
    const rays=this.view?.rays;
    if(!rays?.length||!coords.size)return false;
    const host=this.host.getBoundingClientRect();
    for(const ray of rays){
      if(ray.until<=now)continue;
      const el=this.children.get(ray.id),end=coords.get(ray.path);
      if(!end||!el?.isConnected||!el.parentElement||!Number.isFinite(end.x+end.y))continue;
      if(end.x<0||end.x>host.width||end.y<0||end.y>host.height)continue;
      if(el.closest(".is-obstructed,.t1p-zen-mode"))continue;
      const box=el.getBoundingClientRect(),visible=el.parentElement.getBoundingClientRect();
      const cx=box.left+box.width/2,cy=box.top+box.height/2;
      if(!box.width||!box.height||cx<visible.left||cx>visible.right||cy<visible.top||cy>visible.bottom)continue;
      const from={x:cx-host.left,y:cy-host.top};
      const dx=end.x-from.x,dy=end.y-from.y,d=Math.hypot(dx,dy)||1;
      const hue=ink(ray.write?"artery":"vein");
      const bend=Math.min(70,d*.14)*(ray.write?1:-1);
      const mid={x:(from.x+end.x)/2-dy/d*bend,y:(from.y+end.y)/2+dx/d*bend};
      this.lines.push({id:ray.id,path:ray.path,from,to:{...end},write:ray.write});
      ctx.save();
      const fade=Math.min(1,(ray.until-now)/650);
      ctx.strokeStyle=hue;ctx.lineCap="round";
      ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.quadraticCurveTo(mid.x,mid.y,end.x,end.y);
      ctx.globalAlpha=.16*fade;ctx.lineWidth=6;ctx.stroke();
      if(ray.pending)ctx.setLineDash([4,5]);
      ctx.globalAlpha=.9*fade;ctx.lineWidth=1.7;ctx.stroke();
      ctx.setLineDash([]);ctx.fillStyle=hue;
      if(!reduce){
        const step=flow?.phase??Math.max(0,now-ray.at)%1650/1650;
        const v=ray.write?step:1-step,u=1-v;
        const qx=u*u*from.x+2*u*v*mid.x+v*v*end.x,qy=u*u*from.y+2*u*v*mid.y+v*v*end.y;
        ctx.globalAlpha=(.12+.15*(flow?.power??.4))*fade;ctx.beginPath();ctx.arc(qx,qy,6,0,Math.PI*2);ctx.fill();
        ctx.globalAlpha=fade;ctx.beginPath();ctx.arc(qx,qy,2.8,0,Math.PI*2);ctx.fill();
      }
      ctx.beginPath();ctx.arc(end.x,end.y,9,0,Math.PI*2);ctx.stroke();ctx.restore();
    }
    return this.lines.length>0;
  }
  clear(){this.hub?.remove();this.holders.forEach(e=>e.remove());this.children.clear();this.holders.clear();this.lines.length=0;this.view=undefined}
}
