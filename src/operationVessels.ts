import {floats,kernel} from "./pulseKernel";
import { ink } from "./theme";
import { drawVessel, vesselCurve, vesselWidth, type VesselStyle } from "./livingVessel";
import { productName,type Operation } from "./evidenceLedger";
import { isWrite } from "./evidenceLedger";

interface Point {x:number;y:number}
export interface ArmFrame {id:string;actor:string;path?:string;tip:Point;reach:number;label:string}
export interface ArmInput {jobs:readonly Operation[]; recent?:Operation; coords:Map<string,Point>;width:number;height:number;reduced:boolean}
type Box={x:number;y:number;w:number;h:number};
function tag(ctx:CanvasRenderingContext2D,anchor:Point,label:string,tint:string,boxes:Box[],w:number,h:number){
  ctx.font="500 11px system-ui";
  const width=ctx.measureText(label).width+16,height=18;
  const x=Math.min(Math.max(5,anchor.x-width*.5),Math.max(5,w-width-5));
  let y=0;
  for(let i=0;i<48;i++){
    y=Math.max(6,Math.min(h-height-6,anchor.y-9+(i%2?1:-1)*Math.ceil(i/2)*20));
    if(!boxes.some(b=>x<b.x+b.w+2&&x+width+2>b.x&&y<b.y+b.h+2&&y+height+2>b.y))break;
  }
  if(Math.abs(y+9-anchor.y)>12 || anchor.x<x || anchor.x>x+width){
    ctx.save();ctx.lineWidth=1;ctx.strokeStyle=tint;
    ctx.beginPath();ctx.moveTo(anchor.x,anchor.y);
    ctx.lineTo(Math.max(x+4,Math.min(x+width-4,anchor.x)),y+(anchor.y>y+9?height:0));
    ctx.stroke();ctx.restore();
  }
  boxes.push({x,y,w:width,h:height});
  ctx.fillStyle=ink("secondary");ctx.strokeStyle=ink("border");ctx.lineWidth=1;
  ctx.beginPath();
  if(typeof ctx.roundRect==="function")ctx.roundRect(x,y,width,height,6);
  else ctx.rect(x,y,width,height);
  ctx.fill();ctx.stroke();
  ctx.fillStyle=tint;ctx.beginPath();ctx.arc(x+6,y+9,2.4,0,2*Math.PI);ctx.fill();
  ctx.fillStyle=ink("normal");ctx.textBaseline="middle";ctx.textAlign="left";ctx.fillText(label,x+11,y+9);
}

/** Project one branch for each ongoing operation. No fixed host slots.
 * Only an exact graph id can terminate on a note. Other jobs stop at
 * labelled, free-ended capillaries around the eye. */
export class OperationVessels {
  readonly rendered:ArmFrame[]=[];
  private births=new Map<string,number>();
  private routes=new Map<string,{at:number;x:number;y:number;angle:number}>();
  reset(){this.routes.clear();this.births.clear();this.rendered.length=0}
  draw(ctx:CanvasRenderingContext2D,input:ArmInput,center:Point,radius:number,alpha:number,now:number,
    dark:boolean,radii:ReadonlyMap<string,number>|undefined,curves:Map<string,Point[]>){
    const {jobs,coords,width,height,reduced}=input;
    this.rendered.length=0;
    const n=jobs.length,boxes:Box[]=[{x:center.x-radius,y:center.y-radius,w:radius*2,h:radius*2}];
    const keys=new Set(jobs.map(j=>j.id));
    for(const id of this.births.keys())if(!keys.has(id)){this.births.delete(id);this.routes.delete(id)}
    const same=new Map<string,number>(),count=new Map<string,number>(),ordinals=new Map<string,number>();
    for(const j of jobs)count.set(j.actor,(count.get(j.actor)??0)+1);
    ctx.save();
    const labels:{point:Point;label:string;tint:string}[]=[];
    if(input.recent?.path&&coords.has(input.recent.path)){
      const r=input.recent,loc=coords.get(input.recent.path)!;
      const label=productName(r.actor)+" ✓";
      const gap=(radii?.get(input.recent.path)??8)+24;
      labels.push({point:{x:loc.x,y:loc.y>gap+20?loc.y-gap:loc.y+gap},label,tint:ink("green")});
      ctx.beginPath();ctx.strokeStyle=ink("green");ctx.lineWidth=1.5;
      ctx.arc(loc.x,loc.y,(radii?.get(input.recent.path)??7)+6,0,Math.PI*2);ctx.stroke();
    }
    for(let i=0;i<n;i++){
      const j=jobs[i],index=(ordinals.get(j.actor)??0)+1;
      ordinals.set(j.actor,index);
      const p=j.path&&coords.get(j.path);
      const target=p&&Number.isFinite(p.x+p.y)?p:null;
      const seed=parseInt(j.id.slice(-6),16)%512;
      let angle=i*2*Math.PI/n-Math.PI*.55;
      const len=radius+Math.max(40,Math.min(124,Math.min(width,height)*.2));
      if(!target){
        const last=this.routes.get(j.id);
        if(!last||now-last.at>1100||Math.hypot(center.x-last.x,center.y-last.y)>65){
          const cap=Math.min(5000,coords.size),buffer=floats(7+cap*3);
          buffer.set([center.x,center.y,radius,len,width,height,angle]);
          let count=0;
          for(const [id,pt] of coords){if(count>=cap)break;
            const k=7+count*3;buffer[k]=pt.x;buffer[k+1]=pt.y;buffer[k+2]=radii?.get(id)??6;count++;
          }
          angle=kernel().free_vessel(count);
          this.routes.set(j.id,{at:now,x:center.x,y:center.y,angle});
        }else angle=last.angle;
      }
      const tip=target??{x:center.x+Math.cos(angle)*len,y:center.y+Math.sin(angle)*len};
      const dx=tip.x-center.x,dy=tip.y-center.y;
      const dist=Math.hypot(dx,dy)||1;
      const overlap=target?same.get(j.path!)??0:0;
      if(target)same.set(j.path!,overlap+1);
      const offset=((overlap%2)*2-1)*Math.ceil(overlap/2);
      const a=Math.atan2(dy,dx)+offset*.22;
      const from={x:center.x+Math.cos(a)*radius*.78,y:center.y+Math.sin(a)*radius*.78};
      const trim=target?Math.min((radii?.get(j.path!)??6)+1,dist*.2):0;
      const end={x:tip.x-dx/dist*trim,y:tip.y-dy/dist*trim};
      const born=this.births.get(j.id)??now;this.births.set(j.id,born);
      const reach=reduced?1:Math.min(1,.04+(now-born)/290);
      const style:VesselStyle=j.state==="waiting"?"capillary":isWrite(j.op)?"write":target?"read":"patrol";
      const pts=vesselCurve(from,end,style,reduced?0:now,seed,reach,24);
      if(offset)for(let k=0;k<pts.length;k++){
        const arc=Math.sin(k/(pts.length-1)*Math.PI)*offset*16;
        pts[k].x-=dy/dist*arc;pts[k].y+=dx/dist*arc;
      }
      if(target&&reach>=.8)curves.set(j.path!,pts);
      const tint=ink(j.state==="waiting"?"orange":style==="write"?"blue":"cyan");
      drawVessel(ctx,{pts,style,dark,alpha,width:vesselWidth(radius)*(n>6 ? .78 : 1),now:reduced?0:now,seed,reach,concurrent:n,
        ...(j.state==="waiting"?{palette:{wall:tint,glow:tint,core:ink("normal")}}:{})});
      const label=productName(j.actor)+((count.get(j.actor)??0)>1?" "+index:"");
      this.rendered.push({id:j.id,actor:j.actor,...(target?{path:j.path}:{}),tip:{x:tip.x,y:tip.y},reach,label});
      const point=pts[Math.floor((pts.length-1)*(target ? .57 : .96))]??end;
      labels.push({point,label,tint});
    }
    // Paint labels after all strokes so crossing branches cannot obscure the host.
    for(const item of labels)tag(ctx,item.point,item.label,item.tint,boxes,width,height);
    ctx.restore();
  }
}
