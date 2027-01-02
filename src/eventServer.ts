import type * as http from "http";
import { desktopModule } from "./desktop";
import { plan } from "./pulseKernel";
import type { ConstellationEvent } from "./types";

export interface LocalChannel {
  credential(token:string): string | undefined;
  receive(client:string,route:string,body:Buffer,media:string): number;
  online(port:number):void;
  refused?:(client:string|undefined,route:string,code:number)=>void;
}

export interface EventServerCallbacks {
  audit?: LocalChannel;
  declared?: (value:unknown)=>void;
  checkIn?:(rows:unknown[])=>number;
  getAuthToken: () => string;
  onEvent: (event: ConstellationEvent) => void;
  onStatusChange?: () => void;
}

function authorized(headers: http.IncomingHttpHeaders, token: string): boolean {
  if (!token) return false;
  const legacy = headers["x-pulse-token"];
  const bearer = headers.authorization;
  if (legacy !== undefined && bearer !== undefined) return false;
  const supplied = bearer !== undefined ? /^Bearer +(.+)$/i.exec(bearer)?.[1] : legacy;
  if (!supplied || typeof supplied !== "string") return false;
  const expected = Buffer.from(token), received = Buffer.from(supplied);
  return expected.length === received.length && desktopModule<typeof import("crypto")>("crypto").timingSafeEqual(expected, received);
}

// The transport owns no vault or settings. Rust validates a complete batch
// before a display event can reach the observer.
export class ConstellationEventServer {
  private server?: http.Server;
  private pending?: (ok: boolean) => void;
  private boundPort = 0;
  private lastError = "";
  private lastPacketAt = 0;

  constructor(private callbacks: EventServerCallbacks) {}

  public start(port: number, settled?: (ok: boolean) => void): void {
    this.stop();
    this.pending = settled;
    if (!Number.isInteger(port) || port < 0 || port > 65535 || (!this.callbacks.getAuthToken().trim() && !this.callbacks.audit)) {
      this.settle("INVALID_CONFIGURATION");
      return;
    }
    const server = desktopModule<typeof import("http")>("http").createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
      if (this.server !== server) return res.destroy();
      this.receive(server, req, res);
    });
    this.server = server;
    server.on("error", (error: NodeJS.ErrnoException) => {
      if (this.server !== server) return;
      this.shutdown();
      this.settle(error.code || "LISTEN_FAILED");
    });
    server.listen(port, "127.0.0.1", () => {
      if (this.server !== server) return server.close();
      const addr = server.address();
      this.boundPort = addr && typeof addr !== "string" ? addr.port : 0;
      this.settle(this.boundPort ? "" : "LISTEN_FAILED");
    });
  }

  private settle(error: string) {
    const pending = this.pending;
    this.pending = undefined;
    this.lastError = error;
    this.callbacks.onStatusChange?.();
    if(!error)this.callbacks.audit?.online(this.boundPort);
    pending?.(!error);
  }

  private receive(server: http.Server, req: http.IncomingMessage, res: http.ServerResponse) {
    let proved:string|undefined;
    const reply = (status: number, accepted = 0) => {
      if (res.writableEnded || res.destroyed) return;
      if(status>=400&&req.method==="POST"&&["/event","/check-in","/audit/mcp","/audit/rest"].includes(req.url??"")){
        try{this.callbacks.audit?.refused?.(proved,req.url!,status)}catch{}
      }
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      if (status !== 200) res.setHeader("Connection", "close");
      res.statusCode = status;
      res.end(JSON.stringify(status === 200 ? { ok: true, accepted } : { ok: false }));
    };
    const media = req.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase() || "";
    const audit=this.callbacks.audit;
    const route=req.url||"";
    const checkIn=route==="/check-in"&&!!(audit||this.callbacks.checkIn);
    const reserved=!!audit&&["/audit/mcp","/audit/rest","/v1/logs","/v1/metrics","/v1/traces"].includes(route);
    const telemetry=reserved&&route.startsWith("/v1/");
    const [code, maxBytes, jsonl] = plan<[number, number, boolean]>("route", [
      req.method, reserved||checkIn||route==="/event"?"/event":"", req.headers.origin !== undefined,
      telemetry&&media==="application/x-protobuf"?"application/json":media
    ]);
    if (code !== 200) return reply(code);
    if(checkIn&&media!=="application/json")return reply(415);
    const limit=telemetry?2*1024*1024:maxBytes;
    const identify=()=>{
      if(!audit || req.headers["x-pulse-token"]!==undefined)return;
      const supplied=/^Bearer +([a-f0-9]{64})$/i.exec(req.headers.authorization||"")?.[1];
      return supplied?audit.credential(supplied):undefined;
    };
    const channel=identify();proved=channel;
    const valid = () => channel ? identify()===channel :
      !reserved&&authorized(req.headers, this.callbacks.getAuthToken().trim());
    if (!valid()) return reply(401);
    if (Number(req.headers["content-length"]) > limit) return reply(413);

    let size = 0;
    const chunks: Buffer[] = [];
    req.on("error", () => res.destroy());
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        return reply(413);
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (res.writableEnded || res.destroyed || size > limit || this.server !== server) return;
      if (!valid()) return reply(401);
      if(audit&&channel){
        const input=Buffer.concat(chunks,size);
        try{
          const count=audit.receive(channel,route,input,media);
          if(count<0)return reply(count===-2?403:400);
          this.lastPacketAt=Date.now();
          if(telemetry){
            res.setHeader("Content-Type",media);
            res.end(media==="application/x-protobuf"?Buffer.alloc(0):"{}");
          }else reply(200,count);
        }catch{reply(400)}
        finally{input.fill(0);for(const c of chunks)c.fill(0)}
        return;
      }
      if(checkIn){
        if(!this.callbacks.checkIn)return reply(403);
        const input=Buffer.concat(chunks,size);
        try{
          const packet=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(input));
          const count=this.callbacks.checkIn(Array.isArray(packet)?packet:[packet]);
          if(count<0)return reply(400);
          this.lastPacketAt=Date.now();this.callbacks.onStatusChange?.();reply(200,count);
        }catch{reply(400)}
        finally{input.fill(0);for(const chunk of chunks)chunk.fill(0)}
        return;
      }
      let events: ConstellationEvent[] | null;
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size));
        events = plan<ConstellationEvent[] | null>("ingest", [jsonl, text]);
        if(events?.length&&this.callbacks.declared){
          const packet=jsonl?text.split(/\r?\n/).filter(s=>s.trim()).map(line=>JSON.parse(line)):JSON.parse(text);
          for(const row of Array.isArray(packet)?packet:[packet])this.callbacks.declared(row);
        }
      } catch {
        return reply(400);
      }
      if (!events?.length) return reply(400);
      try {
        for (const event of events) {
          if (this.server !== server) return;
          this.callbacks.onEvent(event);
        }
        this.lastPacketAt = Date.now();
        reply(200, events.length);
      } catch {
        reply(500);
      }
    });
  }

  private shutdown(): void {
    const server = this.server;
    this.server = undefined;
    this.boundPort = 0;
    this.lastPacketAt = 0;
    if (server) {
      server.close();
      server.closeAllConnections?.();
    }
  }

  public stop(): void {
    const pending = this.pending;
    this.pending = undefined;
    this.shutdown();
    this.lastError = "";
    pending?.(false);
  }

  public isListening(): boolean { return !!this.boundPort && !!this.server?.listening; }
  public getBoundPort(): number { return this.boundPort; }
  public getLastError(): string { return this.lastError; }
  public getLastPacketAt(): number { return this.lastPacketAt; }
}
