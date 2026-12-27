// Drives Safari in the iPhone simulator over WebDriver: prints what each page reports, and a picture.
import { spawn, execSync } from "node:child_process"; import { writeFileSync } from "node:fs";
const D = "http://127.0.0.1:4455", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
spawn("safaridriver", ["-p", "4455"], { stdio: "inherit" }); await sleep(3000);
const req = async (m, p, b) => { const r = await fetch(D + p, { method: m, headers: { "content-type": "application/json" }, body: b && JSON.stringify(b), signal: AbortSignal.timeout(280000) }); const j = await r.json(); if (j.value?.error) throw new Error(j.value.error + ": " + String(j.value.message).slice(0, 300)); return j.value; };
const base = process.env.BASE, site = "https://tlv-parking.roee-agents.workers.dev/";
const pages = process.argv.slice(2);
const open = () => req("POST", "/session", { capabilities: { alwaysMatch: { browserName: "Safari", platformName: "iOS", "safari:useSimulator": true, "safari:deviceType": "iPhone", ...(process.env.OS && { "safari:platformVersion": process.env.OS }) } } });
let s; for (let i = 0; i < 4 && !s; i++) try { s = await open(); } catch (e) { console.log("session", e.message); await sleep(15000); }
console.log(JSON.stringify(s.capabilities).slice(0, 500));
for (const spec of pages) {
  const [name, path] = spec.split("|"), url = path.startsWith("http") ? path : base + path;
  try {
    const P = `/session/${s.sessionId}`, js = (script) => req("POST", P + "/execute/sync", { script, args: [] });
    await req("POST", P + "/url", { url });
    for (const t of [12, 25]) { await sleep(t * 1000 - (t === 25 ? 12000 : 0)); console.log(`[${name}] ${t}s`, await js(`return JSON.stringify({log:window.LOG, age:Math.round(performance.now()/1000), pins:document.querySelectorAll('.pin').length, vp:innerWidth+'x'+innerHeight+'@'+devicePixelRatio, map:(r=>r&&[r.x,r.y,r.width,r.height].map(Math.round).join())(document.querySelector('#map')?.getBoundingClientRect()), canvas:(c=>c&&c.width+'x'+c.height+' lost='+(c.getContext('webgl2')?.isContextLost()))(document.querySelector('.maplibregl-canvas')), nomap:!!document.querySelector('.nomap')})`)); }
    execSync("xcrun simctl io booted screenshot /tmp/s.png && sips -Z 900 -s format jpeg -s formatOptions 50 /tmp/s.png --out /tmp/s.jpg", { stdio: "ignore" });
    console.log(`SHOT shots/${process.env.TAG}-${name}.jpg ` + execSync("base64 -i /tmp/s.jpg", { maxBuffer: 1e8 }).toString().replace(/\n/g, ""));
  } catch (e) { console.log(`[${name}] FAILED`, e.message); try { s = await open(); } catch (x) { console.log("reopen", x.message); } }
}
process.exit(0);
