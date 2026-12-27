import { setTimeout as sleep } from "node:timers/promises";
const UA = "tlv-parking-bot/1.0 (+https://github.com/roeeBuchler/tlv-parking)";
const get = async (u) => { try { const r = await fetch(u, { headers: { "user-agent": UA, origin: "https://tlv-parking.roee-agents.workers.dev" }, signal: AbortSignal.timeout(30000) }); return { s: r.status, h: r.headers, t: await r.text() }; } catch (e) { return { s: 0, h: new Headers(), t: String(e.cause ?? e) }; } };
console.log("now", new Date().toISOString());
for (const u of ["https://api.tel-aviv.gov.il/parking/StationsStatus", "https://api.tel-aviv.gov.il/parking/stations"]) {
  const r = await get(u);
  console.log("==", u, r.s, "cors:", r.h.get("access-control-allow-origin"), "server:", r.h.get("server"), "cache:", r.h.get("cache-control"), r.t.length);
  console.log(r.t.slice(0, 1200));
  if (u.includes("Status")) try { const j = JSON.parse(r.t), c = {}; for (const x of j) c[x.InformationToShow] = (c[x.InformationToShow] ?? 0) + 1; console.log(j.length, JSON.stringify(c)); console.log(j.map((x) => [x.AhuzotCode, x.Name, x.InformationToShow, x.LastUpdateFromDambach].join("|")).join("\n")); } catch (e) { console.log("not json", String(e)); }
}
const flight = (h) => [...h.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)].map((m) => JSON.parse(`"${m[1]}"`)).join("");
const show = (n, f) => { for (const m of f.matchAll(/.{0,120}(avail|free|vacan|occup|spots|spaces|isFull)[^,]{0,60}/gi)) { if (m.index > 0) console.log(n, "…", m[0].slice(0, 220)); } };
const list = await get("https://centralpark.co.il/he/parking");
const lf = flight(list.t);
console.log("== CP list", list.s, list.t.length, lf.length, "cache:", list.h.get("cache-control"), list.h.get("x-nextjs-cache"), list.h.get("x-vercel-cache"), list.h.get("age"));
const i = lf.indexOf('"parkingLots":['); console.log("first lots:", lf.slice(i, i + 1800));
for (const id of [26, 6, 46]) {
  await sleep(1500);
  const r = await get(`https://centralpark.co.il/he/parking/${id}`), f = flight(r.t), k = f.indexOf('{"parkingLotDynamicInfo"');
  console.log("== CP lot", id, r.s, r.t.length, "cache:", r.h.get("cache-control"), r.h.get("x-nextjs-cache"), r.h.get("x-vercel-cache"), r.h.get("age"));
  console.log("text:", r.t.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ").match(/.{0,40}חניות פנויות.{0,40}/)?.[0]);
  console.log(f.slice(k, k + 900)); show(id, f.slice(k, k + 60000));
}
