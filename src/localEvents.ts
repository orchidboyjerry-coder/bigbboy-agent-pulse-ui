import type { ConstellationEvent } from "./types";
import { ConstellationEventServer } from "./eventServer";

/** A single opt-in extension. No Obsidian app, vault, model or file adapter. */
export class LocalEvents {
  private endpoint?: ConstellationEventServer;
  constructor(
    private token: () => string,
    private receive: (ev: ConstellationEvent) => void,
    private changed: () => void,
    private declared?: (value:unknown)=>void,
    private checkIn?: (rows:unknown[])=>number,
  ) {}

  configure(enabled: boolean, port: number, audit?:import("./eventServer").LocalChannel): void {
    this.stop();
    if (!enabled&&!audit) return;
    const server = new ConstellationEventServer({
      getAuthToken: ()=>enabled?this.token():"",
      audit,declared:this.declared,checkIn:this.checkIn,
      onEvent: event => { if (this.endpoint === server) this.receive(event); },
      onStatusChange: () => { if (this.endpoint === server) this.changed(); },
    });
    this.endpoint = server;
    server.start(port,ok=>{
      // Only the automatic independent channels may take an ephemeral
      // port. Preserve an existing explicitly configured webhook address.
      if(!ok&&audit&&!enabled&&port&&this.endpoint===server)server.start(0);
    });
  }

  status() {
    const s = this.endpoint;
    return {
      listening: s?.isListening() ?? false,
      port: s?.getBoundPort() ?? 0,
      lastPacketAt: s?.getLastPacketAt() ?? 0,
      error: s?.getLastError() ?? "",
    };
  }

  stop() {
    const server = this.endpoint;
    this.endpoint = undefined;
    server?.stop();
  }
}
