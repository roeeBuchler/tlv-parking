// Live occupancy, one D1 row per source; searches only read D1, so no visitor waits for a source and no deploy can overwrite
// fresh data. Central Park: a Cloudflare cron (wrangler.jsonc, every 5 min). The city: GitHub Actions only
// (.github/workflows/live.yml), as agreed with the city: AT MOST ONE READ EVERY 10 MINUTES, everything included. So nothing
// else may call cityStatus(): not the Worker, not the weekly build, no retries.
import lotsJson from "../data/lots.json" with { type: "json" };
import { fmtLocal, localNow, MIN } from "./engine.ts";
import { UA } from "./places.ts";

export type Live = { status: string; updated: string; free?: number };
export type LiveMap = Record<string, Live>; // Lot.live_key (city code) or lot id -> now

// an old "free"/"full" is worse than none (it would show as "now" and sway the best pick)
const MAX_AGE = 30 * MIN;
export const STATUS: Record<string, string> = { "פנוי": "free", "מעט": "few", "מלא": "full", "סגור": "closed", "פעיל": "open" };

// The city's public API for its lots (Ahuzot HaHof), refreshed there every minute.
// It replaced GIS layer 970, whose status field has been empty since 2026-12-26.
export const CITY = "https://api.tel-aviv.gov.il/parking/StationsStatus";
export type CityRow = { AhuzotCode: string; Name: string; InformationToShow: string | null; LastUpdateFromDambach: string };
export const cityLive = (rows: CityRow[]): LiveMap => Object.fromEntries(rows
  .map((r) => [r.AhuzotCode, { status: STATUS[r.InformationToShow?.trim() ?? ""] ?? "unknown", updated: (r.LastUpdateFromDambach ?? "").slice(0, 16) }]));

// One request and no retry: a failed read waits for the next slot.
export async function cityStatus(): Promise<CityRow[]> {
  const r = await fetch(CITY, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000) });
  const body = await r.text();
  if (!r.ok) throw new Error(`city parking API: HTTP ${r.status} ${body.slice(0, 200)}`);
  const rows = JSON.parse(body);
  if (!Array.isArray(rows) || !rows.length) throw new Error(`city parking API: no lots in ${body.slice(0, 200)}`);
  return rows;
}

// Central Park: its public list page carries a free-space count for every lot, so all of them cost one request per run.
// Their page is cached for up to 5 minutes, and a lot's own page can show a slightly higher count: call the number approximate.
export const CENTRAL_PARK = "https://centralpark.co.il/he/parking";
// ponytail: hand-set cutoff for "few": 10 spaces or 10% of the lot, whichever is more
export const centralParkLive = (html: string, spaces: Record<string, number | undefined>, updated: string): LiveMap =>
  Object.fromEntries([...html.matchAll(/\\"id\\":(\d+),\\"name\\":\\"[^{}]*?\\"freeParkingNumber\\":(-?\d+)/g)].map(([, id, n]) => {
    const key = `centralpark-${id}`, free = Math.max(0, +n);
    return [key, { status: !free ? "full" : free <= Math.max(10, (spaces[key] ?? 0) * 0.1) ? "few" : "free", updated, free }];
  }).filter(([key]) => (key as string) in spaces));
async function centralPark(): Promise<LiveMap> {
  const get = () => fetch(CENTRAL_PARK, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000) });
  let r = await get();
  // their cache answers with an old copy once and refreshes behind it: ask again for the new one
  if (r.headers.get("x-nextjs-cache") === "STALE") { await r.body?.cancel(); await new Promise((ok) => setTimeout(ok, 5000)); r = await get(); }
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const spaces = Object.fromEntries((lotsJson as { id: string; operator: string; spaces?: number }[]).filter((l) => l.operator === "centralpark").map((l) => [l.id, l.spaces]));
  const out = centralParkLive(await r.text(), spaces, fmtLocal(localNow()));
  if (!Object.keys(out).length) throw new Error("no free-space counts on the page: layout changed?");
  return out;
}

export const SAVE = "INSERT INTO live (source, data) VALUES (?, ?) ON CONFLICT (source) DO UPDATE SET data = excluded.data";
// The Worker's cron. A failed read is logged and keeps the last row, which ages out by MAX_AGE.
export async function refreshLive(db: any) {
  try {
    const data = await centralPark();
    await db.prepare(SAVE).bind("centralpark", JSON.stringify(data)).run();
    console.log(`live: centralpark ${Object.keys(data).length} lots`);
  } catch (e) { console.error("live centralpark:", String(e)); }
}

export const fresh = (all: LiveMap, now = localNow()): LiveMap => {
  const since = fmtLocal(now - MAX_AGE);
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v.updated >= since));
};

// ponytail: per-isolate memory cache (Cache API is a no-op on workers.dev); fine at this traffic
let cache: { at: number; data: LiveMap } | undefined;
export async function live(db?: any): Promise<LiveMap> {
  if (!db) return {};
  if (!cache || Date.now() - cache.at > MIN) try {
    const { results } = await db.prepare("SELECT data FROM live").all();
    cache = { at: Date.now(), data: Object.assign({}, ...results.map((r: { data: string }) => JSON.parse(r.data))) };
  } catch (e) {
    console.error("live read:", String(e)); // live status is a nice-to-have: never fail a search over it
  }
  return fresh(cache?.data ?? {});
}
