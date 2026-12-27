import { setTimeout as sleep } from "node:timers/promises";
const UA = "tlv-parking-bot/1.0 (+https://github.com/roeeBuchler/tlv-parking)";
for (let i = 0; i < 5; i++) {
  const r = await fetch("https://api.tel-aviv.gov.il/parking/StationsStatus", { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch {}
  console.log(new Date().toISOString(), r.status, r.headers.get("retry-after"), r.headers.get("content-type"), Array.isArray(j) ? `array ${j.length} ${j[0].LastUpdateFromDambach}` : t.slice(0, 400));
  await sleep(i < 2 ? 2000 : 12000);
}
