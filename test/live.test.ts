// Occupancy: source rows -> live map -> D1 -> what a search shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cityLive, cityStatus, fresh, live, refreshLive, CITY } from "../src/live.ts";
import { search, liveFor, lots } from "../src/search.ts";
import { fmtLocal, localNow, MIN } from "../src/engine.ts";

const row = (AhuzotCode: string, InformationToShow: string | null, LastUpdateFromDambach = `${fmtLocal(localNow())}:55.303`) => ({ AhuzotCode, Name: "x", InformationToShow, LastUpdateFromDambach });
const ok = (body: unknown) => new Response(JSON.stringify(body)), down = () => new Response('{"statusCode":500}', { status: 500 });

test("cityLive maps the Hebrew status, keeps the city's own time, and flags the unknown", () => {
  const got = cityLive([row("10", "מעט", "2026-12-27T12:28:55.303"), row("77", "מלא"), row("202", null), row("9", "משהו אחר"), row("61", "פעיל")]);
  assert.deepEqual(got[10], { status: "few", updated: "2026-12-27T12:28" });
  assert.deepEqual([got[77], got[202], got[9], got[61]].map((x) => x.status), ["full", "unknown", "unknown", "open"]);
});

test("fresh drops anything older than 30 minutes", () => {
  const now = localNow(), at = (min: number) => ({ status: "free", updated: fmtLocal(now - min * MIN) });
  assert.deepEqual(Object.keys(fresh({ a: at(2), b: at(29), c: at(31), d: { status: "open", updated: "2023-03-09T15:46" }, e: { status: "free", updated: "" } }, now)), ["a", "b"]);
});

test("cityStatus retries the API's short 500s, then gives up", async (t) => {
  const f = t.mock.method(globalThis, "fetch", async () => (f.mock.callCount() < 1 ? down() : ok([row("10", "פנוי")])));
  assert.equal((await cityStatus(3, 0)).length, 1);
  assert.equal(f.mock.callCount(), 2);
  f.mock.mockImplementation(async () => down());
  await assert.rejects(cityStatus(2, 0), /HTTP 500/);
});

// fake D1 with the one table
const d1 = () => {
  const rows = new Map<string, string>();
  return { rows, prepare: (sql: string) => ({ bind: (source: string, data: string) => ({ source, data }), all: async () => ({ results: [...rows.values()].map((data) => ({ data })) }) }),
    batch: async (xs: { source: string; data: string }[]) => void xs.forEach((x) => rows.set(x.source, x.data)) };
};

test("cron -> D1 -> search: a lot shows the status the city published", async (t) => {
  const lot = lots.find((l) => l.live_key === 10)!, db = d1();
  t.mock.method(globalThis, "fetch", async (u: string) => { assert.equal(u, CITY); return ok([row("10", "מעט")]); });
  await refreshLive(db);
  const r = await search({ lat: lot.lat, lng: lot.lng, start: localNow(), minutes: 60, origin: "https://x.test", db });
  assert.equal(r.results.find((x) => x.id === lot.id)!.live!.status, "few");
});

test("live() without a database, and lots without a feed, show nothing", async () => {
  assert.deepEqual(await live(), {});
  assert.equal(liveFor({ id: "y" } as any, { 7: { status: "free", updated: "" } }), null);
});
