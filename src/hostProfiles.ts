import { desktopModule } from "./desktop";
import { handBase } from "./hostSensors";
import { pulseWasm } from "../generated/pulse";

const fs=()=>desktopModule<typeof import("node:fs")>("node:fs");
const path=()=>desktopModule<typeof import("node:path")>("node:path");
const cryptoMod=()=>desktopModule<typeof import("node:crypto")>("node:crypto");
const hash=(s:string)=>cryptoMod().createHash("sha256").update(s).digest("hex");
type Json=Record<string,unknown>;
type Edge={key:string[];value:unknown;append:boolean};
interface Insertion{ offset:number;text:string }
interface Profile {
  host:string; file:string; created:boolean; original:string; installed:string;
  inserts:Insertion[]; owned:Edge[]; telemetry:boolean; port:number;
}
export type LinkState="off"|"ready"|"waitingTrust"|"receiving"|"conflict"|"hookOnly"|"noNode"|"unavailable";
export const handIds=["codex","claude-code","cursor","gemini-cli"];
const isObj=(x:unknown):x is Json=>!!x&&typeof x==="object"&&!Array.isArray(x);
function get(x:unknown,p:string[]):unknown {
  for(const k of p)x=isObj(x)?x[k]:undefined;
  return x;
}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

// A JSONC scanner is needed for host files with comments and trailing commas.
// Insert at the start of a container, without serializing the user's settings,
// comments, numeric values, credentials or existing hook definitions.
function inspect(source:string,path:string[]){
  const re=/"(?:\\.|[^"\\])*"|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|[{}[\],:]|[^\s{}[\],:"]+/g;
  const tokens: {v:string;p:number}[]=[];
  let m:RegExpExecArray|null;
  while((m=re.exec(source))!==null){
    if(m[0].startsWith("//")||m[0].startsWith("/*"))continue;
    tokens.push({v:m[0],p:m.index});
  }
  const clean=tokens.filter((t,i)=>!(t.v===","&&["}","]"].includes(tokens[i+1]?.v))).map(t=>t.v).join(" ");
  const data=JSON.parse(clean);
  if(!isObj(data))throw Error("root");
  let i=0,hit:Insertion|undefined;
  function walk(at:string[],depth:number){
    if(depth>60)throw Error("depth");
    const t=tokens[i++];
    if(t.v!=="["&&t.v!=="{")return;
    const end=t.v==="{"?"}":"]",seen=new Set<string>();
    if(equal(at,path))hit={offset:t.p+1,text:tokens[i].v===end?"":","};
    while(tokens[i].v!==end){
      let key=String(i);
      if(t.v==="{"){
        key=JSON.parse(tokens[i++].v);i++;
        if(seen.has(key))throw Error("duplicate field");seen.add(key);
      }
      walk([...at,key],depth+1);
      if(tokens[i].v===",")i++;
    }
    i++;
  }
  walk([],0);
  return {data,hit:hit as Insertion|undefined};
}

export function addEdges(original:string,edges:Edge[]){
  let source=original;
  const inserts:Insertion[]=[],owned:Edge[]=[];
  for(const edge of edges){
    const root=inspect(source,[]).data,existing=get(root,edge.key);
    let location=edge.key.slice(),value:unknown=edge.value;
    if(existing!==undefined){
      if(!edge.append||!Array.isArray(existing))throw Error("existing");
      if(existing.some(v=>equal(v,value)))continue;
    }
    let text=JSON.stringify(value);
    if(existing===undefined){
      if(edge.append)value=[value];
      while(location.length){
        const k=location.pop()!;
        const container=get(root,location);
        if(container===undefined){value={[k]:value};continue}
        if(!isObj(container))throw Error("container");
        text=JSON.stringify(k)+":"+JSON.stringify(value);
        break;
      }
    }
    const {hit}=inspect(source,location);
    if(!hit)throw Error("invalid");
    text+=hit.text;
    source=source.slice(0,hit.offset)+text+source.slice(hit.offset);
    inserts.push({offset:hit.offset,text});owned.push(edge);
  }
  inspect(source,[]);
  return {source,inserts,owned};
}
export function removeEdges(source:string,profile:Pick<Profile,"inserts"|"installed"|"original"|"owned">){
  if(hash(source)===profile.installed){
    let restored=source;
    for(const e of [...profile.inserts].reverse()){
      if(restored.slice(e.offset,e.offset+e.text.length)!==e.text)throw Error("changed");
      restored=restored.slice(0,e.offset)+restored.slice(e.offset+e.text.length);
    }
    if(hash(restored)!==profile.original)throw Error("changed");
    return restored;
  }
  // Other writers may have reformatted the file. Remove only exact items
  // still owned by this installation and preserve all unrelated data.
  for(const e of [...profile.inserts].reverse()){
    const start=source.indexOf(e.text);
    if(start>=0&&start===source.lastIndexOf(e.text)){
      const trial=source.slice(0,start)+source.slice(start+e.text.length);
      try{inspect(trial,[]);source=trial}catch{}
    }
  }
  const current=inspect(source,[]).data;
  let changed=false;
  for(const {key,value,append} of profile.owned){
    const container=get(current,key.slice(0,-1));if(!isObj(container))continue;
    const last=key[key.length-1],found=container[last];
    if(append&&Array.isArray(found)){
      const i=found.findIndex(t=>equal(t,value));if(i>=0){found.splice(i,1);changed=true}
    }else if(!append&&equal(found,value)){delete container[last];changed=true}
  }
  // Never rewrite a third-party JSONC document in a way that drops comments.
  if(!changed)return source;
  JSON.parse(source.replace(/^\uFEFF/,""));
  return JSON.stringify(current,null,2)+"\n";
}
function privateDir(dir:string){
  fs().mkdirSync(dir,{recursive:true,mode:0o700});
  if(!fs().lstatSync(dir).isDirectory())throw Error("not directory");
}
export function replaceLocal(file:string,expected:string|undefined,text:string){
  const disk=fs(),dir=path().dirname(file);
  const tmp=path().join(dir,".pulse-"+cryptoMod().randomUUID()+".tmp");
  const current=()=>disk.existsSync(file)?disk.readFileSync(file,"utf8"):undefined;
  if(current()!==expected)throw Error("changed");
  const stat=expected===undefined?undefined:disk.lstatSync(file);
  if(stat&&!stat.isFile())throw Error("unsupported");
  disk.writeFileSync(tmp,text,{mode:stat?stat.mode&0o777:0o600,flag:"wx"});
  try{
    if(current()!==expected)throw Error("changed");
    if(expected===undefined)disk.linkSync(tmp,file);
    else disk.renameSync(tmp,file);
  }finally{if(disk.existsSync(tmp))disk.unlinkSync(tmp)}
}
const relay=String.raw`"use strict";
// One-shot, fail-open hook. No executable payloads, command strings, prompt
// transcripts or tool output are written to disk or sent to the network.
const fs=require("node:fs"),p=require("node:path"),http=require("node:http");
const done=()=>{if(!process.stdout.writableEnded)process.stdout.end("{}")};
process.on("uncaughtException",done);
const id=process.argv[2];
if(!["codex","claude-code","cursor","gemini-cli"].includes(id)){done()}
else{
 let b=[],n=0;
 process.stdin.on("data",x=>{n+=x.length;if(n<=2*1024*1024)b.push(x)});
 process.stdin.on("end",()=>{
  try{
   if(n>2*1024*1024)return done();
   const cfg=JSON.parse(fs.readFileSync(p.join(__dirname,id+".channel"),"utf8"));
   if(!Number.isInteger(cfg.port)||!/^[0-9a-f]{64}$/.test(cfg.key))return done();
   const record=JSON.parse(Buffer.concat(b).toString("utf8"));b=[];
   const kernel=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(p.join(__dirname,"project.wasm")))).exports;
   const context={actor:id,via:"hook",cwd:record.cwd,root:cfg.root,config:cfg.config,win:process.platform==="win32",at:Date.now(),seq:require("node:crypto").randomUUID()};
   const input=Buffer.from(JSON.stringify(["trace-redact",[context,record]]));
   const ptr=kernel.bytes(input.length);
   new Uint8Array(kernel.memory.buffer,ptr,input.length).set(input);input.fill(0);
   const size=kernel.compute(input.length);
   if(size<3||size>512*1024)return done();
   const packet=Buffer.from(new Uint8Array(kernel.memory.buffer,kernel.result(),size));
   const req=http.request({host:"127.0.0.1",port:cfg.port,path:"/event",method:"POST",agent:false,
    headers:{Authorization:"Bearer "+cfg.key,"Content-Type":"application/json","Content-Length":packet.length}},res=>{res.resume();done()});
   req.on("error",done);req.setTimeout(600,()=>req.destroy());req.end(packet);
  }catch{done()}
 });
}`;

function nodeBinary(env:NodeJS.ProcessEnv,platform:string){
  const p=path(),executable=platform==="win32"?"node.exe":"node";
  for(const dir of [p.dirname(process.execPath),...(env.PATH||env.Path||"").split(p.delimiter),"/opt/homebrew/bin","/usr/local/bin","/usr/bin"]){
    if(!p.isAbsolute(dir)||p.resolve(dir)===process.cwd()||/node_modules|[<>&%|^$`!'"\r\n]/.test(dir))continue;
    const file=p.join(dir,executable);
    try{if(fs().statSync(file).isFile())return file}catch{}
  }
  return "";
}
function quote(file:string,win:boolean){
  if(win&&/[%!^&|<>"\r\n]/.test(file))throw Error("unsupported path");
  return win?'"'+file+'"':"'"+file.replace(/'/g,"'\\''")+"'";
}
function hooks(host:string,command:string):Edge[]{
  const groups:Record<string,string[]>={
    codex:["PreToolUse","PostToolUse","PermissionRequest","SubagentStart","SubagentStop","PreCompact","PostCompact","Stop"],
    "claude-code":["PreToolUse","PostToolUse","PostToolUseFailure","PermissionRequest","SubagentStart","SubagentStop","PreCompact","Stop"],
    cursor:["preToolUse","postToolUse","postToolUseFailure","afterFileEdit","afterTabFileEdit","subagentStart","subagentStop","stop"],
    "gemini-cli":["BeforeTool","AfterTool","AfterAgent","PreCompress"]
  };
  return groups[host].map(kind=>{
    const cmd={type:"command",command,timeout:host==="gemini-cli"?2500:3};
    const item=host==="cursor"?{command,timeout:3}:host==="gemini-cli"?
      {matcher:kind.includes("Tool")?".*":"*",hooks:[cmd]}:{hooks:[cmd]};
    return {key:["hooks",kind],value:item,append:true};
  });
}
export function localTelemetry(host:string,port:number,token:string):Json {
  const url="http://127.0.0.1:"+port;
  if(host==="claude-code")return {
    CLAUDE_CODE_ENABLE_TELEMETRY:"1",OTEL_METRICS_EXPORTER:"none",OTEL_TRACES_EXPORTER:"none",
    OTEL_LOGS_EXPORTER:"otlp",OTEL_EXPORTER_OTLP_LOGS_ENDPOINT:url+"/v1/logs",OTEL_EXPORTER_OTLP_LOGS_PROTOCOL:"http/json",
    OTEL_EXPORTER_OTLP_LOGS_HEADERS:"Authorization=Bearer%20"+token,
    OTEL_LOG_USER_PROMPTS:"0",OTEL_LOG_ASSISTANT_RESPONSES:"0",OTEL_LOG_TOOL_DETAILS:"0",OTEL_LOG_TOOL_CONTENT:"0",
    OTEL_LOG_RAW_API_BODIES:"0",OTEL_LOG_MANAGED_SETTINGS:"0",OTEL_LOG_TOOL_INPUTS:"0",OTEL_LOG_TOOL_OUTPUTS:"0"
  };
  return {enabled:true,target:"local",logPrompts:false,traces:false,otlpEndpoint:url,otlpProtocol:"http",
    otlpHeaders:{Authorization:"Bearer "+token},useCollector:false};
}
function ownedEdges(host:string,command:string,config:Json,key:string,port:number,env:NodeJS.ProcessEnv){
  const edges=hooks(host,command);
  let telemetry=false;
  if(host==="cursor"){
    if(config.version===undefined)edges.unshift({key:["version"],value:1,append:false});
    else if(config.version!==1)throw Error("version");
  }
  if(host==="claude-code"||host==="gemini-cli"){
    const section=host==="claude-code"?"env":"telemetry";
    const group=config[section];
    const existing=group===undefined?{}:isObj(group)?group:undefined;
    const prefix=host==="claude-code"?/^(?:OTEL_|CLAUDE_CODE_ENABLE_TELEMETRY)/:/^(?:GEMINI_TELEMETRY_|OTEL_)/;
    if(existing && !Object.keys(env).some(k=>prefix.test(k)) &&
       !Object.keys(existing).some(k=>section==="telemetry"||prefix.test(k))){
      for(const [k,value] of Object.entries(localTelemetry(host,port,key))){
        edges.push({key:[section,k],value,append:false});
      }
      telemetry=true;
    }
  }
  return {edges,telemetry};
}
export class ProfileManager {
  readonly directory:string;
  constructor(readonly root:string,private config:string,private home=desktopModule<typeof import("node:os")>("node:os").homedir(),
    private env:NodeJS.ProcessEnv=process.env,private node=nodeBinary(env,process.platform)){
    this.directory=path().join(home,".local","share","bigbboy-agent-pulse-ui",hash(root).slice(0,24));
  }
  private file(host:string){return path().join(handBase(host,this.home,this.env),host==="codex"||host==="cursor"?"hooks.json":"settings.json")}
  private location(host:string){return path().join(this.directory,host+".owned")}
  private channel(host:string){return path().join(this.directory,host+".channel")}
  private read(file:string){
    if(!fs().existsSync(file))return;
    const stat=fs().lstatSync(file);
    if(!stat.isFile()||stat.size>2*1024*1024)throw Error("file");
    return fs().readFileSync(file,"utf8");
  }
  private helper(host:string,port:number,key:string){
    privateDir(this.directory);
    const p=path(),f=fs(),runner=p.join(this.directory,"project.cjs"),binary=p.join(this.directory,"project.wasm");
    const old=this.read(runner);if(old!==relay)replaceLocal(runner,old,relay);
    const bytes=Buffer.from(pulseWasm,"base64");
    if(!f.existsSync(binary))f.writeFileSync(binary,bytes,{flag:"wx",mode:0o600});
    else if(!f.lstatSync(binary).isFile())throw Error("file");
    else if(!f.readFileSync(binary).equals(bytes)){
      const tmp=binary+"."+cryptoMod().randomUUID()+".tmp";
      f.writeFileSync(tmp,bytes,{flag:"wx",mode:0o600});
      f.renameSync(tmp,binary);
    }
    const slot=this.channel(host);
    replaceLocal(slot,this.read(slot),JSON.stringify({port,key,root:this.root,config:this.config}));
    const win=process.platform==="win32";
    return quote(this.node,win)+" "+quote(runner,win)+" "+host;
  }
  install(host:string,port:number,key:string):LinkState{
    if(!handIds.includes(host)||!this.root||!port||!/^[a-f0-9]{64}$/.test(key))return "off";
    if(!this.node)return "noNode";
    const file=this.file(host),marker=this.location(host);
    try{
      if(this.read(marker)!==undefined&&!this.remove(host))return "conflict";
      const initial=this.read(file),source=initial??"{}";
      const data=inspect(source,[]).data;
      const command=this.helper(host,port,key);
      const {edges,telemetry}=ownedEdges(host,command,data,key,port,this.env);
      const next=addEdges(source,edges);
      const profile:Profile={host,file,port,created:initial===undefined,original:hash(source),installed:hash(next.source),
        owned:next.owned,inserts:next.inserts,telemetry};
      if(!next.inserts.length)return "conflict";
      privateDir(path().dirname(file));
      replaceLocal(marker,undefined,JSON.stringify(profile));
      try{replaceLocal(file,initial,next.source)}catch(err){fs().unlinkSync(marker);throw err}
      return (host==="claude-code"||host==="gemini-cli")&&!telemetry?"hookOnly":"waitingTrust";
    }catch{
      this.dropKey(host);return "conflict";
    }
  }
  private dropKey(host:string){
    try{const p=this.channel(host);if(fs().existsSync(p)&&fs().lstatSync(p).isFile())fs().unlinkSync(p)}catch{}
  }
  remove(host:string):boolean{
    if(!handIds.includes(host))return false;
    this.dropKey(host);
    try{
      const marker=this.location(host),record=this.read(marker);
      if(!record)return true;
      const profile=JSON.parse(record) as Profile;
      const file=this.file(host);
      if(profile.host!==host||profile.file!==file||!Array.isArray(profile.owned)||profile.owned.some(e=>
        !["version","hooks","env","telemetry"].includes(e.key[0])||e.key.some(k=>["__proto__","constructor","prototype"].includes(k))))return false;
      const old=this.read(file);
      if(old!==undefined){
        const after=removeEdges(old,profile);
        if(after==="{}"&&profile.created&&hash(old)===profile.installed&&this.read(file)===old)fs().unlinkSync(file);
        else if(after!==old)replaceLocal(file,old,after);
      }
      fs().unlinkSync(marker);
      return true;
    }catch{return false}
  }
}
