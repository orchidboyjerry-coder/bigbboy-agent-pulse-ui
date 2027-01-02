import { floats,kernel } from "./pulseKernel";
import { vesselCurve,vesselPalette,type Flow } from "./livingVessel";

type Pt={x:number;y:number};
export type DemoActor={anchor:HTMLElement;glyph:string;name:string};
type Rider=DemoActor&{kind:"write"|"read";el:HTMLElement;path:string;since?:number;progress?:number};

/** A visual copy travels on a real, projected path. The rail keeps its
 * native hit target. No task, session, activity counter or file is created. */
export class DemoActors {
  readonly rendered:Rider[]=[];
  private cast:Rider[]=[];
  private turn=0;
  constructor(private host:HTMLElement) {}
  start(available:DemoActor[],paths:string[],modes:("write"|"read")[]){
    this.clear(false);
    if(!available.length)return;
    for(let i=0;i<Math.min(paths.length,available.length);i++){
      const role=available[this.turn%available.length];
      this.turn++;
      const el=this.host.createSpan({cls:"bbp-demo-rider",attr:{"aria-hidden":"true"}});
      el.hidden=true;
      if(role.glyph)el.setText(role.glyph);
      else if(role.anchor.firstElementChild)el.appendChild(role.anchor.firstElementChild.cloneNode(true));
      role.anchor.addClass("bbp-demo-busy");
      this.cast.push({...role,path:paths[i],el,kind:modes[i]});
    }
  }
  draw(ctx:CanvasRenderingContext2D,coords:ReadonlyMap<string,Pt>,radii:ReadonlyMap<string,number>,
    now:number,dark:boolean,reduced:boolean,flow:Flow,canShow:(id:string,pt:Pt)=>boolean){
    this.rendered.length=0;
    if(!this.cast.length)return;
    const host=this.host.getBoundingClientRect();
    const anchors=new Map<HTMLElement,DOMRect>();
    for(const {anchor} of this.cast)if(!anchors.has(anchor))anchors.set(anchor,anchor.getBoundingClientRect());
    for(const [i,actor] of this.cast.entries()){
      const point=coords.get(actor.path),box=anchors.get(actor.anchor)!;
      if(!point||!box.width||!box.height||!actor.anchor.isConnected||!canShow(actor.path,point)){
        actor.el.hidden=true;continue;
      }
      const x=box.left+box.width/2-host.left,y=box.top+box.height/2-host.top;
      const v=floats(7);
      if(!kernel().note_route(x,y,point.x,point.y,box.width*.5,radii.get(actor.path)??5,0)){
        actor.el.hidden=true;continue;
      }
      const kind=actor.kind;
      const curve=vesselCurve({x:v[0],y:v[1]},{x:v[2],y:v[3]},kind,0,i,1,16);
      const palette=vesselPalette(kind,dark);
      // A pair of strokes for the whole trail keeps avatar work bounded,
      // even when five avatars and five eye connections share a frame.
      ctx.save();ctx.setLineDash([]);ctx.lineCap="round";
      ctx.beginPath();ctx.moveTo(curve[0].x,curve[0].y);
      for(let k=1;k<curve.length;k++)ctx.lineTo(curve[k].x,curve[k].y);
      ctx.strokeStyle=palette.glow;ctx.globalAlpha=.12;ctx.lineWidth=4;ctx.stroke();
      ctx.strokeStyle=palette.wall;ctx.globalAlpha=.72;ctx.lineWidth=kind==="write"?1.65:1.25;ctx.stroke();
      actor.since??=now;
      const data=floats(curve.length*2);
      for(let k=0;k<curve.length;k++){data[2*k]=curve[k].x;data[2*k+1]=curve[k].y}
      kernel().actor_position(curve.length,now-actor.since,i,+reduced,flow.phase,+(kind==="read"));
      if(!reduced){
        const k=data[3],a=curve[k],b=curve[k+1];
        ctx.strokeStyle=palette.core;ctx.globalAlpha=data[4]*flow.power;ctx.lineWidth=2.5;
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
      }
      ctx.restore();
      actor.progress=data[2];
      actor.el.hidden=false;
      actor.el.style.transform="translate3d("+data[0]+"px,"+data[1]+"px,0) translate(-50%,-50%)";
      this.rendered.push(actor);
    }
  }
  clear(reset=true){
    for(const r of this.cast){r.anchor.removeClass("bbp-demo-busy");r.el.remove()}
    this.cast.length=this.rendered.length=0;
    if(reset)this.turn=0;
  }
}
