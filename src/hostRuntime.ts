import type { App } from "obsidian";
import { HostDiscovery } from "./hostDiscovery";
import type { HostPreferences, HostSnapshot } from "./hostModel";
import type { CodexJellyfishSignal } from "./codexJellyfish";
import type { CodexSessionWatcher } from "./codexWatcher";
import { HandWatcher } from "./handWatcher";
import type { ConstellationSettings } from "./types";

export class HostRuntime {
  private discovery:HostDiscovery;
  private hands = new Map<string, HandWatcher>();
  private rows = new Map<string, HostSnapshot>();
  private startedAt = Date.now();
  private lastScan = 0;
  private lastTick = 0;
  private stopped = false;

  constructor(private app:App, private preferences:()=>ConstellationSettings,
    private codex:CodexSessionWatcher, private emit:(signal:CodexJellyfishSignal)=>void,
    private changed:()=>void, private trace?:import("./evidenceLedger").LogSink) {
    this.discovery = new HostDiscovery(app);
    for(const d of this.discovery.adapters){
      const enabled=preferences().hosts?.[d.id]?.enabled!==false;
      this.rows.set(d.id,{id:d.id,role:d.role,name:d.name,status:enabled?"searching":"disabled",
        enabled,detected:false,icon:"",directory:"",evidence:[],startedAt:this.startedAt});
    }
  }

  list(): readonly HostSnapshot[] { return [...this.rows.values()]; }
  has(id:string) {return this.rows.has(id)}
  watching() {return this.codex.isAvailable() || this.hands.size>0}

  async refresh(force=false):Promise<void> {
    if(this.stopped||(!force&&Date.now()-this.lastScan<15000))return;
    this.lastScan=Date.now();
    const pref:HostPreferences=this.preferences().hosts??{};
    await this.discovery.scan(pref, row=>{
      if(this.stopped)return;
      const old=this.rows.get(row.id);
      if(old?.detected && row.status==="searching" && !row.detected && (old.directory===row.directory || !row.directory && !pref[row.id]?.directory))
        row={...old,status:"searching"};
      if(old?.detected && old.directory===row.directory && row.detected){
        // The install probe arrives before the roster and CPU sample.
        // Keep the current rail during this intermediate same-directory event.
        if(row.status==="searching"&&row.profile===undefined){
          row={...row,profile:old.profile,bots:old.bots,process:old.process};
        }
        row.icon ||= old.icon;
        row.detectedAt=old.detectedAt;
      }
      this.rows.set(row.id,row);
      if(row.role==="hand")this.observe(row);
      this.changed();
    },this.startedAt);
  }

  private observe(row:HostSnapshot) {
    const canRead=row.enabled && row.detected && row.evidence.includes("session");
    if(row.id==="codex"){
      if(canRead)this.codex.configure(true,row.directory,true);
      else if(this.codex.isAvailable())this.codex.stop();
      return;
    }
    const old=this.hands.get(row.id);
    if(!canRead){old?.stop();this.hands.delete(row.id);return;}
    const watcher=old??new HandWatcher(this.app,this.emit,()=>this.preferences().protectedPaths,()=>this.preferences().language,this.trace);
    this.hands.set(row.id,watcher);
    watcher.configure(row.id,row.name,row.directory);
    if(!old)void watcher.tick().catch(()=>{});
  }

  // Reuse the graph's existing sweep. No second timer or background service.
  tick():void{
    if(this.stopped || Date.now()-this.lastTick<1700)return;
    this.lastTick=Date.now();
    if(this.lastTick-this.lastScan>45000)void this.refresh().catch(()=>{});
    if(this.codex.isAvailable())void this.codex.tick().catch(()=>{});
    for(const w of this.hands.values())void w.tick().catch(()=>{});
  }

  stop():void{
    this.stopped=true;
    this.discovery.stop();
    this.codex.stop();
    for(const w of this.hands.values())w.stop();
    this.hands.clear();
    this.rows.clear();
  }
}
