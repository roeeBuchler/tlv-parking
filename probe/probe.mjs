// compare what the site would show with the operators' own lot pages
import { setTimeout as sleep } from "node:timers/promises";
import { readFileSync } from "node:fs";
import { readLive, fresh, centralParkLive } from "../src/live.ts";
import { liveFor, lots } from "../src/search.ts";
import { UA } from "../src/places.ts";
const now = fresh(Object.assign({}, ...Object.values(await readLive())));
const n = {}; for (const l of lots) { const s = liveFor(l, now); if (s) { n[l.operator] ??= {}; n[l.operator][s.status] = (n[l.operator][s.status] ?? 0) + 1; } }
console.log("on the site:", JSON.stringify(n));
const page = async (u) => (await fetch(u, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) })).text();
for (const id of ["ahuzot-3", "ahuzot-19", "ahuzot-45", "ahuzot-126", "ahuzot-42", "ahuzot-99"]) {
  const l = lots.find((x) => x.id === id), h = await page(l.source_url), i = h.indexOf("tfusa.png");
  console.log(l.name, "| site:", JSON.stringify(liveFor(l, now)), "| ahuzot page:", h.slice(i, i + 700).match(/ParkingIcons\/(?!tfusa)(\w+)\.png/)?.[1], h.slice(i, i + 700).match(/\d\d\/\d\d\/\d{4} \d\d:\d\d/)?.[0]);
  await sleep(1000);
}
for (const id of [24, 26, 49, 83, 47]) {
  const l = lots.find((x) => x.id === `centralpark-${id}`), h = await page(l.source_url);
  console.log(l.name, "| site:", JSON.stringify(liveFor(l, now)), "of", l.spaces, "| own page:", h.match(/parkingLotDynamicInfo\\":\{.{0,120}?freeParkingNumber\\":(-?\d+|null)/)?.[1]);
  await sleep(1000);
}
const big = await page("https://centralpark.co.il/he/parking"), t = process.cpuUsage(); for (let i = 0; i < 20; i++) centralParkLive(big, { "centralpark-6": 1 }, ""); console.log("parse CPU ms each:", process.cpuUsage(t).user / 20000);
