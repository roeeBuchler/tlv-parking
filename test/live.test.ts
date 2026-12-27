// Occupancy: source rows -> live map -> D1 -> what a search shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { centralParkLive, cityLive, cityStatus, fresh, live, refreshLive, CITY } from "../src/live.ts";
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

test("cityStatus asks once: a failed read is not retried", async (t) => {
  const f = t.mock.method(globalThis, "fetch", async () => down());
  await assert.rejects(cityStatus(), /HTTP 500/);
  f.mock.mockImplementation(async () => ok([]));
  await assert.rejects(cityStatus(), /no lots/);
  f.mock.mockImplementation(async () => ok([row("10", "פנוי")]));
  assert.equal((await cityStatus()).length, 1);
  assert.equal(f.mock.callCount(), 3);
});

// fake D1 with the one table
const d1 = () => {
  const rows = new Map<string, string>();
  return { rows, prepare: () => ({ bind: (source: string, data: string) => ({ run: async () => void rows.set(source, data) }), all: async () => ({ results: [...rows.values()].map((data) => ({ data })) }) }) };
};

test("D1 -> search: a lot shows the status the city published, and the Worker's cron never calls the city or drops its row", async (t) => {
  const lot = lots.find((l) => l.live_key === 10)!, db = d1();
  db.rows.set("city", JSON.stringify(cityLive([row("10", "מעט")])));
  const f = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
  await refreshLive(db);
  assert.ok(f.mock.calls.length && f.mock.calls.every((c) => String(c.arguments[0]) !== CITY));
  const r = await search({ lat: lot.lat, lng: lot.lng, start: localNow(), minutes: 60, origin: "https://x.test", db });
  assert.equal(r.results.find((x) => x.id === lot.id)!.live!.status, "few");
});

test("centralParkLive reads each lot's own count, not the ids nested after it, and keeps only our lots", () => {
  const lot = (id: number, n: number | null) => `{\\"id\\":${id},\\"name\\":\\"חניון\\",\\"address\\":\\"x 8\\",\\"freeParkingNumber\\":${n},\\"cityDto\\":{\\"id\\":1386,\\"name\\":\\"תל אביב\\",\\"code\\":5000}}`;
  const html = `self.__next_f.push([1,"[${[lot(6, 52), lot(26, 14), lot(84, 4), lot(12, 0), lot(9, null), lot(999, 50)].join(",")}]"])`;
  const got = centralParkLive(html, { "centralpark-6": 130, "centralpark-26": 146, "centralpark-84": undefined, "centralpark-12": 32, "centralpark-9": 175 }, "2026-12-27T12:30");
  assert.deepEqual(got, {
    "centralpark-6": { status: "free", updated: "2026-12-27T12:30", free: 52 },
    "centralpark-26": { status: "few", updated: "2026-12-27T12:30", free: 14 },
    "centralpark-84": { status: "few", updated: "2026-12-27T12:30", free: 4 },
    "centralpark-12": { status: "full", updated: "2026-12-27T12:30", free: 0 },
  });
});

test("live() without a database, and lots without a feed, show nothing", async () => {
  assert.deepEqual(await live(), {});
  assert.equal(liveFor({ id: "y" } as any, { 7: { status: "free", updated: "" } }), null);
});
