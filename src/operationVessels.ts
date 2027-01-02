import { floats, kernel } from "./pulseKernel";
import { ink } from "./theme";
import { drawVessel, vesselCurve, vesselWidth, type Flow } from "./livingVessel";
import { isWrite, productName, type Operation } from "./evidenceLedger";
import { tr } from "./operationI18n";

interface Point {x:number;y:number}
export interface ArmFrame {id:string;actor:string;path:string;tip:Point;reach:number;label:string;op:string;curve:Point[]}
export interface ArmInput {jobs:readonly Operation[]; recent?:Operation; coords:Map<string,Point>;width:number;height:number;reduced:boolean;language:string;flow?:Flow}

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
      const style=wait?"capillary":write?"write":j.op==="search"?"search":"read";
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
      const tint=ink("orange");
      drawVessel(ctx,{pts,style,dark,alpha,width:vesselWidth(radius)*(n>6 ? .78 : 1),now:reduced?0:now,flow:input.flow,seed,reach:1,concurrent:n,forks:0,
        ...(wait?{palette:{wall:tint,glow:tint,core:ink("normal")}}:{})});
      const label=productName(j.actor)+" · "+tr(language,j.op)+(done?" ✓":wait?" · "+tr(language,"waiting"):"");
      this.rendered.push({id:j.id,actor:j.actor,path,tip:{...tip},reach:1,label,op:j.op,curve:pts});
      if(done){
        ctx.beginPath();ctx.strokeStyle=ink("green");ctx.lineWidth=1.5;
        ctx.arc(tip.x,tip.y,body+5,0,Math.PI*2);ctx.stroke();
      }
    }
    ctx.restore();
  }
}
