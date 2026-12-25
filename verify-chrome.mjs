import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const root = "/workspace/obsidian-agent-constellation";
const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  const filePath = path.join(root, urlPath === "/" ? "preview.html" : urlPath);
  if (!fs.existsSync(filePath)) { res.writeHead(404); res.end("Not found"); return; }
  const ext = path.extname(filePath);
  const ct = ext === ".html" ? "text/html; charset=utf-8" : ext === ".js" ? "application/javascript; charset=utf-8" : ext === ".css" ? "text/css; charset=utf-8" : "application/octet-stream";
  res.writeHead(200, { "Content-Type": ct });
  fs.createReadStream(filePath).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const httpPort = server.address().port;
const cdpPort = 9334;

const chrome = spawn("/usr/bin/google-chrome", [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--window-size=1280,800",
  `--remote-debugging-port=${cdpPort}`,
  `http://127.0.0.1:${httpPort}/preview.html`,
], { stdio: "ignore" });

let wsUrl = "";
for (let i = 0; i < 40; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
    const target = list.find((t) => t.type === "page");
    if (target?.webSocketDebuggerUrl) { wsUrl = target.webSocketDebuggerUrl; break; }
  } catch {}
  await new Promise((r) => setTimeout(r, 150));
}
if (!wsUrl) throw new Error("CDP target not ready");

const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const pending = new Map();
const consoleErrors = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(String(ev.data));
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  } else if (msg.method === "Runtime.exceptionThrown") {
    consoleErrors.push(JSON.stringify(msg.params));
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await new Promise((r) => setTimeout(r, 700));

const evalJson = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: `JSON.stringify((() => { ${expr} })())`, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify({consoleErrors, ex: r.exceptionDetails})); return JSON.parse(r.result.value);
};

// 1. Idle check
const idleCheck = await evalJson(`
  return {
    activeCards: document.querySelectorAll(".t1c-card.is-active").length,
    badge: document.querySelector(".t1c-mode-badge")?.textContent || "",
    status: document.querySelector(".t1c-bottom-status")?.textContent || ""
  };
`);
const idlePng = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(path.join(root, "shots/mvp2-idle.png"), Buffer.from(idlePng.data, "base64"));

// 2. Concurrent 2-Bot live check (E01 emerald + E03 violet simultaneously!)
const concurrentCheck = await evalJson(`
  const api = window.__T1_RENDERER__;
  api.ingestEvent({
    bot_id: "E01",
    stage: "processing",
    input_path: "项目/视觉AgentUI.md",
    process_label: "编译 t1-agent-constellation v0.2.0",
    output_path: "Vault/.obsidian/plugins/t1-agent-constellation/main.js",
    target_notes: ["节点采集预审", "设计笔记", "技术方案"],
    status: "E01 工程执行 · 真实编译运行中",
    progress: 0.72
  });
  api.ingestEvent({
    bot_id: "E03",
    stage: "processing",
    input_path: "知识/Agent记忆.md",
    process_label: "归档 Vault\\\\brain\\\\ 双链索引",
    output_path: "知识/双链索引.md",
    target_notes: ["双链索引", "Agent 记忆"],
    status: "E03 知识图谱 · 实时归档运行中",
    progress: 0.58
  });
  return {
    activeCards: Array.from(document.querySelectorAll(".t1c-card.is-active")).map((e) => e.getAttribute("data-bot-id")),
    badge: document.querySelector(".t1c-mode-badge")?.textContent || "",
    status: document.querySelector(".t1c-bottom-status")?.textContent || ""
  };
`);
await new Promise((r) => setTimeout(r, 500));
const concPng = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(path.join(root, "shots/mvp2-concurrent.png"), Buffer.from(concPng.data, "base64"));

ws.close();
chrome.kill("SIGKILL");
server.close();
console.log(JSON.stringify({ consoleErrors, idleCheck, concurrentCheck }, null, 2));
if (consoleErrors.length || idleCheck.activeCards !== 0 || concurrentCheck.activeCards.length !== 2) process.exit(1);
