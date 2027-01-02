import { floats, kernel } from "./pulseKernel";
import { ink } from "./theme";
import { drawVessel, vesselCurve, vesselWidth } from "./livingVessel";
import { isWrite, productName, type Operation } from "./evidenceLedger";
import { tr } from "./operationI18n";

interface Point {x:number;y:number}
interface Bounds {center:Point;radius:number;tip:Point;body:number;width:number;height:number;prior?:number[]}
export interface ArmFrame {id:string;actor:string;path:string;tip:Point;reach:number;label:string;op:string;curve:Point[]}
export interface ArmInput {jobs:readonly Operation[]; recent?:Operation; coords:Map<string,Point>;width:number;height:number;reduced:boolean;language:string}

// No callout box or leader: the text belongs to the same path as the activity.
export function lineCaption(ctx:CanvasRenderingContext2D,at:Point,text:string,tint:string,alpha:number,b:Bounds){
  ctx.save();
  ctx.globalAlpha=alpha;
  ctx.font="600 11px system-ui";ctx.textAlign="center";ctx.textBaseline="middle";
  const maxWidth=Math.min(210,b.width*.58);
  const half=Math.min(maxWidth,ctx.measureText?.(text)?.width??maxWidth)*.5;
  const occupied=b.prior??[];
  const point=floats(Math.max(2,occupied.length));
  point.set(occupied);
  kernel().note_caption(b.center.x,b.center.y,b.radius,b.tip.x,b.tip.y,b.body,
    at.x,at.y,half,b.width,b.height,occupied.length/3);
  const [x,y]=point;
  b.prior?.push(x,y,half);
  ctx.lineJoin="round";ctx.lineWidth=3.5;ctx.strokeStyle=ink("background");
  ctx.strokeText?.(text,x,y,maxWidth);
  ctx.fillStyle=tint;ctx.fillText(text,x,y,maxWidth);
  ctx.restore();
}

/** Receives only exact live vault paths. Every displayed curve touches its note
 * from the first frame. Light travels along that fixed connection. */
export class OperationVessels {
  readonly rendered:ArmFrame[]=[];
  reset(){this.rendered.length=0}
  draw(ctx:CanvasRenderingContext2D,input:ArmInput,center:Point,radius:number,alpha:number,now:number,
    dark:boolean,radii:ReadonlyMap<string,number>|undefined,curves:Map<string,Point[]>){
    const {coords,reduced,language,width,height}=input;
    this.reset();
    if(!kernel().graph_visible(center.x,center.y,width,height))return;
    const jobs=input.recent&&!input.jobs.some(j=>j.id===input.recent?.id)?[...input.jobs,input.recent]:input.jobs;
    const n=jobs.length;
    const seen=new Set<string>();
    const lanes=new Map<string,number>();
    const labels:{at:Point;label:string;tint:string;tip:Point;body:number}[]=[];
    const prior:number[]=[];
    ctx.save();
    for(const j of jobs){
      const path=j.path;
      if(!path)continue;
      const tip=coords.get(path);
      if(!tip||!kernel().graph_visible(tip.x,tip.y,width,height))continue;
      const key=[path,j.actor,j.op,j.state].join("\0");
      if(seen.has(key))continue;
      seen.add(key);
      const write=isWrite(j.op),wait=j.state==="waiting",done=j===input.recent;
      const style=wait?"capillary":write?"write":"read";
      const lane=lanes.get(path)??0;
      lanes.set(path,lane+1);
      const route=kernel();
      const body=radii?.get(path)??6;
      const span=floats(7);
      if(!route.note_route(center.x,center.y,tip.x,tip.y,radius,body,lane))continue;
      const [x,y,ex,ey,ox,oy,seed]=span;
      const pts=vesselCurve({x,y},{x:ex,y:ey},style,0,seed,1,24);
      if(lane)for(let k=1;k<pts.length-1;k++){
        const a=Math.sin(k/(pts.length-1)*Math.PI);
        pts[k].x+=ox*a;pts[k].y+=oy*a;
      }
      curves.set(path,pts);
      const tint=ink(wait?"orange":write?"blue":"cyan");
      drawVessel(ctx,{pts,style,dark,alpha,width:vesselWidth(radius)*(n>6 ? .78 : 1),now:reduced?0:now,seed,reach:1,concurrent:n,forks:0,
        ...(wait?{palette:{wall:tint,glow:tint,core:ink("normal")}}:{})});
      const label=productName(j.actor)+" · "+tr(language,j.op)+(done?" ✓":wait?" · "+tr(language,"waiting"):"");
      this.rendered.push({id:j.id,actor:j.actor,path,tip:{...tip},reach:1,label,op:j.op,curve:pts});
      const at=pts[lane%2?16:12];
      labels.push({at,label,tint,tip,body});
      if(done){
        ctx.beginPath();ctx.strokeStyle=ink("green");ctx.lineWidth=1.5;
        ctx.arc(tip.x,tip.y,body+5,0,Math.PI*2);ctx.stroke();
      }
    }
    for(const {at,label,tint,tip,body} of labels)lineCaption(ctx,at,label,tint,alpha,{center,radius,tip,body,width,height,prior});
    ctx.restore();
  }
}
