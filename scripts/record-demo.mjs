// Records the control room's "Run demo" story from a real Chrome window into a video file.
// Chrome captures its own tab (no screen permission needed) and posts the file to this script.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const OUT = process.argv[2];
const SECONDS = Number(process.argv[3] ?? 165);
// The page to record: the control room (this script starts the story) or /film?auto (the page starts it).
const PAGE = process.argv[4] ?? "/hub";
const FRAME_AT = Number(process.argv[5] ?? 95);
const PORT = 9333;
const SINK = 9444;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let done;
const finished = new Promise((r) => (done = r));
createServer((req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "*");
  if (req.method !== "POST") return res.end("ok");
  const parts = [];
  req.on("data", (d) => parts.push(d));
  req.on("end", () => {
    const body = Buffer.concat(parts);
    const name = OUT + (req.url.includes("webm") ? ".webm" : ".mp4");
    writeFileSync(name, body);
    res.end("saved");
    done({ name, bytes: body.length });
  });
}).listen(SINK);

const profile = mkdtempSync(path.join(tmpdir(), "sylo-rec-"));
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
  `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, "--no-first-run", "--no-default-browser-check",
  "--auto-accept-this-tab-capture", "--autoplay-policy=no-user-gesture-required", // Without a window Chrome can be 1920x1080 on any screen, and shows no "sharing this tab" bar.
  ...(process.env.SHOW ? ["--window-size=1600,940", "--window-position=0,0"] : ["--headless=new", "--window-size=1920,1223", "--hide-scrollbars"]),
  "--force-device-scale-factor=1", `http://localhost:3000${PAGE}`,
], { stdio: "ignore" });

let target;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(500);
  try {
    const list = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
    target = list.find((t) => t.type === "page" && t.url.includes(PAGE.split("?")[0]));
  } catch {}
}
if (!target) { console.log("Chrome did not open the page"); chrome.kill(); process.exit(1); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); } };
const send = (method, params = {}) => new Promise((r) => { const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const run = async (expression) => {
  const out = await send("Runtime.evaluate", { expression, awaitPromise: true, userGesture: true, returnByValue: true });
  if (out.result?.exceptionDetails) return JSON.stringify(out.result.exceptionDetails.exception?.description ?? out.result.exceptionDetails);
  return out.result?.result?.value ?? JSON.stringify(out.result?.exceptionDetails ?? out.error ?? null);
};

await sleep(5000);
await send("Page.bringToFront");
await send("Emulation.setFocusEmulationEnabled", { enabled: true });

await sleep(500);
console.log("start:", await run(`(async () => {
  const post = (u, b) => fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  if (${JSON.stringify(PAGE)} === "/hub") await post("/api/sim", { action: "reset" });
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false, preferCurrentTab: true });
  const type = MediaRecorder.isTypeSupported("video/mp4;codecs=avc1.640028") ? "video/mp4;codecs=avc1.640028" : "video/webm;codecs=vp9";
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6000000 });
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    await fetch("http://127.0.0.1:${SINK}/" + (type.includes("webm") ? "webm" : "mp4"), { method: "POST", body: new Blob(parts, { type }) });
  };
  window.__rec = rec;
  // Let the picture settle to its final size before the first frame is taken.
  await new Promise((r) => setTimeout(r, 2500));
  rec.start(1000);
  await new Promise((r) => setTimeout(r, ${JSON.stringify(PAGE)} === "/hub" ? 2500 : 800));
  if (${JSON.stringify(PAGE)} === "/hub") await post("/api/demo", { action: "start" });
  else document.querySelector("button")?.click();
  return type;
})()`));

await sleep(Math.min(SECONDS, FRAME_AT) * 1000);
const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 60 });
if (shot.result?.data) writeFileSync(OUT + "-frame.jpg", Buffer.from(shot.result.data, "base64"));
await sleep(Math.max(0, SECONDS - FRAME_AT) * 1000);
console.log("stop:", await run(`(window.__rec.stop(), "stopping")`));
const saved = await Promise.race([finished, sleep(30000).then(() => null)]);
console.log("saved:", JSON.stringify(saved));
await run(`fetch("/api/sim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reset" }) }).then(() => "reset")`);
chrome.kill();
process.exit(saved ? 0 : 2);
