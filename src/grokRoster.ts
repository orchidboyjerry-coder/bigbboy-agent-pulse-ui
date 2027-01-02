import {desktopModule} from "./desktop";
import {byteBuffer, kernel} from "./pulseKernel";

const fs = () => desktopModule<typeof import("node:fs")>("node:fs").promises;
const paths = () => desktopModule<typeof import("node:path")>("node:path");
const store = "sand-client-persistence";
const mount = "desktop-mount.json";

export function grokDataPath(platform: string, home: string, roaming: string, config?: string): string {
  const path = paths();
  const base = platform === "win32" ? roaming : platform === "darwin"
    ? path.join(home, "Library", "Application Support") : config || path.join(home, ".config");
  return path.join(base, "Grok Bot");
}

export async function isGrokData(dir: string): Promise<boolean> {
  if (!dir) return false;
  const marker = async (file: string, folder = false) => {
    try {
      const item = await fs().lstat(paths().join(dir, file));
      return folder ? item.isDirectory() : item.isFile();
    } catch { return false; }
  };
  return await marker(".grokbot-user-data-v1") || (await marker(mount) && await marker(store, true));
}

// Long keys have a JSON string on line one. Read only the key of other
// entries. Never load conversation, journal or draft payloads.
async function readRosterFile(file: string, active: () => boolean): Promise<{group:string;type:"roster"|"automations";bytes:Buffer}|undefined> {
  const fh = await fs().open(file, "r");
  const key = Buffer.alloc(1024);
  try {
    const stat = await fh.stat();
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) return;
    for (let i = 0; i < key.length && active(); i++) {
      if (!(await fh.read(key, i, 1, i)).bytesRead) return;
      if (key[i] !== 10) continue;
      const capture = /^"sand\.client\.slice\.account\.([^"\\\s]+)\.(roster\.last-roster|automations\.[^"\\\s]+)"\r?$/.exec(key.toString("utf8",0,i));
      if (!capture) return;
      const size = stat.size - i - 1;
      if (size <= 0) return;
      const bytes = Buffer.alloc(size);
      if ((await fh.read(bytes, 0, size, i + 1)).bytesRead === size) {
        return {group:capture[1],type:capture[2]==="roster.last-roster"?"roster":"automations",bytes};
      }
      bytes.fill(0);
      return;
    }
  } finally { key.fill(0); await fh.close(); }
}

export type RosterRole={name:string;source?:string;unread:number|null;active:number|null};
export interface GrokProfile {
  roles:RosterRole[];
  groups:(RosterRole&{members:string[];membersCount:number})[];
  automationCount:number|null;
  runs:{at:number;state:string;key:string;role:string}[];
}

function select(current: Buffer, data: Buffer, auto?:Buffer): GrokProfile | null {
  const wasm = kernel(), end=current.length+data.length,total=end+(auto?.length??0);
  const input = byteBuffer(total);
  input.set(current);
  input.set(data,current.length);
  if(auto) input.set(auto,end);
  const size = wasm.grok_profile(current.length,end,total);
  if (!size) return null;
  const result = new Uint8Array(wasm.memory.buffer, wasm.result(), size);
  try { return JSON.parse(new TextDecoder().decode(result)) as GrokProfile|null; }
  finally { result.fill(0); }
}

export async function currentGrokProfile(dir:string,active:()=>boolean):Promise<GrokProfile|null>{
  const disk=fs(),path=paths(),folder=path.join(dir,store),mounted=path.join(dir,mount);
  const blocks:NonNullable<Awaited<ReturnType<typeof readRosterFile>>>[]=[];
  let current:Buffer|undefined;
  try{
    const mark=await disk.lstat(mounted);
    if(!mark.isFile()||mark.size>512*1024||!(await disk.lstat(folder)).isDirectory())return null;
    const entries=(await disk.readdir(folder,{withFileTypes:true})).filter(e=>e.isFile()&&/^[a-z2-7]{52}\.kblob$/.test(e.name));
    if(!active())return null;
    current=await disk.readFile(mounted);
    let size=0;
    for(let i=0;i<entries.length&&active();i+=6){
      const group=await Promise.all(entries.slice(i,i+6).map(e=>readRosterFile(path.join(folder,e.name),active).catch(()=>undefined)));
      for(const b of group)if(b){blocks.push(b);size+=b.bytes.length}
      if(size>16*1024*1024)return null;
    }
    let found:GrokProfile|null=null;
    for(const b of blocks){
      if(b.type!=="roster"||!active())continue;
      const a=blocks.find(x=>x.type==="automations"&&x.group===b.group);
      const profile=select(current,b.bytes,a?.bytes);
      if(!profile)continue;
      if(found)return null;
      found=profile;
    }
    const latest=await disk.lstat(mounted);
    return active()&&latest.mtimeMs===mark.mtimeMs&&latest.size===mark.size?found:null;
  }catch{return null}
  finally{current?.fill(0);for(const b of blocks)b.bytes.fill(0)}
}

export async function currentGrokBots(dir:string,active:()=>boolean):Promise<string[]|null>{
  return (await currentGrokProfile(dir,active))?.roles.map(r=>r.name)??null;
}
