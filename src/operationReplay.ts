import {ButtonComponent} from "obsidian";
import {type Operation} from "./evidenceLedger";
import {type OperationMonitor} from "./operationMonitor";
import {floats,plan} from "./pulseKernel";
import {actorLabel,dayTime,operationLabel} from "./operationReport";
import {ink} from "./theme";

export class OperationReplay {
  private canvas:HTMLCanvasElement;
  private play:HTMLButtonElement;
  private record:HTMLButtonElement;
  private position:HTMLInputElement;
  private story:{points:number[];xs:number[];ys:number[];zero:number;steps:number[]};
  private interval:HTMLElement;
  private resize:ResizeObserver;
  private frame=0;
  private times?:Float64Array;
  private speed=1;
  private cursor=0;
  private anchor=0;
  private coverage:HTMLElement;
  private tick?:number;
  private recording?:MediaRecorder;
  private stream?:MediaStream;
  private win:Window;
  private closed=false;
  private status:HTMLElement;
  constructor(private m:OperationMonitor,private rows:Operation[],private root:HTMLElement){
    const t=(k:string)=>m.label(k);
    this.win=root.ownerDocument.defaultView??window;
    this.story=plan("trace-growth",rows);
    const area=root.createDiv({cls:"bbp-movie"});
    this.cursor=rows[0].at;
    this.interval=area.createDiv({cls:"bbp-hint bbp-coverage"});
    this.describeRange();
    this.coverage=area.createDiv({cls:"bbp-time"});
    this.canvas=area.createEl("canvas",{attr:{"aria-label":t("growth"),role:"img"}});
    this.position=area.createEl("input",{attr:{type:"range",min:"0",max:String(rows.length-1),value:"0","aria-label":t("timeline")}});
    this.position.addEventListener("input",()=>{this.frame=Number(this.position.value);this.cursor=this.rows[this.frame].at;this.anchor=this.now();this.draw()});
    const ctl=area.createDiv({cls:"bbp-tools bbp-player"});
    this.play=new ButtonComponent(ctl).setButtonText(t("play")).buttonEl;
    this.play.addEventListener("click",()=>this.tick===undefined?this.start():this.pause());
    const speeds=ctl.createDiv({cls:"bbp-speed-pills",attr:{role:"group","aria-label":t("speed")}});
    for(const speed of [.5,1,2]){
      const choice=new ButtonComponent(speeds).setButtonText(speed+"×").buttonEl;
      choice.setAttribute("aria-pressed",String(speed===1));
      choice.addEventListener("click",()=>{
        if(this.tick!==undefined)this.advanceClock();
        this.speed=plan<number>("trace-clock",{speed});
        for(const el of Array.from(speeds.children))el.setAttribute("aria-pressed",String(el===choice));
      });
    }
    this.record=new ButtonComponent(ctl).setButtonText(t("record")).buttonEl;
    this.record.disabled=typeof MediaRecorder==="undefined"||!this.canvas.captureStream;
    this.record.addEventListener("click",()=>this.recording?this.stopRecording():this.save());
    this.status=area.createDiv({cls:"bbp-hint",attr:{role:"status"}});
    this.resize=new ResizeObserver(()=>this.draw());
    this.resize.observe(this.canvas);
    this.draw();
  }
  private describeRange(){
    const rows=this.rows;
    this.interval.setText(this.m.label("coverage")+" · "+dayTime(rows[0].at)+" → "+dayTime(rows[rows.length-1].at));
  }
  update(rows:Operation[]){
    // Keep the clock on its original timestamp when new rows arrive or the oldest row expires.
    const playing=this.tick!==undefined;
    if(playing)this.advanceClock();
    const selected=this.rows[this.frame]?.id;
    this.rows=rows;this.times=undefined;
    this.story=plan("trace-growth",rows);
    this.position.max=String(rows.length-1);this.describeRange();
    this.anchor=this.now();
    const active=playing?-1:rows.findIndex(r=>r.id===selected);
    if(active<0)this.advanceClock();
    else{this.frame=active;this.cursor=rows[active].at}
    this.draw();
  }
  private draw(){
    const r=this.rows[this.frame];
    if(!r||this.closed)return;
    const ctx=this.canvas.getContext("2d");if(!ctx)return;
    const {points,xs,ys,zero,steps}=this.story,w=this.canvas.clientWidth,h=this.canvas.clientHeight;
    if(!w||!h)return;
    const scale=this.win.devicePixelRatio||1;
    if(this.canvas.width!==Math.round(w*scale))this.canvas.width=Math.round(w*scale);
    if(this.canvas.height!==Math.round(h*scale))this.canvas.height=Math.round(h*scale);
    ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,w,h);
    const x=(idx:number)=>8+(w-16)*xs[idx],y=(n:number)=>49+(h-134)*n;
    const n=points[this.frame],value=(n>0?"+":"")+n;
    const title=this.m.label("growth"),action=actorLabel(this.m,r.actor)+" · "+operationLabel(this.m,r);
    ctx.fillStyle=ink("normal");ctx.font="700 15px system-ui";ctx.textAlign="left";
    const titleWidth=Math.min(ctx.measureText(title).width,w-76);
    ctx.fillText(title,4,22,titleWidth);
    ctx.fillStyle=ink("cyan");ctx.font="600 13px system-ui";ctx.fillText(value,titleWidth+14,22);
    ctx.strokeStyle=ink("border");ctx.lineWidth=1;
    // Single baseline. The range input provides the interactive time cursor.
    ctx.beginPath();ctx.moveTo(6,y(zero));ctx.lineTo(w-6,y(zero));ctx.stroke();
    ctx.strokeStyle=ink("cyan");ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x(0),y(zero));
    for(const i of steps){
      if(i>this.frame)break;
      ctx.lineTo(x(i),y(i?ys[i-1]:zero));ctx.lineTo(x(i),y(ys[i]));
    }
    ctx.lineTo(x(this.frame),y(ys[this.frame]));ctx.stroke();
    ctx.beginPath();ctx.arc(x(this.frame),y(ys[this.frame]),4,0,Math.PI*2);ctx.fillStyle=ink("cyan");ctx.fill();
    ctx.fillStyle=ink("normal");ctx.fillText(action,4,h-49,w-8);
    ctx.font="13px system-ui";ctx.fillStyle=ink("muted");
    const path=r.path&&!this.m.protected(r.path)?r.path:this.m.label("noTarget");
    ctx.fillText(path,4,h-28,w-8);
    ctx.fillText(this.m.label(r.evidence),4,h-7,w*.48);
    ctx.textAlign="right";ctx.fillText(dayTime(r.at),w-4,h-7,w*.48);
    this.coverage.setText(dayTime(Math.round(this.cursor))+" · "+(this.frame+1)+" / "+this.rows.length);
    this.position.value=String(this.frame);
    this.canvas.setAttribute("aria-label",[title+" "+value,dayTime(r.at),action,path].join(" · "));
  }
  private now(){return this.win.performance.now()}
  private advanceClock(){
    const now=this.now();
    this.times??=Float64Array.from(this.rows,r=>r.at);
    floats(this.times.length).set(this.times);
    const {cursor,frame:next,delay}=plan<{frame:number;cursor:number;delay:number|null}>("trace-clock",{
      size:this.times.length,cursor:this.cursor,speed:this.speed,elapsed:now-this.anchor
    });
    this.cursor=cursor;this.anchor=now;
    if(next!==this.frame){this.frame=next;this.draw()}
    else this.coverage.setText(dayTime(Math.round(this.cursor))+" · "+(this.frame+1)+" / "+this.rows.length);
    return delay;
  }
  private start(){
    this.pause();
    if(this.frame===this.rows.length-1){this.frame=0;this.cursor=this.rows[0].at}
    this.anchor=this.now();
    this.play.setText(this.m.label("pause"));this.draw();
    const advance=()=>{
      if(this.closed)return;
      const delay=this.advanceClock();
      if(delay==null){this.pause();this.stopRecording();return}
      this.tick=this.win.setTimeout(advance,delay);
    };
    this.tick=this.win.setTimeout(advance,16);
  }
  private pause(){
    if(this.tick!==undefined){
      this.win.clearTimeout(this.tick);
      if(!this.closed)this.advanceClock();
    }
    this.tick=undefined;this.play.setText(this.m.label("play"));
  }
  private save(){
    // No display, audio device, browser page or native window is captured.
    try{
      const stream=this.stream=this.canvas.captureStream(20);
      const type=["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"].find(x=>MediaRecorder.isTypeSupported(x));
      if(!type)throw Error("unsupported");
      const media=this.recording=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:1400000});
      const chunks:Blob[]=[];let bytes=0;
      media.ondataavailable=e=>{
        if(e.data.size)chunks.push(e.data);
        bytes+=e.data.size;
        if(bytes>96*1024*1024)this.stopRecording();
      };
      media.onstop=()=>{
        for(const t of stream.getTracks())t.stop();
        if(!chunks.length||this.closed)return;
        const url=URL.createObjectURL(new Blob(chunks,{type:"video/webm"}));
        const link=this.root.ownerDocument.createElement("a");
        link.href=url;link.download="BigBBoy-"+Date.now()+".webm";
        this.root.append(link);link.click();link.remove();
        this.win.setTimeout(()=>URL.revokeObjectURL(url),5000);
      };
      media.onerror=()=>{this.status.setText(this.m.label("unavailable"));this.stopRecording()};
      media.start(1000);this.pause();this.frame=0;this.cursor=this.rows[0].at;this.start();this.record.setText(this.m.label("stopRecord"));
    }catch{this.stopRecording();this.status.setText(this.m.label("unavailable"))}
  }
  private stopRecording(){
    const media=this.recording;this.recording=undefined;
    if(media&&media.state!=="inactive")media.stop();
    for(const t of this.stream?.getTracks()??[])t.stop();
    this.stream=undefined;this.record.setText(this.m.label("record"));
  }
  close(){this.closed=true;this.resize.disconnect();this.pause();this.stopRecording()}
}
