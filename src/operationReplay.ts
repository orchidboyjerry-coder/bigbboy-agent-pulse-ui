import {ButtonComponent} from "obsidian";
import {type Operation} from "./evidenceLedger";
import {type OperationMonitor} from "./operationMonitor";
import {plan} from "./pulseKernel";
import {actorLabel,dayTime,operationLabel} from "./operationReport";
import {ink} from "./theme";

export class OperationReplay {
  private canvas:HTMLCanvasElement;
  private play:HTMLButtonElement;
  private record:HTMLButtonElement;
  private position:HTMLInputElement;
  private story:{min:number;max:number;points:number[]};
  private frame=0;
  private speed=1;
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
    this.canvas=area.createEl("canvas",{attr:{width:"896",height:"408","aria-label":t("growth"),role:"img"}});
    this.position=area.createEl("input",{attr:{type:"range",min:"0",max:String(rows.length-1),value:"0","aria-label":t("timeline")}});
    this.position.addEventListener("input",()=>{this.frame=Number(this.position.value);this.draw()});
    const ctl=area.createDiv({cls:"bbp-tools"});
    this.play=new ButtonComponent(ctl).setCta().setButtonText(t("play")).buttonEl;
    this.play.addEventListener("click",()=>this.tick===undefined?this.start():this.pause());
    const select=ctl.createEl("select",{attr:{"aria-label":t("speed")}});
    for(const speed of [.5,1,2,5,10,30]){
      const opt=select.createEl("option",{value:String(speed),text:speed+"×"});opt.selected=speed===1;
    }
    select.addEventListener("change",()=>{this.speed=Number(select.value)});
    this.record=new ButtonComponent(ctl).setButtonText(t("record")).buttonEl;
    this.record.disabled=typeof MediaRecorder==="undefined"||!this.canvas.captureStream;
    this.record.addEventListener("click",()=>this.recording?this.stopRecording():this.save());
    this.status=area.createDiv({cls:"bbp-hint",text:t("movieHelp")});
    this.draw();
  }
  private draw(){
    const r=this.rows[this.frame];
    if(!r||this.closed)return;
    const ctx=this.canvas.getContext("2d");if(!ctx)return;
    const {points,min,max}=this.story,w=this.canvas.width,h=this.canvas.height;
    const x=(idx:number)=>44+(w-88)*idx/Math.max(1,points.length-1);
    const y=(n:number)=>211-130*(n-min)/(max-min||1);
    ctx.fillStyle=ink("secondary");ctx.fillRect(0,0,w,h);
    ctx.fillStyle=ink("muted");ctx.font="19px system-ui";ctx.textAlign="left";
    ctx.fillText(this.m.label("growth"),38,40);
    ctx.textAlign="right";ctx.fillText(dayTime(r.at),w-38,40);
    ctx.strokeStyle=ink("border");ctx.lineWidth=1;
    for(const v of [min,0,max]){
      ctx.beginPath();ctx.moveTo(38,y(v));ctx.lineTo(w-38,y(v));ctx.stroke();
    }
    const n=points[this.frame];
    ctx.strokeStyle=ink("cyan");ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(x(0),y(0));
    // Steps change only on observed file operations, never between records.
    for(let i=0;i<=this.frame;i++){
      if(i&&points[i]===points[i-1]&&i!==this.frame)continue;
      ctx.lineTo(x(i),y(points[i-1]||0));ctx.lineTo(x(i),y(points[i]));
    }
    ctx.stroke();
    ctx.beginPath();ctx.arc(x(this.frame),y(n),7,0,Math.PI*2);ctx.fillStyle=ink("cyan");ctx.fill();
    ctx.fillStyle=ink("normal");ctx.font="600 24px system-ui";
    ctx.fillText((n>0?"+":"")+n,w-38,259);
    ctx.textAlign="left";ctx.fillText(actorLabel(this.m,r.actor)+" · "+operationLabel(this.m,r),38,258,w-155);
    ctx.font="21px system-ui";ctx.fillStyle=ink("muted");
    const path=r.path&&!this.m.protected(r.path)?r.path:this.m.label("noTarget");
    ctx.fillText(path,38,309,w-76);
    ctx.font="18px system-ui";ctx.fillText(this.m.label(r.evidence),38,369);
    ctx.textAlign="right";ctx.fillText((this.frame+1)+" / "+points.length,w-38,369);
    this.position.value=String(this.frame);
    this.canvas.setAttribute("aria-label",dayTime(r.at)+" · "+operationLabel(this.m,r)+" · "+path);
  }
  private start(){
    this.pause();
    if(this.frame===this.rows.length-1)this.frame=0;
    this.play.setText(this.m.label("pause"));this.draw();
    const advance=()=>{
      if(this.closed)return;
      if(this.frame+1>=this.rows.length){this.pause();this.stopRecording();return}
      this.frame++;this.draw();this.tick=this.win.setTimeout(advance,Math.max(34,960/this.speed));
    };
    this.tick=this.win.setTimeout(advance,960/this.speed);
  }
  private pause(){if(this.tick!==undefined)this.win.clearTimeout(this.tick);this.tick=undefined;this.play.setText(this.m.label("play"))}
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
      media.start(1000);this.frame=0;this.start();this.record.setText(this.m.label("stopRecord"));
    }catch{this.stopRecording();this.status.setText(this.m.label("unavailable"))}
  }
  private stopRecording(){
    const media=this.recording;this.recording=undefined;
    if(media&&media.state!=="inactive")media.stop();
    for(const t of this.stream?.getTracks()??[])t.stop();
    this.stream=undefined;this.record.setText(this.m.label("record"));
  }
  close(){this.closed=true;this.pause();this.stopRecording()}
}
