// Where the lots are: a lot in the wrong place shows its occupancy to the wrong driver.
import { test } from "node:test";
import assert from "node:assert/strict";
import { named, position } from "../pipeline/opendata.ts";
import { distanceM } from "../src/engine.ts";
import { lots } from "../src/search.ts";

const lot = (id: string) => lots.find((l) => l.id === id)!;

test("position: the city's GIS first, then last week's place; the address search only for a lot we never placed", async () => {
  const prev = { lat: 32.085, lng: 34.7964 }, never = async () => assert.fail("searched the address of a lot we know");
  assert.deepEqual(await position({ lat: 32.1, lon: 34.8 }, prev, never), { lat: 32.1, lng: 34.8 });
  assert.deepEqual(await position(undefined, prev, never), prev);
  assert.deepEqual(await position(undefined, undefined, async () => [{ lat: 32.05, lng: 34.75 }]), { lat: 32.05, lng: 34.75 });
  assert.equal(await position(undefined, undefined, async () => []), undefined);
});

test("the lots the 2026-12-27 refresh moved 2-8 km are back (known points: train station, beach, Rothschild 1, Pines St)", () => {
  for (const [id, lat, lng] of [["ahuzot-1", 32.0845, 34.7975], ["ahuzot-134", 32.123, 34.786], ["ahuzot-135", 32.0628, 34.7696],
    ["ahuzot-129", 32.066, 34.7636], ["ahuzot-120", 32.0604, 34.7683]] as const)
    assert.ok(distanceM(lot(id), { lat, lng }) < 300, `${id} is ${Math.round(distanceM(lot(id), { lat, lng }))} m off`);
});

test("a lot isn't listed twice, once with occupancy and once without", () => {
  const have = [lot("ahuzot-98"), lot("ahuzot-126")], at = (l: { lat: number; lng: number }) => ({ lat: l.lat + 0.001, lng: l.lng });
  assert.ok(named("1 חניון רידינג מזרח", at(have[1]), have));
  assert.ok(named("חניון הגולפיטק", at(have[0]), have));
  assert.ok(!named("חניון רידינג צפון", at(have[1]), have));
  assert.ok(!named("חניון הברזל 31", { lat: 32.11, lng: 34.841 }, [{ ...have[0], name: "חניון הברזל 6", lat: 32.1101, lng: 34.841 }]));
  assert.ok(!lots.some((l) => ["osm", "registry"].includes(l.operator) && /גולפיטק|רידינג מזרח|הבימה/.test(l.name)));
});
