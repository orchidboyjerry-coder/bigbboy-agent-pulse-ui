import {plan} from "./pulseKernel";
import { desktopModule } from "./desktop";
import type { HostSnapshot } from "./hostModel";
import { EvidenceLedger,TraceData } from "./evidenceLedger";

const fs=()=>desktopModule<typeof import("node:fs")>("node:fs").promises;
const path=()=>desktopModule<typeof import("node:path")>("node:path");
const home=()=>desktopModule<typeof import("node:os")>("node:os").homedir();
export function handBase(id:string,profile=home(),env:NodeJS.ProcessEnv=process.env) {
  const p=path();
  switch(id){
    case "codex":return env.CODEX_HOME||p.join(profile,".codex");
    case "claude-code":return env.CLAUDE_CONFIG_DIR||p.join(profile,".claude");
    case "cursor":return p.join(profile,".cursor");
    case "gemini-cli":return p.join(env.GEMINI_CLI_HOME||profile,".gemini");
    case "grok":return p.join(profile,".grokbot");
    case "claude":return process.platform==="darwin"?p.join(profile,"Library","Application Support","Claude"):
      p.join(env.APPDATA||env.XDG_CONFIG_HOME||p.join(profile,".config"),"Claude");
    default:return "";
  }
}
export type Inventory={skills:string[];plugins:string[];last?:number;errors?:number};
interface Offset {pos:number;identity:string;hash?:string}
const safeName=(name:string)=>/^[a-z0-9_\-.@]{1,90}$/i.test(name)&&!/token|password|credential|secret|private-key|^sk-/i.test(name);
async function readNames(dir:string,kind:"skills"|"plugins"){
  const list:string[]=[];
  try{
    if(!(await fs().lstat(dir)).isDirectory())return list;
    const entries=await fs().readdir(dir,{withFileTypes:true});
    for(const entry of entries.slice(0,512)){
      if(!entry.isDirectory()||!safeName(entry.name))continue;
      const files=kind==="skills"?["SKILL.md"]:["plugin.json","manifest.json",".claude-plugin/plugin.json",".codex-plugin/plugin.json","gemini-extension.json"];
      for(const sub of files){
        const f=await fs().lstat(path().join(dir,entry.name,sub)).catch(()=>undefined);
        if(f?.isFile()){list.push(entry.name);break}
      }
    }
  }catch{/* Missing catalogues are not an error. */}
  return list;
}

/** Incremental non-conversation inputs. Never open a browser store, message,
 * login file, credentials database, or the contents of a skill. */
export class HostSensors {
  readonly inventory=new Map<string,Inventory>();
  private scans=new Map<string,number>();
  private cursor=new Map<string,Offset>();
  private stopped=false;
  private reading=false;
  private previous=new Map<string,boolean>();
  private last=0;
  private goalCheck=0;
  private goalStamp="";
  private sessions=new Set<string>();
  // Resolve only the visible coding sessions. No database, transcript or
  // credential is opened to obtain a title, and nothing is written back.
  async titles(host:HostSnapshot|undefined,sessions:string[]):Promise<Record<string,string>>{
    if(this.stopped||!sessions.length||!host?.enabled||!host.detected||host.id!=="codex")return {};
    const root=handBase("codex"),folder=path().join(root,"sessions");
    if(path().resolve(host.directory)!==path().resolve(folder))return {};
    const target=path().join(root,"session_index.jsonl");
    let handle:import("node:fs/promises").FileHandle|undefined;
    let contents:Buffer|undefined;
    try{
      const stat=await fs().lstat(target);
      if(!stat.isFile()||this.stopped)return {};
      handle=await fs().open(target,"r");
      const length=Math.min(stat.size,4*1024*1024);
      contents=Buffer.alloc(length);
      const {bytesRead}=await handle.read(contents,0,length,stat.size-length);
      if(this.stopped||bytesRead!==length)return {};
      const first=length===stat.size?0:contents.indexOf(10)+1;
      return plan<Record<string,string>>("trace-session-index",{text:contents.toString("utf8",first),sessions});
    }catch{return {}}
    finally{contents?.fill(0);await handle?.close().catch(()=>{})}
  }
  noteSession(id?:string){
    if(!id||!/^[a-z0-9-]{8,80}$/i.test(id))return;
    if(!this.sessions.has(id))this.goalStamp="";
    this.sessions.add(id);
    if(this.sessions.size>128)this.sessions.delete(this.sessions.values().next().value!);
  }
  private async goals(folder:string,now:number){
    if(!this.sessions.size||now-this.goalCheck<15000)return;
    this.goalCheck=now;
    // An independent read-only connection, only when the on-disk snapshot
    // is stable. Skip WAL changes rather than checkpointing a host database.
    const f=path().join(folder,"goals_1.sqlite");
    let db:import("node:sqlite").DatabaseSync|undefined;
    try{
      const stat=await fs().lstat(f);
      if(!stat.isFile()||stat.size>8*1024*1024||this.stopped)return;
      const stamp=[stat.ino,stat.mtimeMs,stat.size].join("/");
      if(stamp===this.goalStamp)return;
      const stale=async()=>!!(await fs().stat(f+"-wal").catch(()=>undefined))?.size;
      if(await stale()||this.stopped)return;
      const url=desktopModule<typeof import("node:url")>("node:url").pathToFileURL(f);
      const sql=desktopModule<typeof import("node:sqlite")>("node:sqlite");
      db=new sql.DatabaseSync(url.href+"?mode=ro&immutable=1",{readOnly:true,allowExtension:false});
      const query=db.prepare("SELECT status,updated_at_ms FROM thread_goals WHERE thread_id=? AND updated_at_ms>=? LIMIT 1");
      const found=Array.from(this.sessions,session=>({session,row:query.get(session,now-7*86400000)}));
      db.close();db=undefined;
      if(await stale()||(await fs().lstat(f)).mtimeMs!==stat.mtimeMs||this.stopped)return;
      for(const {session,row} of found)if(row&&typeof row.updated_at_ms==="number"&&typeof row.status==="string"){
        this.ledger.ingest({via:"codex",actor:"codex",session,at:row.updated_at_ms,past:true,seq:session},
          {type:"goal_updated",goal_status:row.status});
      }
      this.goalStamp=stamp;
    }catch{/* Optional API, changed schema, or a busy store. Rely on native events. */}
    finally{try{db?.close()}catch{}}
  }
  constructor(private ledger:EvidenceLedger,private changed:()=>void,private channels?:()=>Promise<void>){}
  async refresh(hosts:readonly HostSnapshot[],force=false){
    const now=Date.now();
    if(this.stopped||this.reading||(!force&&now-this.last<8000))return;
    this.last=now;this.reading=true;
    try{
      if(this.channels)await this.channels().catch(()=>{});
      for(const row of hosts){
        if(this.stopped)return;
        if(row.status==="searching")continue;
        const id=row.id,root=handBase(id);
        if(!row.detected||!row.enabled){
          if(this.inventory.delete(id)){this.cursor.delete(id);this.scans.delete(id);this.ledger.release(id)}
          continue;
        }
        const inv=this.inventory.get(id)??{skills:[],plugins:[]};
        this.inventory.set(id,inv);
        const running=!!row.process?.count;
        if(this.previous.get(id)!==running){
          if(running||this.previous.has(id))this.ledger.ingest({actor:id,via:"inventory"},{op:"activity",phase:running?"started":"stopped",status:"success"});
          this.previous.set(id,running);
        }
        if(root&&now-(this.scans.get(id)||0)>300000){
          this.scans.set(id,now);
          const folders=[path().join(root,"skills")];
          if(id==="codex")folders.push(path().join(home(),".agents","skills"),path().join(root,"skills",".system"));
          const libs=await Promise.all(folders.map(folder=>readNames(folder,"skills")));
          inv.skills=[...new Set(libs.flat())].sort();
          inv.plugins=await readNames(path().join(root,id==="gemini-cli"?"extensions":"plugins"),"plugins");
          if(id==="codex"){
            const cache=path().join(root,"plugins","cache");
            const groups=await fs().readdir(cache,{withFileTypes:true}).catch(()=>[]);
            for(const group of groups.slice(0,40))if(group.isDirectory()&&safeName(group.name)){
              const dirs=await fs().readdir(path().join(cache,group.name),{withFileTypes:true}).catch(()=>[]);
              for(const dir of dirs.slice(0,180))if(dir.isDirectory()&&safeName(dir.name)){
                const pkg=path().join(cache,group.name,dir.name);
                const versions=await fs().readdir(pkg,{withFileTypes:true}).catch(()=>[]);
                for(const v of versions.filter(v=>v.isDirectory()).slice(-2)){
                  const manifest=await fs().lstat(path().join(pkg,v.name,".codex-plugin","plugin.json")).catch(()=>undefined);
                  if(manifest?.isFile()){inv.plugins.push(dir.name);break}
                }
              }
            }
          }
          inv.plugins=[...new Set(inv.plugins)].sort();
          this.changed();
        }
        if(id==="codex"&&row.evidence.includes("session")&&path().resolve(row.directory)===path().join(root,"sessions")){
          await this.goals(root,now);
        }
        if(id==="grok"&&row.name==="Grok Bot"){
          for(const run of row.profile?.runs??[]){
            if(run.at<=now)this.ledger.ingest({actor:id,via:"inventory",at:run.at,call:run.key},{op:"automation",status:run.state,agent:run.role});
          }
          await this.tail(id,path().join(root,"local-exec-daemon.log"),line=>{
            if(!line.startsWith("{")||!line.includes('"sand.local_exec_daemon.span"'))return;
            const raw=JSON.parse(line) as TraceData;
            if(typeof raw.startEpochMs!=="number"||typeof raw.tool!=="string")return;
            this.ledger.ingest({actor:id,via:"daemon",at:raw.startEpochMs},raw);
            inv.last=raw.startEpochMs;
          });
        }
      }
    }finally{this.reading=false}
  }
  private async tail(id:string,file:string,accept:(line:string)=>void){
    let handle:import("node:fs/promises").FileHandle|undefined;
    try{
      const f=await fs().lstat(file);
      if(!f.isFile()||this.stopped)return;
      const key=[f.dev,f.ino,f.birthtimeMs].join(":"),last=this.cursor.get(id);
      let start=last&&last.identity===key&&last.pos<=f.size?last.pos:Math.max(0,f.size-96*1024);
      if(f.size===start)return;
      handle=await fs().open(file,"r");
      const bytes=Buffer.alloc(Math.min(192*1024,f.size-start));
      const read=await handle.read(bytes,0,bytes.length,start);
      if(this.stopped)return;
      const end=bytes.subarray(0,read.bytesRead).lastIndexOf(10);
      if(end<0){
        if(read.bytesRead>=192*1024)this.cursor.set(id,{pos:start+read.bytesRead,identity:key});
        return;
      }
      for(const line of bytes.toString("utf8",0,end).split(/\r?\n/))try{if(line.length<4096)accept(line)}catch{}
      bytes.fill(0);
      this.cursor.set(id,{pos:start+end+1,identity:key});
    }catch{/* Absent or locked source. No inference. */}finally{await handle?.close().catch(()=>{})}
  }
  stop(){this.stopped=true;this.inventory.clear();this.cursor.clear()}
}
