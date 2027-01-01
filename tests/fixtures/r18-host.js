// Offline Obsidian-style renderer. Only the host supplies notes, native controls and storage.
// The candidate itself is loaded from the compiled CommonJS bundle.
import * as stub from "./obsidian-stub.js";
import {installDom, makeNativeGraphControls} from "./dom-harness.js";
import base from "./obsidian-palette.json";

installDom(window);
let selected=location.hash==="#light"?"light":"dark";
document.body.className="theme-"+selected;
for(const [k,v] of Object.entries(base.values[selected]))document.body.style.setProperty(k,v);
const ns="http://www.w3.org/2000/svg";
const icons={
 eye:"M2 12Q6 4 12 4Q18 4 22 12Q18 20 12 20Q6 20 2 12Z M15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12",
 "scan-search":"M3 8V5Q3 3 5 3H8 M16 3H19Q21 3 21 5V8 M21 16V19Q21 21 19 21H16 M8 21H5Q3 21 3 19V16 M14.5 11A3.5 3.5 0 1 1 7.5 11A3.5 3.5 0 1 1 14.5 11 M14 14L17 17",
 settings:"M10 2H14L15 5L18 6L20 5L22 9L20 11V13L22 15L20 19L17 18L15 19L14 22H10L9 19L6 18L4 19L2 15L4 13V11L2 9L4 5L7 6L9 5Z M15.5 12A3.5 3.5 0 1 1 8.5 12A3.5 3.5 0 1 1 15.5 12",
 "heart-pulse":"M3 12C-1 3 9 2 12 7C16 1 26 4 20 13L12 21 6 15M3 12H8L10 9L13 15L15 12H21",
 "scan":"M3 8V3H8M16 3H21V8M21 16V21H16M8 21H3V16",
 "layout-grid":"M3 3H10V10H3Z M14 3H21V10H14Z M3 14H10V21H3Z M14 14H21V21H14Z",
 globe:"M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12 M3 12H21M12 3Q5 12 12 21 M12 3Q19 12 12 21",
 "sliders-horizontal":"M3 6H10M14 6H21M3 12H16M20 12H21M3 18H6M10 18H21M10 4V8H14V4Z M16 10V14H20V10Z M6 16V20H10V16Z"
};
function setIcon(el,name){
 const svg=document.createElementNS(ns,"svg");svg.setAttribute("class","svg-icon lucide-"+name);svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width","18");svg.setAttribute("height","18");
 svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.9");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
 const p=document.createElementNS(ns,"path");p.setAttribute("d",icons[name]||"M5 12H19M12 5V19");svg.append(p);el.replaceChildren(svg);
}
const layout=document.body.createDiv({cls:"workspace-leaf-content",attr:{"data-type":"graph"}});
const host=layout.createDiv({cls:"view-content"}), canvas=host.createEl("canvas");
canvas.width=innerWidth;canvas.height=innerHeight;
const controls=makeNativeGraphControls(host);
setIcon(controls.querySelector(".mod-open"),"settings");
const oldWand=controls.querySelector(".mod-animate");
const files=[],bodies=new Map(),resolved={},unresolved={},cache=new Map(),storage=new Map();
const nodes=[],links=[],cities=["潮汐图谱","星图绘制","晨间计划","纸上花园","读书会","城市观察","手帐","声音档案"];
const labels=["清晨","晚风","月相","潮线","地形","日程","实验","注记","记录","索引","初稿","方法"];
const W=canvas.width,H=canvas.height;
const renderer={nodes,links,panX:Math.round(W*.5),panY:H/2,scale:.52,targetScale:.52,changed(){},nodeScale:1};
const leaf={view:{containerEl:layout,renderer,getViewType:()=>"graph"}};
const paper=canvas.getContext("2d"),sl=(k)=>base.values[selected]["--"+k];
const centres=[[.22,.26],[.52,.25],[.18,.70],[.55,.73],[.33,.82],[.75,.41],[.065,.46],[.76,.8]];
for(let i=0;i<centres.length;i++){
 const [u,v]=centres[i];const hub=nodes.length;
 for(let j=0;j<11;j++){
  const name=j?cities[i]+" · "+labels[j-1]:cities[i], f=new stub.TFile(cities[i]+"/"+name+".md");
  const r=j?(j%2?87:126):0, a=i*.83+j*2.4;
  const x=W*u-renderer.panX+r*Math.cos(a),y=H*v-renderer.panY+r*.79*Math.sin(a);
  const size=j?3.8:6.5;
  const n={id:f.path,x,y,circle:{visible:true,tint:0x808080,alpha:1},getSize:()=>size,hub:!j,label:name,group:i};
  f.stat.mtime=Date.now()-(i*11+j)*2550000;files.push(f);nodes.push(n);
  bodies.set(f.path,"# "+name+"\n\n"+("样例库内容，仅用于本地只读图谱检查。").repeat(6)+"\n");
  resolved[f.path]={};unresolved[f.path]={};
  if(j){const to=nodes[hub+(j>5?j-5:0)];links.push({source:n,target:to});resolved[f.path][to.id]=1}
 }
}
const issue=files[0],format=files[1];
bodies.set(issue.path,bodies.get(issue.path)+"\n[[缺页/晨间计划]]\n");
unresolved[issue.path]={"缺页/晨间计划":1};
bodies.set(format.path,"---\narchive:\n\tmonth: 7\n---\n"+bodies.get(format.path));
const rawLink="[[缺页/晨间计划]]";
cache.set(issue.path,{links:[{link:"缺页/晨间计划",original:rawLink,position:{start:{offset:bodies.get(issue.path).indexOf(rawLink)}}}]});
const touches={reads:0,writes:0,listens:0,watchRoots:0,created:0};
const values=()=>[...bodies.values()].join('');
const initial=values();
const events=new Map();
const vault={configDir:".obsidian",getMarkdownFiles:()=>files,getFiles:()=>files,
 getAbstractFileByPath:n=>files.find(f=>f.path===n)||null,cachedRead:async f=>{touches.reads++;return bodies.get(f.path)},read:async f=>bodies.get(f.path),
 process:async(f,fn)=>{const next=fn(bodies.get(f.path));touches.writes++;bodies.set(f.path,next);f.stat.mtime++;return next},
 modify:async(f,txt)=>{touches.writes++;bodies.set(f.path,txt)},on:()=>({}),offref(){},
 create:async()=>{touches.created++},createFolder:async()=>{},adapter:{
  exists:async p=>storage.has(p),read:async p=>storage.get(p),write:async(p,txt)=>{storage.set(p,txt)},remove:async p=>storage.delete(p)
 }};
const app={vault,internalPlugins:{plugins:{templates:{instance:{options:{folder:"模板"}}}}},
 metadataCache:{resolvedLinks:resolved,unresolvedLinks:unresolved,getFileCache:f=>cache.get(f.path)||{links:[],tags:[]},on:()=>({}),offref(){},getFirstLinkpathDest:name=>files.find(f=>f.basename===name||f.path===name+".md")||null},
 workspace:{getLeavesOfType:type=>type==="graph"?[leaf]:[],getActiveFile:()=>null,getMostRecentLeaf:()=>leaf,getLeaf:()=>({openFile:async()=>{}}),on:(type,fn)=>{events.set(type,fn);return{}},offref(){},onLayoutReady:fn=>fn()}
};
const assets={settings:0};const localKey="r18-settings";
class Plugin{
 constructor(a,manifest){this.app=a;this.manifest=manifest;this.commands=[]}
 registerEvent(){} registerDomEvent(node,type,fn){node.addEventListener(type,fn)}
 addCommand(cmd){this.commands.push(cmd)}
 addSettingTab(tab){this.tab=tab}
 addStatusBarItem(){return document.createElement('div')} addRibbonIcon(){}
 async loadData(){return JSON.parse(localStorage.getItem(localKey)||'{"language":"zh","autoFitGraphViewport":false,"enableIdlePatrol":true,"toolbarPosition":{"edge":"top","offset":1},"softGraphLinks":false}')}
 async saveData(data){assets.settings++;localStorage.setItem(localKey,JSON.stringify(data))}
}
class PluginSettingTab{constructor(app){this.app=app;this.containerEl=document.createElement("div")}}
class Setting {
 constructor(parent){this.settingEl=parent.createDiv({cls:"setting-item"});this.nameEl=this.settingEl.createDiv();this.desc=this.settingEl.createDiv()}
 setHeading(){return this} setName(t){this.nameEl.textContent=t;return this} setDesc(t){this.desc.textContent=t;return this}setClass(t){this.settingEl.classList.add(t);return this}
 add(type,fn){const el=this.settingEl.createEl(type==="textarea"?"textarea":"input");if(type!=="textarea")el.type=type;
 const api={inputEl:el,toggleEl:el,setValue(v){if(type==="checkbox")el.checked=v;else el.value=v;return api},setPlaceholder(){return api},addOption(){return api},setButtonText(){return api},setCta(){return api},setDisabled(){return api},onClick(f){el.onclick=f;return api},onChange(f){el.onchange=()=>f(type==="checkbox"?el.checked:el.value);return api}};
 fn(api);return this}
 addToggle(f){return this.add("checkbox",f)}addText(f){return this.add("text",f)}addTextArea(f){return this.add("textarea",f)}addButton(f){return this.add("button",f)}addDropdown(f){return this.add("text",f)}
}
const obs={...stub,Plugin,PluginSettingTab,Setting,setIcon,Platform:{isMobile:true,isDesktopApp:false}};
const modules={obsidian:obs,"node:fs":{statSync(){touches.watchRoots++;throw Error("no session directory")}},
"node:os":{homedir:()=>"/fixture"},"node:path":{join:(...parts)=>parts.join('/'),isAbsolute:p=>p.startsWith('/')},
crypto:{}, "node:crypto":{}, http:{createServer:()=>{touches.listens++;throw Error("Unexpected listener")}}};
window.process={env:{}};window.require=name=>{if(!(name in modules))throw Error("Unexpected dependency "+name);return modules[name]};
window.module={exports:{}};window.exports=window.module.exports;
function graph(o){
 const pts=o.lastCoords;
 paper.clearRect(0,0,W,H);
 paper.lineWidth=.9;paper.strokeStyle=sl("text-faint");paper.globalAlpha=.33;
 for(const l of links){const a=pts.get(l.source.id),b=pts.get(l.target.id);if(!a||!b)continue;
 paper.beginPath();paper.moveTo(a.x,a.y);paper.lineTo(b.x,b.y);paper.stroke();}
 const tint=["color-cyan","color-blue","color-green","color-orange","color-yellow","color-cyan","color-blue","color-green"];
 for(const n of nodes){const p=pts.get(n.id);if(!p)continue;paper.globalAlpha=n.hub?1:.8;paper.fillStyle=sl(tint[n.group]);
 paper.beginPath();paper.arc(p.x,p.y,n.getSize(),0,2*Math.PI);paper.fill();if(n.hub){paper.font='13px "Microsoft YaHei",sans-serif';paper.textAlign='center';paper.fillStyle=sl('text-muted');paper.fillText(n.label,p.x,p.y+26)}}
 paper.globalAlpha=1;
}
window.startFixture=async manifest=>{
 const plugin=new window.module.exports.default(app,manifest);await plugin.onload();
 const manager=plugin.overlayManager,ov=[...manager.overlays.values()][0];
 if(!ov)throw Error("graph did not mount");
 const frames=[],eyeFrames=[];let total=0,strokes=0;
 const eye=ov.codexJellyfish,draw=eye.draw.bind(eye),vessels=ov.drawEyeballPatrolBeamsInner.bind(ov);
 eye.draw=(...args)=>{total++;const pt=eye.getBrainScreenPoint();if(pt){eyeFrames.push([total,pt.x,pt.y]);if(eyeFrames.length>90)eyeFrames.shift()}return draw(...args)};
 ov.drawEyeballPatrolBeamsInner=(...args)=>{
  const ctx=args[0],before=ctx.stroke,colors=new Set();let n=0;
  ctx.stroke=function(...xs){n++;colors.add(this.strokeStyle);return before.apply(this,xs)};
  try{return vessels(...args)}finally{
   ctx.stroke=before;
   if(ov.scanPulse){strokes+=n;frames.push({phase:ov.patrolPhase,n,reach:ov.patrolVesselReach(Date.now()),t:Date.now(),colors:[...colors].filter(x=>typeof x==="string").slice(0,15)})}
  }
 };
 const paint=()=>{if(ov.destroyed)return;graph(ov);requestAnimationFrame(paint)};paint();
 plugin.tab.display();
 const settings=plugin.tab.containerEl;
 settings.hidden=true;document.body.appendChild(settings);
 const demo=settings.querySelector(".t1p-demo-setting input");
 window.testCase={atLoad:{demo:plugin.testLoopActive,timer:plugin.codexTestTimer,checked:demo.checked,dotHidden:controls.querySelector(".t1p-orb-status-dot").hidden},plugin,manager,ov,app,renderer,controls,host,assets,settings,demo,eye,eyeFrames,frames,touches,oldWand,
   count:()=>({strokes,total,pristine:values()===initial}), first:issue.path,format:format.path,storage};
};
