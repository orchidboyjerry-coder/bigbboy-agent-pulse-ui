import type {App} from "obsidian";
import { desktopModule } from "./desktop";
import type {HostRole, HostStatus, HostSnapshot, HostPreferences} from "./hostModel";
import { plan } from "./pulseKernel";
import { findHandSessions } from "./handWatcher";
import { currentGrokProfile, grokDataPath, isGrokData } from "./grokRoster";

export interface HostAdapter {
  id: string;
  name: string;
  role: HostRole;
  files: string[];
  process: string[];
  packages: string[];
  session: string | null;
}
interface NativeProduct { kind: "process" | "package"; name: string; file: string; product?: string; pid?: number; cpu?: number; ram?: number; foreground?: boolean; connections?: number; age?:number }
export type HostRoots = Record<string, string>;
const paths = () => desktopModule<typeof import("node:path")>("node:path");
const disk = () => desktopModule<typeof import("node:fs")>("node:fs").promises;
const exists = async (p:string, directory=false) => {
  try {
    const item = await disk().stat(p);
    return directory ? item.isDirectory() : item.isFile();
  } catch { return false; }
};

export function hostRoots(home: string, env: NodeJS.ProcessEnv): HostRoots {
  const join = paths().join;
  return {
    home, xdg:env.XDG_DATA_HOME||join(home,".local","share"), apps:"/Applications", usr:"/usr", opt:"/opt",
    programs:env.ProgramFiles || "", local:env.LOCALAPPDATA || join(home, "AppData", "Local"),
    roaming:env.APPDATA || join(home, "AppData", "Roaming"),
    codexHome:env.CODEX_HOME?.trim() || join(home, ".codex"),
    claudeHome:env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude"),
    geminiHome:join(env.GEMINI_CLI_HOME?.trim() || home, ".gemini")
  };
}
export const catalog = (platform: string) => plan<HostAdapter[]>("host-list",platform);
export function resolveRoot(key: string, roots: HostRoots) {
  const [base,...rest] = key.split("/");
  return roots[base] ? paths().join(roots[base],...rest) : "";
}
function manualPath(s:string,home:string) {
  const path = paths(), value=s.trim().replace(/^"(.*)"$/, "$1");
  const local = /^~[/\\]/.test(value) ? path.join(home,value.slice(2)) : value;
  return path.isAbsolute(local) && !/^[/\\]{2}/.test(local) ? path.normalize(local) : "";
}

// The program list is built into the kernel. Never interpolate a user path or
// a process argument into a command; do not request command lines or titles.
const winInventory = [
  "$ErrorActionPreference='SilentlyContinue'",
  "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",
  "$filter=$env:BBP_PRODUCTS | ConvertFrom-Json",
  "$p=@(Get-Process -Name $filter.images)",
  "$fg=$null;$conn=@{};$tcp=$false",
  // Read only the active process ID through the system library. Do not
  // query a window title, control value or a document, or compile a helper.
  "try{Add-Type -AssemblyName UIAutomationClient -ErrorAction Stop;$focus=[System.Windows.Automation.AutomationElement]::FocusedElement;if($focus){$front=$focus.GetCurrentPropertyValue([System.Windows.Automation.AutomationElement]::ProcessIdProperty,$true);if($front -is [int] -and $front -gt 0){$fg=$front}}}catch{}",
  "if($p.Count){& (Join-Path $env:SystemRoot 'System32\\netstat.exe') -ano -p tcp | ForEach-Object {if($_ -match '\\s+ESTABLISHED\\s+(\\d+)\\s*$'){$conn[$matches[1]]++}};$tcp=($LASTEXITCODE -eq 0)}",
  "$rows=@($p | ForEach-Object { [pscustomobject]@{kind='process';name=$_.ProcessName;file=[string]$_.Path;product=$(if($_.ProcessName -eq 'ChatGPT'){[string]$_.Product});pid=$_.Id;cpu=$_.CPU;ram=$_.WorkingSet64;foreground=$(if($null -ne $fg){$fg -eq $_.Id});connections=$(if($tcp){[int]$conn[[string]$_.Id]})} })",
  "if($filter.packages.Count){$rows+=@(Get-AppxPackage | Where-Object { $_.Name -in $filter.packages } | ForEach-Object { [pscustomobject]@{kind='package';name=$_.Name;file=[string]$_.InstallLocation} })}",
  "ConvertTo-Json -Depth 3 -Compress -InputObject @($rows)",
].join("\n");

async function inventory(os:string, adapters:HostAdapter[]):Promise<NativeProduct[]> {
  if (!adapters.length) return [];
  try {
    const exe=desktopModule<typeof import("node:child_process")>("node:child_process").execFile;
    const images = [...new Set(adapters.flatMap(d=>d.process))];
    const packages = [...new Set(adapters.flatMap(d=>d.packages))];
    const win=os==="win32";
    // The Windows desktop shell may be the only live Codex process.
    if(win && adapters.some(d=>d.id==="codex") && !images.includes("ChatGPT")) images.push("ChatGPT");
    if(win&&!process.env.SystemRoot)return [];
    const bin=win ? paths().join(process.env.SystemRoot!,"System32","WindowsPowerShell","v1.0","powershell.exe") : "/bin/ps";
    const args=win ? ["-NoLogo","-NoProfile","-NonInteractive","-WindowStyle","Hidden","-Command",winInventory] : ["-A","-o","pid=,pcpu=,rss=,comm="];
    const raw=await new Promise<string>(resolve=>{
      exe(bin,args,{encoding:"utf8",windowsHide:true,timeout:3800,maxBuffer:1024*1024,
        env:win?{...process.env,BBP_PRODUCTS:JSON.stringify({images,packages})}:process.env},
        (err,stdout)=>resolve(err ? "" : stdout));
    });
    if(win) {
      const rows=JSON.parse(raw.replace(/^\uFEFF/,"")||"[]");
      return Array.isArray(rows)?rows.filter(r=>typeof r?.name==="string" && typeof r?.file==="string"):[];
    }
    return raw.split(/\r?\n/).flatMap(row=>{
      const v=/^\s*(\d+)\s+([\d.,]+)\s+(\d+)\s+(.+)$/.exec(row);
      return v?[{kind:"process" as const,name:paths().basename(v[4]),file:v[4],pid:Number(v[1]),cpu:parseFloat(v[2].replace(",",".")),ram:Number(v[3])*1024}]:[];
    });
  } catch { return []; }
}

function productProcess(d:HostAdapter, p:NativeProduct, os:string) {
  if(p.kind!=="process")return false;
  const name=p.name.toLowerCase(), file=p.file.toLowerCase().replace(/\\/g,"/");
  if (os==="win32" && (d.id==="codex" || d.id==="chatgpt")) {
    return plan<string>("openai-owner",[name,file,p.product??""])===d.id;
  }
  if (d.id==="claude" && name==="claude-desktop") return true;
  if (d.id==="grok" && (name==="grok-desktop" || name==="grok-bot")) return true;
  if (!d.process.some(n=>n.toLowerCase()===name))return false;
  if (name==="claude") {
    const desktop=/\/(?:claude\.app|anthropicclaude|anthropic\.claude[^/]*|programs\/claude|program files\/claude)\//i.test(file);
    return d.id==="claude" ? desktop : d.id==="claude-code" && !desktop && (os!=="win32"||!!file);
  }
  if (os==="linux" && d.id==="grok") return /\/grok(?:[-_]desktop)?\//.test(file);
  return true;
}

async function matchingInstall(d:HostAdapter, files:string[], manual:string) {
  const path=paths();
  const probes = manual ? d.files.map(f=>path.join(manual,path.basename(f))) : files;
  if(manual){
    for(const name of d.process) {
      probes.push(path.join(manual,"Contents","MacOS",name),path.join(manual,name+".app","Contents","MacOS",name));
    }
    if(d.id==="chatgpt")probes.push(path.join(manual,"app","ChatGPT.exe"));
  }
  const match=await Promise.all(probes.map(async f=>{
    if(!f || !await exists(f))return false;
    if(process.platform==="win32" && d.id==="chatgpt") {
      const actual=await disk().realpath(f).catch(()=>f);
      return plan<string>("openai-owner",["ChatGPT",actual])==="chatgpt";
    }
    return true;
  }));
  return probes[match.indexOf(true)] || "";
}

async function imageFromDisk(candidate: string):Promise<string> {
  try{
    const s=await disk().stat(candidate);
    if(!s.isFile()||s.size>768*1024 || s.size<16)return "";
    const data=await disk().readFile(candidate);
    return data.readUInt32BE(0)===0x89504e47 ? "data:image/png;base64,"+data.toString("base64") : "";
  }catch{return ""}
}

async function localIcon(id:string, exe:string, pkg:string, os:string) {
  const path=paths(), candidates:string[]=[];
  if(pkg){
    for(const name of ["Square44x44Logo.targetsize-48_altform-unplated.png","Square44x44Logo.targetsize-64_altform-unplated.png","Square44x44Logo.png","icon.png"])
      candidates.push(path.join(pkg,"assets",name));
  }
  if(exe&&path.isAbsolute(exe)){
    const dir=path.dirname(exe);
    candidates.push(path.join(dir,"resources","app","resources","linux","code.png"), path.join(dir,"resources",id+".png"));
    if(os==="linux")candidates.push("/usr/share/pixmaps/"+id+".png", "/usr/share/icons/hicolor/64x64/apps/"+id+".png");
  }
  for(const candidate of candidates) {
    const data=await imageFromDisk(candidate);
    if (data) return data;
  }
  if(exe&&path.isAbsolute(exe)&&!/^[/\\]{2}/.test(exe)){
    try{
      const electron = desktopModule<{remote?:{app?:{getFileIcon:(p:string,opts:{size:string})=>Promise<{toDataURL:()=>string}>}}}>("electron");
      const image=await electron?.remote?.app?.getFileIcon?.(exe,{size:"normal"});
      const url=image?.toDataURL();
      if(url?.startsWith("data:image/png;base64,")&&url.length<1024*1024)return url;
    }catch{ /* The UI supplies a theme-aware icon. */ }
  }
  return "";
}

async function newestCodexFile(root:string) {
  const fs=disk(),path=paths();
  let left=64;
  const find=async(dir:string,depth:number):Promise<string>=>{
    if(--left<0||depth>4)return "";
    try{
      const files=await fs.readdir(dir,{withFileTypes:true});
      const logs=files.filter(x=>x.isFile() && /^rollout-.*\.jsonl$/i.test(x.name)).map(x=>x.name).sort().reverse();
      for(const f of logs.slice(0,6)){
        const file=path.join(dir,f);
        if((await fs.stat(file)).size>0)return file;
      }
      const folders=files.filter(x=>x.isDirectory()&&!x.name.startsWith(".")&&x.name!=="node_modules")
        .map(x=>x.name).sort().reverse();
      for(const name of folders){
        if(left<1)break;
        const result=await find(path.join(dir,name),depth+1);
        if(result)return result;
      }
    }catch{ /* absent, concurrently rotated, or unreadable */ }
    return "";
  };
  return find(root,0);
}

// Inspect only a bounded metadata prefix and match an existing note by exact
// path or a unique project basename. Never invent a note or retain a log row.
async function projectNote(app:App, id:string, file:string):Promise<string|undefined> {
  const notes=app.vault.getMarkdownFiles();
  if(!file||!notes.length)return;
  let dir="";
  if(id==="codex"||id==="claude-code"){
    let handle:import("node:fs/promises").FileHandle|undefined;
    const bytes=Buffer.alloc(4096);
    try{
      handle=await disk().open(file,"r");
      const n=(await handle.read(bytes,0,bytes.length,0)).bytesRead;
      const head=bytes.toString("utf8",0,n).split("\n",1)[0];
      if(id==="codex"&&!/^\{.{0,300}"type"\s*:\s*"session_meta"/.test(head))return;
      const item=/[,{]\s*"cwd"\s*:\s*("(?:\\.|[^"\\])*")/.exec(head);
      if(item)dir=JSON.parse(item[1]);
    }catch{return}finally{bytes.fill(0);await handle?.close().catch(()=>{});}
  }
  if(id==="gemini-cli"){
    const path=paths(),marker=path.join(path.dirname(path.dirname(file)),".project_root");
    try{
      if(path.basename(path.dirname(file))==="chats"){
        const stat=await disk().lstat(marker);
        if(stat.isFile() && stat.size>0 && stat.size<=4096) {
          const root=(await disk().readFile(marker,"utf8")).trim();
          if(!/[\r\n]/.test(root))dir=root;
        }
      }
    }catch{ /* Older projects have no marker. */ }
  }
  if(id==="cursor"){
    const key=file.split(/[\\/]/).reverse();
    const marker=key.indexOf("agent-transcripts");
    const encoded=marker<0 ? "" : key[marker+1]?.toLowerCase();
    if(!encoded)return;
    const exact=notes.filter(n=>n.basename.toLowerCase()===encoded);
    return exact.length===1?exact[0].path:undefined;
  }
  if(!dir||!paths().isAbsolute(dir))return;
  const name=paths().basename(dir).toLowerCase();
  const base=(app.vault.adapter as {getBasePath?:()=>string})?.getBasePath?.();
  if(base){
    const relative=paths().relative(base,dir).replace(/\\/g,"/");
    if(relative&&!relative.startsWith("../")&&relative!==".."&&!paths().isAbsolute(relative)){
      const note=notes.find(n=>[relative+".md",relative+"/index.md",relative+"/"+paths().basename(dir)+".md"].includes(n.path));
      if(note)return note.path;
    }
  }
  const matches=notes.filter(f=>f.basename.toLowerCase()===name);
  return name && matches.length===1?matches[0].path:undefined;
}

type ScanEvent = (value:HostSnapshot)=>void;
export class HostDiscovery {
  readonly adapters: HostAdapter[];
  private readonly roots: HostRoots;
  private readonly os: string;
  private generation=0;
  private cached?:{at:number;names:string;task:Promise<NativeProduct[]>};
  private icons=new Map<string,string>();
  private samples=new Map<string,{at:number;values:Map<number,number>;percent?:number}>();

  private usage(id:string,processes:NativeProduct[]):HostSnapshot["process"] {
    if(!processes.length)return;
    const previous=this.samples.get(id),at=this.cached?.at??Date.now();
    const values=new Map<number,number>();
    for(const p of processes)if(p.pid&&typeof p.cpu==="number")values.set(p.pid,p.cpu);
    let cpu:number|undefined;
    if(this.os!=="win32"&&values.size)cpu=[...values.values()].reduce((s,n)=>s+n,0);
    else if(previous&&at>previous.at){
      const common=Array.from(values).filter(([pid])=>previous.values.has(pid));
      if(common.length){
        const seconds=common.reduce((s,[pid,v])=>s+Math.max(0,v-previous.values.get(pid)!),0);
        cpu=seconds*100000/((at-previous.at)*Math.max(1,desktopModule<typeof import("node:os")>("node:os").cpus().length));
      }
    }else if(previous)cpu=previous.percent;
    this.samples.set(id,{at,values,percent:cpu});
    const total=(key:"connections"|"ram")=>processes.every(p=>typeof p[key]==="number")?processes.reduce((s,p)=>s+Number(p[key]),0):undefined;
    return {count:processes.length,cpu:cpu===undefined?undefined:Math.round(cpu*10)/10,memory:total("ram"),connections:total("connections"),
      foreground:processes.some(p=>typeof p.foreground==="boolean")?processes.some(p=>p.foreground):undefined};
  }

  constructor(private app:App) {
    this.os=process.platform;
    this.roots=hostRoots(desktopModule<typeof import("node:os")>("node:os").homedir(), process.env);
    this.adapters=catalog(this.os);
  }
  stop() { this.generation++;this.cached=undefined;this.icons.clear();this.samples.clear(); }

  async scan(prefs:HostPreferences, report:ScanEvent, startedAt=Date.now()) {
    const generation=++this.generation;
    const active=()=>generation===this.generation;
    const inherited=(d:HostAdapter)=>!!d.session&&!!prefs[d.id]?.directory?.trim()&&paths().relative(
      resolveRoot(d.session,this.roots),manualPath(prefs[d.id]!.directory!,this.roots.home))==="";
    const enabled=this.adapters.filter(d=>prefs[d.id]?.enabled!==false&&(!prefs[d.id]?.directory?.trim()||inherited(d)));
    const names=enabled.map(d=>d.id).join(",");
    if(!this.cached||this.cached.names!==names||Date.now()-this.cached.at>15000)
      this.cached={at:Date.now(),names,task:inventory(this.os,enabled)};
    const processList=this.cached.task;
    await Promise.all(this.adapters.map(async d=>{
      const pref=prefs[d.id],explicit=!!pref?.directory?.trim();
      const manual=explicit?manualPath(pref!.directory!,this.roots.home):"";
      let directory=explicit?manual:(d.session ? resolveRoot(d.session,this.roots):"");
      const result:HostSnapshot={id:d.id,name:d.name,role:d.role,status:"searching",detected:false,
        enabled:pref?.enabled!==false,directory,icon:"",evidence:[],startedAt};
      const update=(patch:Partial<HostSnapshot>)=>{
        if(!active())return;
        Object.assign(result,patch);
        if(result.detected&&result.detectedAt==null)result.detectedAt=Date.now();
        report({...result,evidence:[...result.evidence]});
      };
      if(!result.enabled){update({status:"disabled"});return;}
      if(explicit&&!manual){update({status:"missing"});return;}
      update({});
      const entries=d.files.map(f=>resolveRoot(f,this.roots));
      let [installed,session]=await Promise.all([
        explicit&&d.role==="hand"?Promise.resolve(""): matchingInstall(d,entries,manual),
        !d.session||!directory?Promise.resolve(""):d.id==="codex"?newestCodexFile(directory):
          findHandSessions(d.id,directory,1).then(files=>files[0]??"").catch(()=>"")
      ]);
      if(!active())return;
      if(!explicit&&!session&&(d.id==="cursor"||d.id==="windsurf"||d.id==="copilot")){
        const next=paths().join(this.roots.home,d.id==="cursor"?".cursor/chats":d.id==="windsurf"?".windsurf":".copilot");
        const other=await findHandSessions(d.id,next,1);
        if(!active())return;
        if(other.length){session=other[0];directory=next}
      }
      const grokRoot=d.id==="grok" ? (explicit&&!installed ? manual :
        grokDataPath(this.os,this.roots.home,this.roots.roaming,process.env.XDG_CONFIG_HOME)) : "";
      const hasGrokData=!!grokRoot && await isGrokData(grokRoot);
      if(!active())return;
      if(hasGrokData) {
        result.name="Grok Bot";
        result.directory=grokRoot;
        result.evidence.push("data-directory");
      }
      if(installed)result.evidence.push("installation");
      if(session)result.evidence.push("session");
      if(explicit&&!installed&&!session&&!hasGrokData){update({status:"missing"});return;}
      let recent=false;
      if(session){
        try{recent=Date.now()-(await disk().stat(session)).mtimeMs<120000;}catch{}
        result.project=await projectNote(this.app,d.id,session);
      }
      if(!active())return;
      if(installed||session||hasGrokData){
        update({detected:true, status:"searching",directory:result.directory || paths().dirname(installed)});
      }
      const [products, bots]=await Promise.all([
        explicit&&!inherited(d) ? Promise.resolve([] as NativeProduct[]) : processList,
        hasGrokData ? currentGrokProfile(grokRoot,active) : undefined
      ]);
      if(!active())return;
      if(hasGrokData) {
        result.profile=bots??null;
        result.bots=bots?.roles.map(r=>r.name)??null;
        if(bots)result.evidence.push("current-roster");
      }
      const processes=products.filter(p=>productProcess(d,p,this.os));
      const running=processes[0];
      result.process=this.usage(d.id,processes);
      const pkg=products.find(p=>p.kind==="package"&&d.packages.some(k=>k.toLowerCase()===p.name.toLowerCase()));
      if(!active())return;
      if(pkg)result.evidence.push("package");
      if(running)result.evidence.push("process");
      const exe=installed||running?.file||"";
      if(d.id==="grok" && /grok[ -]bot(?:\.exe)?$/i.test(running?.name||paths().basename(exe))) {
        result.name="Grok Bot";
        result.bots??=null;
      }
      const [detected,status]=plan<[boolean,HostStatus]>("host-facts",[true,explicit,!!(installed||pkg||hasGrokData),!!running,!!session,recent,false]);
      if(!detected){update({status});return;}
      if(!result.directory)result.directory=pkg?.file || (exe&&paths().isAbsolute(exe)?paths().dirname(exe):"");
      if(!result.detected)update({detected:true,status:"searching"});
      const iconKey=d.id+"|"+exe+"|"+(pkg?.file||"");
      const icon=this.icons.get(iconKey) || await localIcon(d.id,exe,pkg?.file||"",this.os);
      if(!active())return;
      if(icon)this.icons.set(iconKey,icon);
      update({detected,status,icon});
    }));
  }
}
