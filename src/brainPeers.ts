import type {App} from "obsidian";
import {desktopModule} from "./desktop";
import {plan} from "./pulseKernel";
import {type EvidenceLedger, productName} from "./evidenceLedger";
import type {HostSnapshot} from "./hostModel";

export interface Peer {
  id:string;
  kind:"mcp"|"plugin"|"report";
  parent:string;
  name:string;
  state:"connected"|"reported"|"enabled"|"disabled"|"offline"|"missing";
  installed?:boolean;
  enabled?:boolean;
  version?:string;
  plugin?:string;
  reported?:boolean;
  metadata?:boolean;
  last:number;
  recent?:boolean;
  reads:number;
  writes:number;
}
export interface PeerBeam {
  id:string;path:string;at:number;until:number;write:boolean;pending:boolean;
}
export interface PeerView {peers:Peer[];rays:PeerBeam[];expires:number}
export interface LogStamp {host:string;name:string;mtime:number;size:number;running?:boolean}
const empty=():PeerView=>({peers:[],rays:[],expires:0});

// Only read manifest fields and the enabled list. In particular, never inspect
// the plugin's code, nested storage, note index or AI provider settings.
export async function vaultPlugins(app:App):Promise<Peer[]>{
  const adapter=app.vault.adapter;
  if(!adapter?.list||!adapter.read||!adapter.exists)return [];
  const config=app.vault.configDir,base=config+"/plugins";
  const metadata=async(file:string)=>{
    try{
      if(adapter.stat){
        const stat=await adapter.stat(file);
        if(!stat||stat.type!=="file"||stat.size>256*1024)return;
      }
      return (await adapter.read(file)).replace(/^\uFEFF/,"");
    }catch{return}
  };
  const [list,enabled]=await Promise.all([
    adapter.list(base).catch(()=>undefined),metadata(config+"/community-plugins.json")
  ]);
  if(!list)return [];
  const installed:unknown[]=[];
  for(const folder of list.folders){
    if(!folder.startsWith(base+"/")||!(/^[^./\\][^/\\]*$/u.test(folder.slice(base.length+1))))continue;
    const manifest=await metadata(folder+"/manifest.json");
    if(!manifest)continue;
    const main=await adapter.exists(folder+"/main.js").catch(()=>false);
    installed.push({manifest,main});
  }
  return plan<Peer[]>("trace-plugins",{installed,enabled:enabled??null});
}

export type BrainDirs=Record<string,string[]>;
export function brainDirs(profile:string,platform:string,env:NodeJS.ProcessEnv):BrainDirs{
  const join=desktopModule<typeof import("node:path")>("node:path").join;
  const bases=platform==="win32"?[env.APPDATA||join(profile,"AppData","Roaming"),env.LOCALAPPDATA||join(profile,"AppData","Local")]:
    platform==="darwin"?[join(profile,"Library","Application Support"),join(profile,"Library","Logs")]:
    [env.XDG_CONFIG_HOME||join(profile,".config"),env.XDG_STATE_HOME||join(profile,".local","state")];
  const locate=(names:string[])=>bases.flatMap(base=>names.map(n=>
    platform==="darwin"&&base.endsWith("/Logs")?join(base,n):join(base,n,"logs")));
  return {claude:locate(["Claude"]),chatgpt:locate(["ChatGPT","OpenAI/ChatGPT"]),
    grok:[...locate(["Grok Bot","Grok"]),join(profile,".grokbot","logs")]};
}
// Deliberately no readFile/open on MCP logs, even for status, tail or header.
// Directory entries and file statistics cannot prove that a tool ran.
export async function channelStamps(roots:BrainDirs,hosts:readonly HostSnapshot[]):Promise<LogStamp[]>{
  const fs=desktopModule<typeof import("node:fs")>("node:fs").promises;
  const path=desktopModule<typeof import("node:path")>("node:path");
  const records:LogStamp[]=[];
  for(const [host,folders]of Object.entries(roots)){
    const info=hosts.find(h=>h.id===host);
    if(info?.enabled===false)continue;
    for(const dir of new Set(folders)){
      const meta=await fs.lstat(dir).catch(()=>undefined);
      if(!meta?.isDirectory())continue;
      const names=await fs.readdir(dir,{withFileTypes:true}).catch(()=>[]);
      for(const f of names){
        if(!f.isFile()||!/^mcp-server-.+\.log$/i.test(f.name))continue;
        const props=await fs.lstat(path.join(dir,f.name)).catch(()=>undefined);
        if(props?.isFile())records.push({host,name:f.name,mtime:Math.floor(props.mtimeMs),size:props.size,
          running:info?.process?.count?true:info?.status==="offline"?false:undefined});
      }
    }
  }
  return records;
}
export function groupHosts(hosts:readonly HostSnapshot[],peers:readonly Peer[]):HostSnapshot[]{
  const list=hosts.slice();
  for(const parent of new Set(peers.map(p=>p.parent))){
    const i=list.findIndex(h=>h.id===parent);
    if(i>=0&&(list[i].detected||!list[i].enabled))continue;
    if(parent==="obsidian"||!["grok","chatgpt","claude"].includes(parent))continue;
    const rows=peers.filter(p=>p.parent===parent);
    const label:HostSnapshot={id:parent,name:productName(parent),role:"brain",enabled:true,detected:true,
      evidence:["channel"],icon:"",directory:"",startedAt:0,
      status:rows.some(r=>r.state==="connected"||r.recent)?"connected":"offline"};
    if(i<0)list.push(label);else list[i]=label;
  }
  return list;
}

export class BrainPeers{
  view=empty();
  revision=0;
  private stopped=false;
  private scanId=0;
  private sequence=0;
  private files:LogStamp[]=[];
  private plugins:Peer[]=[];
  private knownVersion=-1;
  private hostKey="";
  constructor(private app:App,private ledger:EvidenceLedger,private hosts:()=>readonly HostSnapshot[],
    private wake:()=>void){}
  async pluginsChanged(){
    if(this.stopped)return;
    const generation=++this.scanId;
    const next=await vaultPlugins(this.app);
    if(this.stopped||generation!==this.scanId)return;
    this.plugins=next;this.refresh(true);
  }
  async logsChanged(roots?:BrainDirs){
    if(this.stopped)return;
    const seq=++this.sequence;
    const logs=roots??brainDirs(desktopModule<typeof import("node:os")>("node:os").homedir(),process.platform,process.env);
    const files=await channelStamps(logs,this.hosts());
    if(this.stopped||seq!==this.sequence||JSON.stringify(files)===JSON.stringify(this.files))return;
    this.files=files;this.refresh(true);
  }
  refresh(force=false,now=Date.now()){
    if(this.stopped)return;
    const disabled=this.hosts().filter(h=>!h.enabled&&h.role==="brain").map(h=>h.id);
    const key=disabled.join("|");
    if(!force&&key===this.hostKey&&this.knownVersion===this.ledger.peersVersion&&
      (!this.view.expires||now<this.view.expires))return;
    const reports=this.ledger.reports();
    const bindings=reports.flatMap(r=>r.peerKind==="mcp"?[r.peer]:r.mcpPeer?[r.mcpPeer]:[]);
    const channels=plan<Peer[]>("trace-channel-files",{entries:this.files,bindings,now});
    const next=plan<PeerView>("trace-peers",{reports,discovered:this.plugins.concat(channels),disabled,now});
    this.knownVersion=this.ledger.peersVersion;this.hostKey=key;
    if(JSON.stringify(next)===JSON.stringify(this.view))return;
    this.view=next;this.revision++;this.wake();
  }
  forHost(host:string){return this.view.peers.filter(child=>child.parent===host)}
  stop(){this.stopped=true;this.view=empty();this.files=[];this.plugins=[]}
}
