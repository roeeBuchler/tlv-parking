import { setTimeout as sleep } from "node:timers/promises";
const UA = "tlv-parking-bot/1.0 (+https://github.com/roeeBuchler/tlv-parking)";
const get = async (u) => { const r = await fetch(u, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) }); return { s: r.status, h: r.headers, t: await r.text() }; };
const ours = [6,5,24,48,20,46,53,60,45,14,23,9,80,22,26,43,66,15,17,54,12,41,18,10,8,16,11,83,44,49,13,84,47,27,21];
const list = async () => { const r = await get("https://centralpark.co.il/he/parking"), m = {};
  for (const x of r.t.matchAll(/\\"id\\":(\d+),\\"name\\":\\"(?:(?!\\"id\\":\d+,\\"name\\").)*?\\"freeParkingNumber\\":(-?\d+|null)/g)) m[x[1]] = x[2];
  return { at: new Date().toISOString(), c: r.h.get("x-nextjs-cache"), date: r.h.get("date"), m }; };
const city = async () => { const j = JSON.parse((await get("https://api.tel-aviv.gov.il/parking/StationsStatus")).t); return j.find((x) => x.AhuzotCode === "10"); };
console.log("city", JSON.stringify(await city()));
const a = await list(); console.log("list1", a.at, a.c, Object.keys(a.m).length, "ours", ours.filter((i) => i in a.m).length, JSON.stringify(Object.fromEntries(ours.map((i) => [i, a.m[i]]))));
for (const id of [6, 26, 53, 12, 27, 17]) { await sleep(1000); const r = await get(`https://centralpark.co.il/he/parking/${id}`); console.log("lot", id, r.t.match(/parkingLotDynamicInfo\\":\{.{0,120}?freeParkingNumber\\":(-?\d+|null)/)?.[1], "list1", a.m[id]); }
const b = await list(); console.log("list2", b.at, b.c, JSON.stringify(Object.fromEntries([6, 26, 53, 12, 27, 17].map((i) => [i, b.m[i]]))));
await sleep(15000);
const c = await list(); console.log("list3", c.at, c.c, JSON.stringify(Object.fromEntries([6, 26, 53, 12, 27, 17].map((i) => [i, c.m[i]]))));
console.log("city", JSON.stringify(await city()));
