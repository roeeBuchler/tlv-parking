// The live site in WebKit (Safari's engine) and Chromium at iPhone size, through the flows a phone user does.
import { webkit, chromium, devices } from "playwright"; import { mkdirSync, readFileSync } from "node:fs";
mkdirSync("shots", { recursive: true });
const [engine, name, url, scheme] = process.argv.slice(2);
const b = await (engine === "webkit" ? webkit.launch() : chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }));
const c = await b.newContext({ ...devices["iPhone 15 Pro"], colorScheme: scheme || "light", geolocation: { latitude: 32.0725, longitude: 34.7795 }, permissions: engine === "webkit" ? ["geolocation"] : ["geolocation"] });
const p = await c.newPage(); const log = (...x) => console.log(`[${engine} ${name}]`, ...x), t0 = Date.now();
p.on("console", (m) => ["error", "warning"].includes(m.type()) && log("console", m.type(), m.text().slice(0, 300)));
p.on("pageerror", (e) => log("PAGEERROR", e.message.slice(0, 400))); p.on("crash", () => log("CRASH"));
p.on("requestfailed", (r) => log("NETFAIL", r.url().slice(0, 140), r.failure()?.errorText)); p.on("response", (r) => r.status() >= 400 && log("HTTP", r.status(), r.url().slice(0, 140)));
let k = 0; const shot = async (s) => { const f = `shots/${engine}-${name}-${++k}${s}.jpg`; await p.screenshot({ path: f, type: "jpeg", quality: 45, scale: "css" }); console.log("SHOT", f, readFileSync(f).toString("base64")); };
const probe = async (s) => log(s, `${((Date.now() - t0) / 1000).toFixed(0)}s`, await p.evaluate(() => { const v = [...document.querySelectorAll(".pin")].filter((e) => { const r = e.getBoundingClientRect(); return r.right > 0 && r.bottom > 0 && r.x < innerWidth && r.y < innerHeight; }); const cv = document.querySelector(".maplibregl-canvas");
  return JSON.stringify({ gl: cv && !cv.getContext("webgl2")?.isContextLost(), pins: document.querySelectorAll(".pin").length, inView: v.length, far: document.querySelector("#map").classList.contains("far"), h1: document.querySelector("h1")?.textContent, url: location.search, sheet: Math.round(document.querySelector("#sheet")?.getBoundingClientRect().height ?? 0), log: window.LOG }); }));
await p.goto(url, { waitUntil: "load" }); await p.waitForTimeout(12000); await probe("start"); await shot("start");
if (!name.startsWith("t")) {
  const tapDot = async (what) => { const q = await p.evaluate(() => { const e = [...document.querySelectorAll(".pin")].find((e) => { const r = e.getBoundingClientRect(); return r.x > 30 && r.right < 360 && r.y > 160 && r.y < 330 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, e.dataset.id]; }); if (!q) return log(what, "no pin there"); await p.touchscreen.tap(q[0], q[1]); await p.waitForTimeout(3500); await probe(`${what} tapped ${q[2]} ->`); };
  await tapDot("dot"); await shot("dot");
  await p.locator("#close").tap().catch((e) => log("close", e.message.slice(0, 100))); await p.waitForTimeout(1500);
  await p.fill("#q", "הבימה"); await p.press("#q", "Enter"); await p.waitForTimeout(7000); await probe("search"); await shot("search");
  await tapDot("price"); await shot("price");
  await p.locator("#close").tap().catch((e) => log("close", e.message.slice(0, 100))); await p.waitForTimeout(1000);
  await p.locator("#loc").tap().catch((e) => log("loc", e.message.slice(0, 100))); await p.waitForTimeout(6000); await probe("location"); await shot("loc");
}
await b.close();
