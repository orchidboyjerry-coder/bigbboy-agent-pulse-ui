import { kernel, floats } from "./pulseKernel";
import type { App, TFile } from "obsidian";
import type { ScreenPoint } from "./graphLayout";
import { boxHits } from "./localNotes";

type Points = ReadonlyMap<string, ScreenPoint>;
type Box = {
  pointer: number; a: ScreenPoint; b: ScreenPoint; append: boolean;
  hit: TFile | null; seen: Map<string,TFile>; pending: Set<TFile>;
};
type Birth = { file: TFile; sources: TFile[]; expires: number; start?: number; outside: () => void };

// Ephemeral screen-space accents. No new graph nodes, camera updates, model
// activity, independent animation loop or listeners.
export class NoteGraph {
  selected = new Set<TFile>();
  box?: Box;
  focus: string[] = [];
  until = 0;
  births: Birth[] = [];

  get active() { return !!(this.box || this.selected.size || this.focus.length || this.births.length); }

  begin(pointer: number, a: ScreenPoint, append: boolean, hit: TFile | null) {
    this.box={pointer,a,b:a,append,hit,seen:new Map(),pending:new Set(this.selected)};
  }
  hits(points: Points, width: number, height: number, resolve: (p:string)=>TFile|null) {
    const box=this.box;
    if (!box) return;
    const {a,b,hit}=box;
    if (Math.hypot(a.x-b.x,a.y-b.y)<4) {
      box.pending=new Set(this.selected);
      if (hit) {
        if(box.pending.has(hit))box.pending.delete(hit);
        else box.pending.add(hit);
      } else if(!box.append)box.pending.clear();
      return;
    }
    const pending=new Set(box.append?this.selected:[]);
    for(const id of boxHits(points,a,b,width,height)){
      if(!/\.md$/i.test(id))continue;
      const f=box.seen.get(id)||resolve(id);
      if(f && f.path===id){
        box.seen.set(id,f);
        pending.add(f);
      }
    }
    box.pending=pending;
  }
  finish() {
    if(this.box)this.selected=this.box.pending;
    this.box=undefined;
  }

  accent(paths:string[],persist=false) {
    this.focus=paths;
    this.until=persist?Infinity:Date.now()+3200;
  }
  created(file:TFile,sources:TFile[],outside:()=>void){
    if(!this.births.some(b=>b.file===file))this.births.push({file,sources,expires:Date.now()+10000,outside});
  }

  draw(ctx:CanvasRenderingContext2D,app:App,points:Points,now:number,dark:boolean,
      radius:(id:string)=>number,width:number,height:number) {
    if(!this.active)return;
    const cyan=dark?"65,219,239":"2,121,149",mint=dark?"78,245,180":"0,125,95";
    const gold=dark?"255,204,121":"193,106,17";
    ctx.save();
    const alpha=(rgb:string,k:number)=>"rgba("+rgb+","+k+")";
    const ring=(id:string,rgb:string,k:number,extra=0)=>{
      const p=points.get(id);
      if(!p)return;
      const r=radius(id)+6+extra;
      ctx.lineWidth=5;ctx.strokeStyle=alpha(rgb,k*.17);
      ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI);ctx.stroke();
      ctx.lineWidth=1.65;
      ctx.strokeStyle=alpha(rgb,k);ctx.beginPath();ctx.arc(p.x,p.y,r,0,2*Math.PI);ctx.stroke();
    };
    const beam=(a:ScreenPoint,b:ScreenPoint,rgb:string,t:number,k:number)=>{
      const pos = floats(2);
      if (!kernel().path_light(a.x, a.y, b.x, b.y, t)) return;
      const x = pos[0], y = pos[1];
      ctx.lineWidth=1.7;ctx.strokeStyle=alpha(rgb,k*.6);
      ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
      const halo=ctx.createRadialGradient(x,y,0,x,y,11);
      halo.addColorStop(0,alpha(rgb,k));halo.addColorStop(1,alpha(rgb,0));
      ctx.fillStyle=halo;ctx.fillRect(x-11,y-11,22,22);
      ctx.fillStyle=alpha(dark?"230,255,250":rgb,k);ctx.beginPath();ctx.arc(x,y,2.6,0,2*Math.PI);ctx.fill();
    };
    if(this.box){
      const {a,b}=this.box;
      ctx.fillStyle=alpha(cyan,.1);ctx.strokeStyle=alpha(cyan,.95);ctx.lineWidth=1.2;
      ctx.fillRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);
    }
    for(const f of this.box?.pending||this.selected)ring(f.path,cyan,.9);
    if(now>=this.until && this.focus.length)this.focus=[];
    const links=app.metadataCache?.resolvedLinks;
    if (this.focus.length) {
      const frame = floats(3);
      kernel().focus_frame(now, this.until);
      const fade = frame[0], extra = frame[1], t = frame[2];
    for(const [i,id] of this.focus.entries()){
        ring(id, mint, fade, extra);
      if(!i)continue;
      const prev=this.focus[i-1],a=points.get(prev),b=points.get(id);
      if(!a||!b)continue;
      if(links?.[prev]?.[id]>0)beam(a,b,mint,t,.92);
      if(links?.[id]?.[prev]>0)beam(b,a,cyan,t,.92);
    }
    }
    for(let i=this.births.length-1;i>=0;--i){
      const birth=this.births[i],id=birth.file.path,p=points.get(id);
      if(app.vault.getAbstractFileByPath(id)!==birth.file){this.births.splice(i,1);continue;}
      const visible = !!p && p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height;
      const frame = floats(7);
      const action = kernel().birth_frame(now, birth.start ?? 0, birth.expires, +visible, +!!p);
      if (action < 0) { this.births.splice(i, 1); if (action === -2) birth.outside(); continue; }
      if (!action || !p) continue;
      birth.start ??= now;
      const [k, r, goldWidth, fade, spread, flow, lightK] = frame;
      const light=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,r);
      light.addColorStop(0,alpha(gold,.68*k));light.addColorStop(.37,alpha(mint,.34*k));
      light.addColorStop(1,alpha(cyan,0));ctx.fillStyle=light;ctx.fillRect(p.x-r,p.y-r,r*2,r*2);
      ring(id, gold, k, goldWidth);
      ring(id, mint, fade, spread);
      for(const src of birth.sources){
        const a=points.get(src.path);
        if(!a||!(links?.[id]?.[src.path]>0)||app.vault.getAbstractFileByPath(src.path)!==src)continue;
        beam(p,a,mint,flow,k);
        ring(src.path, mint, lightK);
      }
    }
    ctx.restore();
  }
}
