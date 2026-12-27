// Opens a page in the runner's own Chrome at iPhone size (software WebGL) and prints what the map really does.
import { spawn } from "node:child_process"; import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
const urls = process.argv.slice(2); mkdirSync("shots", { recursive: true });
const chrome = spawn("google-chrome", ["--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${mkdtempSync("/tmp/c")}`, "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run", "--window-size=393,852", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let v; for (let i = 0; i < 40 && !v; i++) { await sleep(500); v = await fetch("http://127.0.0.1:9333/json/version").then((r) => r.json()).catch(() => null); }
console.log(v.Browser);
let n = 0;
for (const spec of urls) {
  const [name, url, scheme] = spec.split("|");
  const t = await fetch("http://127.0.0.1:9333/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  const wait = {}; const log = (...x) => console.log(`[${name}]`, ...x);
  const cmd = (method, params = {}) => new Promise((res) => { wait[++n] = res; ws.send(JSON.stringify({ id: n, method, params })); });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) return wait[m.id]?.(m.result ?? m.error);
    const p = m.params;
    if (m.method === "Runtime.exceptionThrown") log("EXCEPTION", p.exceptionDetails.text, p.exceptionDetails.exception?.description?.slice(0, 600));
    if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(p.type)) log(p.type, p.args.map((a) => a.value ?? a.description).join(" ").slice(0, 600));
    if (m.method === "Log.entryAdded" && p.entry.level !== "info") log("log", p.entry.level, p.entry.text.slice(0, 300), p.entry.url ?? "");
    if (m.method === "Network.responseReceived" && p.response.status >= 400) log("HTTP", p.response.status, p.response.url);
    if (m.method === "Network.loadingFailed" && !p.canceled) log("NETFAIL", p.errorText, p.type); };
  for (const d of ["Runtime", "Log", "Network", "Page"]) await cmd(d + ".enable");
  await cmd("Emulation.setDeviceMetricsOverride", { width: 393, height: 852, deviceScaleFactor: 2, mobile: true });
  await cmd("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  if (scheme) await cmd("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
  const ev = async (expression) => { const r = await cmd("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); return r.result?.value ?? r.exceptionDetails?.exception?.description; };
  const shot = async (s) => writeFileSync(`shots/${name}-${s}.jpg`, Buffer.from((await cmd("Page.captureScreenshot", { format: "jpeg", quality: 60 })).data, "base64"));
  const probe = `(()=>{const R=e=>{if(!e)return null;const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round).join(",")};
   const pins=[...document.querySelectorAll(".pin")],inV=pins.filter(p=>{const r=p.getBoundingClientRect();return r.width&&r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight});
   const mid=inV.find(p=>{const r=p.getBoundingClientRect();return r.y>150&&r.y<450}),mr=mid?.getBoundingClientRect(),hit=mid&&document.elementFromPoint(mr.x+mr.width/2,mr.y+mr.height/2);
   return JSON.stringify({vp:innerWidth+"x"+innerHeight,map:R(document.querySelector("#map")),canvas:R(document.querySelector(".maplibregl-canvas")),far:document.querySelector("#map")?.className,pins:pins.length,inView:inV.length,
   first:pins.slice(0,3).concat(mid??[]).map(p=>{const c=getComputedStyle(p),q=p.firstElementChild,d=q&&getComputedStyle(q);return [R(p),c.position,c.transform,c.opacity,c.visibility,"|",R(q),d?.position,d?.display,d?.opacity,d?.visibility,d?.backgroundColor,q?.textContent].join(" ")}),hit:hit&&hit.outerHTML.slice(0,120)},null,1)})()`;
  await cmd("Page.navigate", { url }); await sleep(18000);
  log(await ev(probe)); await shot("1");
  const touch = (type, pts) => cmd("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await touch("touchStart", [[200, 250]]); for (let i = 1; i <= 10; i++) { await touch("touchMove", [[200 - i * 10, 250 + i * 6]]); await sleep(30); } await sleep(200); await touch("touchEnd", []); await sleep(3000);
  log("after drag", await ev(probe)); await shot("2drag");
  await touch("touchStart", [[180, 280], [220, 280]]); for (let i = 1; i <= 15; i++) { await touch("touchMove", [[180 - i * 8, 280], [220 + i * 8, 280]]); await sleep(30); } await touch("touchEnd", []); await sleep(6000);
  log("after pinch", await ev(probe)); await shot("3zoom");
  const p = JSON.parse(await ev(`JSON.stringify((()=>{const p=[...document.querySelectorAll(".pin")].find(p=>{const r=p.getBoundingClientRect();return r.y>150&&r.y<450&&r.x>20&&r.right<370&&p.contains(document.elementFromPoint(r.x+r.width/2,r.y+12))});if(!p)return null;const r=p.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+12,id:p.dataset.id}})())`));
  if (p) { await touch("touchStart", [[p.x, p.y]]); await sleep(60); await touch("touchEnd", []); await sleep(3500); log("tapped", p.id, "->", await ev("location.search+' | '+(document.querySelector('h1')?.textContent??'')")); await shot("4tap"); } else log("no pin to tap");
  ws.close();
}
chrome.kill();
