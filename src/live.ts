// Live occupancy. A Cloudflare cron (wrangler.jsonc, every 5 min) reads each source once and stores it in D1; searches only
// read D1, so no visitor waits for a source and no deploy can overwrite fresh data. .github/workflows/live.yml writes the
// same table now and then, as a backup in case a source refuses Cloudflare.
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

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
export async function cityStatus(tries = 3, pause = 12_000): Promise<CityRow[]> {
  const r = await fetch(CITY, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15_000) }).catch((e) => e as Error);
  if (r instanceof Response && r.ok) {
    const rows = await r.json();
    if (Array.isArray(rows)) return rows;
  }
  // it answers a short-lived 500 when called twice within seconds: wait and retry
  if (tries <= 1) throw new Error(`city parking API: ${r instanceof Response ? `HTTP ${r.status}` : r.message}`);
  await wait(pause);
  return cityStatus(tries - 1, pause);
}

const SOURCES: Record<string, () => Promise<LiveMap>> = {
  city: async () => cityLive(await cityStatus()),
};

// Reads every source; one that fails is logged and keeps its last row, which ages out by MAX_AGE.
export async function readLive(): Promise<Record<string, LiveMap>> {
  const out: Record<string, LiveMap> = {};
  await Promise.all(Object.entries(SOURCES).map(async ([name, read]) => {
    try { out[name] = await read(); } catch (e) { console.error(`live ${name}:`, String(e)); }
  }));
  return out;
}

export const SAVE = "INSERT INTO live (source, data) VALUES (?, ?) ON CONFLICT (source) DO UPDATE SET data = excluded.data";
export async function refreshLive(db: any) {
  const got = Object.entries(await readLive());
  if (got.length) await db.batch(got.map(([name, data]) => db.prepare(SAVE).bind(name, JSON.stringify(data))));
  console.log(`live: ${got.map(([name, d]) => `${name} ${Object.keys(d).length} lots`).join(", ") || "nothing read"}`);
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
