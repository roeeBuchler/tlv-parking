import { Map, Marker, Popup, NavigationControl, GeolocateControl } from "https://cdn.jsdelivr.net/npm/maplibre-gl@6.12.0/dist/maplibre-gl.mjs";

const $ = (s) => document.querySelector(s);
const EN = document.documentElement.lang === "en"; // set by the inline script in index.html before first paint
const L = (he, en) => (EN ? en : he);
const LANG = EN ? "en" : "he";
// static markup carries its English next to the Hebrew: data-en (text), data-en-aria-label / -title / -placeholder
if (EN) {
  document.title = "Tel Aviv parking";
  $("meta[name=description]").content = "Map of Tel Aviv-Yafo parking lots (Ahuzot HaHof, Central Park, Green Parking) with an estimated price for your day and time, live availability and offers.";
  document.querySelectorAll("[data-en]").forEach((e) => (e.textContent = e.dataset.en));
  for (const a of ["aria-label", "title", "placeholder", "label"]) document.querySelectorAll(`[data-en-${a}]`).forEach((e) => e.setAttribute(a, e.getAttribute(`data-en-${a}`)));
}
const panel = $("#panel"), list = $("#list");
const P = new URL(location.href).searchParams;
// "my settings" (discounts: resident, permit zone, Central Park app, Pango/Cello + bus; my car: height, disabled badge, motorcycle)
// belong to the user, not the search: saved in this browser; a link's res/zone/... override them for that visit only
const SAVED = (() => { try { return JSON.parse(localStorage.settings ?? "{}"); } catch { return {}; } })();
const mine = (k) => (P.has(k) ? P.get(k) : SAVED[k] ?? "");
const state = { lot: P.get("lot"), when: P.get("when") ?? "", dur: P.get("dur") ?? "120", res: mine("res") === "1" || !!mine("zone"), bus: mine("bus") === "1", cp: mine("cp") === "1", zone: mine("zone"),
  ev: P.get("ev") === "1", cov: P.get("cov") === "1", acc: mine("acc") === "1", h: mine("h"), moto: mine("moto") === "1", walk: mine("walk"), center: null, results: [], street: null, best: null, alts: [] };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); // scraped text: never raw HTML
const LIVE = { free: L("פנוי", "Free"), few: L("מעט מקומות", "Few spaces"), full: L("מלא", "Full"), closed: L("סגור", "Closed") }; // "open" / "unknown" carry no occupancy
const liveOf = (l) => (l.live && LIVE[l.live.status] ? l.live.status : null);
const KIND = { flat: L("כניסה חד-פעמית", "flat entry"), per_minute: L("לפי דקה", "per minute"), step: L("לפי שעה", "hourly") };
const DAYS = L(["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"], ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
const OPERATOR = EN ? { ahuzot: "Ahuzot HaHof", centralpark: "Central Park", green: "Green Parking", "dizengoff-center": "Dizengoff Center", sarona: "Sarona (Gindi) lot",
  azrieli: "Azrieli", private: "Private lot (city data)", registry: "Municipal business-license registry", osm: "OpenStreetMap" }
  : { ahuzot: "אחוזות החוף", centralpark: "סנטרל פארק", green: "גרין פרקינג", "dizengoff-center": "דיזנגוף סנטר", sarona: "חניון שרונה (גינדי)",
  azrieli: "עזריאלי", private: "חניון פרטי (נתוני העירייה)", registry: "מרשם רישוי העסקים של העירייה", osm: "OpenStreetMap" };
const ils = (n) => (n == null ? L("לפי השילוט", "Per sign") : n === 0 ? L("חינם", "Free") : `₪${+n.toFixed(2)}`);
const price = (q) => (q.price_basis === "municipal_data_unverified" ? L("חינם?", "Free?") : ils(q.price_ils));
// a lot's sign plate: colour = price band for the chosen time, dashed border = unverified, plain P = price per the sign
const tier = (q) => subOf() && q.price_ils != null ? subTier(q.price_ils) : q.price_ils == null ? "sign" : q.price_basis === "municipal_data_unverified" ? "t1 unv"
  : q.price_ils <= 20 ? "t1" : q.price_ils <= 40 ? "t2" : q.price_ils <= 80 ? "t3" : "t4";
const face = (q) => q.price_ils == null ? "P" : price({ ...q, price_ils: Math.round(q.price_ils) });

// Monthly passes (dur=night|full): the plate shows the pass price, per month (a weekly pass counts 4.33 weeks, as in src/search.ts)
const subOf = () => (state.dur === "night" || state.dur === "full" ? state.dur : null);
const SUBNAME = L({ full: "מנוי 24/7", night: "מנוי לילה", weekdays: "מנוי א׳–ה׳", motorcycle: "מנוי אופנוע", reserved: "מקום שמור" },
  { full: "24/7 subscription", night: "Night subscription", weekdays: "Sun–Thu subscription", motorcycle: "Motorcycle subscription", reserved: "Reserved space" });
const monthly = (s) => (s.period === "week" ? Math.round(s.price_ils * 4.33) : s.price_ils);
const subTier = (n) => (n <= 300 ? "t1" : n <= 600 ? "t2" : n <= 1200 ? "t3" : "t4");

// Asia/Jerusalem wall clock as fake-UTC ms, same convention as the API
const DAY = 864e5, HOUR = 36e5;
function jlmNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
}
const fmt = (ms) => new Date(ms).toISOString().slice(0, 16);
const whenText = (s) => { const d = new Date(Date.parse(s + ":00Z")); return `${L("יום ", "")}${DAYS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };
const endOf = (s, mins) => fmt(Date.parse(s + ":00Z") + mins * 6e4).slice(11);

function qs(extra = {}) {
  const o = { duration: subOf() ? "120" : state.dur, ...(subOf() && { sub: subOf() }), ...extra };
  if (state.when) o.start = state.when;
  if (state.res) o.resident = 1;
  if (state.res && state.zone) o.zone = state.zone;
  const apps = [...(state.bus ? ["pango", "cello"] : []), ...(state.cp ? ["centralpark"] : [])];
  if (apps.length) o.apps = apps.join(",");
  if (state.bus) o.transit = 1;
  if (state.ev) o.ev = 1;
  if (state.cov) o.covered = 1;
  if (state.acc) o.accessible = 1;
  if (state.h) o.height = state.h;
  if (state.walk) o.walk = state.walk;
  return new URLSearchParams(o);
}
function sync() {
  const u = new URLSearchParams();
  for (const [k, v] of [["lot", state.lot], ["when", state.when], ["dur", state.dur !== "120" && state.dur], ["ev", state.ev && 1], ["cov", state.cov && 1], ["lang", EN && "en"]]) if (v) u.set(k, v);
  history.replaceState(null, "", u.size ? `?${u}` : location.pathname);
}

// --- map
// flat, Google-like: liberty's colours, but no tilt/rotate, no 3D buildings and no shop/café icons
const map = new Map({ container: "map", style: "https://tiles.openfreemap.org/styles/liberty", center: [34.78, 32.075], zoom: 13, maxPitch: 0, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: true } });
map.touchZoomRotate.disableRotation();
map.on("style.load", () => {
  for (const id of ["building-3d", "poi_r1", "poi_r7", "poi_r20"]) if (map.getLayer(id)) map.removeLayer(id);
  for (const [id, prop, v] of [["park", "fill-color", "#c8e6c0"], ["park", "fill-opacity", 1], ["water", "fill-color", "#9ccbf2"]]) map.setPaintProperty(id, prop, v);
});
const corner = EN ? "bottom-right" : "bottom-left"; // opposite the side card
map.addControl(new NavigationControl({ showCompass: false }), corner);
const geo = new GeolocateControl({ positionOptions: { enableHighAccuracy: true } });
map.addControl(geo, corner);
geo.on("geolocate", (e) => { state.center = { lat: e.coords.latitude, lng: e.coords.longitude, label: L("המיקום שלי", "My location") }; state.alts = []; load().then(showList); });
let pin, pins = [];
const far = () => map.getContainer().classList.toggle("far", map.getZoom() < 14);
map.on("zoom", far);
far();

// plates are decorative for assistive tech: the list is the accessible way to the same lots
const plateHtml = (l, extra = "") => `<span class="plate ${tier(l)}${extra}" dir="ltr">${esc(face(l))}${liveOf(l) ? `<i class="live ${liveOf(l)}"></i>` : ""}</span>`;
function drawPins() {
  pins.forEach((m) => m.remove());
  pins = [...state.results].reverse().map((l) => { // cheapest added last, so drawn on top
    const el = document.createElement("div");
    el.className = "pin";
    el.dataset.id = l.id;
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = plateHtml(l, `${l.open_whole_stay ? "" : " off"}${l.id === state.lot ? " sel" : ""}`);
    el.addEventListener("click", () => openLot(l.id));
    return new Marker({ element: el, anchor: "bottom" }).setLngLat([l.lng, l.lat]).addTo(map);
  });
}
const select = (id) => document.querySelectorAll(".pin").forEach((p) => p.firstElementChild.classList.toggle("sel", p.dataset.id === id));

let loads = 0;
async function load() {
  const n = ++loads; // arrow clicks fire fast: only the latest answer may draw
  const extra = state.center ? { lat: state.center.lat, lng: state.center.lng, max_walk: 100000 } : {};
  const r = await (await fetch(`/api/search?${qs(extra)}`)).json();
  if (n !== loads) return;
  // in pass mode the result's "price" is the pass, so plates, colours and the list need no second code path
  state.results = (r.results ?? []).map((x) => (x.subscription ? { ...x, price_ils: monthly(x.subscription), price_basis: "tariff", open_whole_stay: true } : x));
  state.street = r.street ?? null;
  state.best = r.best ?? null;
  drawPins();
  if (state.street && state.center) loadZones(state.center);
  if (!list.hidden) showList();
  if (state.lot && !panel.hidden) openLot(state.lot, false);
}

function showList() {
  const near = state.center ? state.results.filter((l) => l.distance_m != null && l.distance_m <= 1000) : state.results;
  const head = state.center
    ? `<li class="head">${L(`חניונים עד 1 ק״מ מ${esc(state.center.label)}, מהזול ליקר.`, `Lots within 1 km of ${esc(state.center.label)}, cheapest first.`)}<br>${savedPlace(state.center)
      ? `<span class="save"><span class="ms">place</span>${L("שמור בנקודות הציון שלך", "Saved to your places")}</span>` : `<button class="save" id="savePlace"><span class="ms">add</span>${L("שמירה כנקודת ציון", "Save as a place")}</button>`}${state.alts.length ? `<br>${L("התכוונתם ל", "Did you mean ")}${state.alts.map((a, i) => `<a href="#" data-alt="${i}">${esc(a.label)}</a>`).join(L(" או ", " or "))}?` : ""}</li>`
    : `<li class="head">${L("כל החניונים, מהזול ליקר. חפשו כתובת כדי לראות מה קרוב אליה.", "All lots, cheapest first. Search an address to see what is near it.")}</li>`;
  list.querySelector("ol").innerHTML = head + (state.center && state.best ? bestRow(state.best) : "") + (state.center && state.street ? streetRow(state.street) : "") + (near.map((l) => `<li><button data-id="${esc(l.id)}" aria-label="${esc(`${l.name}, ${price(l)}`)}">
    ${plateHtml(l)}
    <span><span class="row-name">${esc(l.name)}</span><span class="row-sub">${esc(OPERATOR[l.operator] ?? l.operator)}</span></span>
    <span class="row-end">${l.distance_m != null ? `${l.distance_m} ${L("מ׳", "m")}` : ""}${liveOf(l) ? `<span class="status ${liveOf(l)}">${LIVE[liveOf(l)]}</span>` : ""}</span>
  </button></li>`).join("") || `<li class="head">${L("אין חניונים ידועים עד 1 ק״מ מכאן. הקטינו את המפה או חפשו כתובת אחרת.", "No known lots within 1 km. Zoom out or search another address.")}</li>`);
  list.hidden = false; panel.hidden = true;
  $("#listBtn").setAttribute("aria-pressed", "true");
}
// blue-white parking at the searched point (src/street.ts): price for the stay and a rough chance of finding a spot
const PAID_TO = { center: "21:00", city: "19:00" }; // Sun–Thu, by area (src/street.ts)
// the zones along the searched street, by side (GET /api/street); fetched after the search, once per place
let zonesFor = null;
async function loadZones(c) {
  if (zonesFor === c) return;
  zonesFor = c; state.zones = null;
  const r = await fetch(`/api/street?lat=${c.lat}&lng=${c.lng}`).catch(() => null);
  if (zonesFor !== c || !r?.ok) return;
  state.zones = await r.json();
  if (!list.hidden) showList();
}
const nums = (r) => `<bdi dir="ltr">${r.from === r.to ? r.from : `${r.from}–${r.to}`}</bdi>`;
// "details" of the street card: short sections with an icon each, coloured pills instead of sentences
const sec = (icon, title, body) => `<section class="sec"><h4><span class="ms">${icon}</span>${title}</h4>${body}</section>`;
const pill = (cls, text) => `<span class="pill ${cls}">${text}</span>`;
function hoursBlock(s) {
  const free = pill("free", L("חינם", "Free"));
  if (s.permit === "own_zone") return `<p>${free} ${L("עם התו שלך, בכל יום ובכל שעה", "with your permit, every day, at any hour")}</p>`;
  const paid = pill("paid", L(`₪${s.rate_ils_per_hour.toFixed(2)} לשעה`, `₪${s.rate_ils_per_hour.toFixed(2)} / hour`));
  const rows = [[L("א׳–ה׳", "Sun–Thu"), `08:00–${PAID_TO[s.area]}`, paid], [L("ו׳ וערבי חג", "Fri, holiday eves"), "08:00–17:00", paid], [L("שבת וחג", "Shabbat, holidays"), L("כל היום", "all day"), free]];
  return `<table class="hrs">${rows.map(([d, t, p]) => `<tr><th scope="row">${d}</th><td><bdi dir="ltr">${t}</bdi></td><td>${p}</td></tr>`).join("")}</table>
    <p class="muted">${s.permit === "other_zone" ? L("עם תו לאזור אחר: שעתיים ביום חינם, ואז המחיר הזה. ", "With a permit for another zone: 2 free hours a day, then this price. ") : ""}${L("מחוץ לשעות האלה החניה חינם.", "Outside these hours parking is free.")}</p>`;
}
function zonesBlock(z) {
  const all = new Set([...z.odd, ...z.even].map((r) => r.zone)), name = esc(L(z.street, z.street_en));
  const chip = (r) => `<span class="zc${r.zone === +state.zone ? " me" : ""}">${L("אזור", "Zone")} ${r.zone}${all.size > 1 ? ` · ${nums(r)}` : ""}</span>`;
  if (all.size === 1) return `<p>${L(`כל רחוב ${name} נמצא ב`, `All of ${name} is in `)}${chip((z.odd[0] ?? z.even[0]))}</p>`;
  const side = (rs, label) => (rs.length ? `<div class="side"><span>${label}</span><span class="zcs">${rs.map(chip).join("")}</span></div>` : "");
  return `<p class="muted">${L(`רחוב ${name} עובר בכמה אזורים:`, `${name} crosses several zones:`)}</p>${side(z.odd, L("צד אי-זוגי", "Odd side"))}${side(z.even, L("צד זוגי", "Even side"))}
    ${state.zone && all.has(+state.zone) ? `<p class="muted">${L("בירוק: אזור התו שלך, שם החניה חינם עבורך.", "Green: your permit zone, where parking is free for you.")}</p>` : ""}`;
}
// the stretches of this street in the user's own permit zone, when the street crosses zones: "free for you: even side 2–40"
function myStretch(z) {
  if (!state.zone || new Set([...z.odd, ...z.even].map((r) => r.zone)).size < 2) return "";
  const side = (rs, he, en) => rs.filter((r) => r.zone === +state.zone).map((r) => `${L(he, en)} ${nums(r)}`);
  const parts = [...side(z.odd, "צד אי-זוגי", "odd side"), ...side(z.even, "צד זוגי", "even side")];
  return parts.length ? L(`חינם עבורך ברחוב הזה: ${parts.join(", ")}`, `Free for you on this street: ${parts.join(", ")}`) : "";
}
// the one recommendation (src/search.ts bestPick): a lot, or "try the street first, else this lot"
const lotLine = (l) => `${ils(l.price_ils)} · ${l.distance_m} ${L("מ׳ הליכה", "m walk")}`;
function bestRow(b) {
  const why = L("לפי מחיר והליכה", "By price and walk");
  const head = `<span class="row-name"><span class="ms">recommend</span>${L("הכי משתלם לך", "Best for you")}</span>`;
  if (b.kind === "lot") return `<li class="best"><button data-id="${esc(b.lot.id)}">${head}<span class="row-sub"><b><bdi>${esc(b.lot.name)}</bdi></b> · ${lotLine(b.lot)}</span><span class="row-sub">${why}</span></button></li>`;
  return `<li class="best"><div>${head}<span class="row-sub"><b>${L("קודם לנסות ברחוב (כחול-לבן)", "Try the street first (blue-white)")}</b> · ${ils(state.street.price_ils)} · ${L("סיכוי", "chance")} ~${esc(state.street.chance_pct)}%</span>
    ${b.lot ? `<button class="link" data-id="${esc(b.lot.id)}">${L("אין מקום? ", "No spot? ")}<bdi>${esc(b.lot.name)}</bdi> · ${lotLine(b.lot)}</button>` : ""}<span class="row-sub">${why}</span></div></li>`;
}
const setUp = () => `<button class="link" data-settings>${state.res ? L("מה אזור התו שלך?", "What's your permit zone?") : L("יש לך תו חניה?", "Have a parking permit?")}</button>`;
// one line: what this stay costs the user, per "my discounts"
function streetLine(s) {
  if (s.permit === "own_zone") return L("חינם עם התו שלך, בכל שעה", "Free with your permit, at any hour");
  if (!s.paid_minutes) return L("ללא תשלום בשעות האלה", "No charge at these hours");
  if (s.permit === "other_zone") return L(`שעתיים ביום חינם, אחר כך ₪${s.rate_ils_per_hour.toFixed(2)} לשעה`, `2 free hours a day, then ₪${s.rate_ils_per_hour.toFixed(2)} per hour`) + (state.zone ? "" : ` · ${setUp()}`);
  return L(`₪${s.rate_ils_per_hour.toFixed(2)} לשעה`, `₪${s.rate_ils_per_hour.toFixed(2)} per hour`) + ` · ${setUp()}`;
}
const streetRow = (s) => `<li class="street">
  <span class="plate bw" dir="ltr">${esc(ils(s.price_ils))}</span>
  <span><span class="row-name">${L("חניה ברחוב, כחול-לבן", "Street parking, blue-white")} · ${L("אזור", "zone")} ${esc(s.zone)}</span><span class="row-sub">${streetLine(s)}</span>
    ${state.zones && myStretch(state.zones) ? `<span class="row-sub mine">${myStretch(state.zones)}</span>` : ""}</span>
  <span class="row-end"><span class="status ${s.chance_pct >= 50 ? "free" : s.chance_pct >= 25 ? "few" : "full"}">${L("סיכוי", "Chance")} ~${esc(s.chance_pct)}%</span>${L("הערכה", "estimate")}</span>
  <details><summary>${L("פרטים", "Details")}</summary><div class="more">
    ${sec("schedule", L("מתי משלמים", "When you pay"), hoursBlock(s))}
    ${state.zones ? sec("place", L("אזורים לאורך הרחוב", "Zones along the street"), zonesBlock(state.zones)) : ""}
    ${s.permit === "own_zone" ? "" : sec("smartphone", L("איך משלמים", "How to pay"), `<p>${L("בפנגו או בסלו, לפי דקה, מהדקה הראשונה.", "With Pango or Cello, per minute, from the first minute.")}${s.permit === "other_zone" ? L(" גם בשעתיים החינמיות צריך להפעיל חניה.", " Start a parking session even in your 2 free hours.") : ""}</p>`)}
    ${sec("info", L("הסיכוי למצוא מקום", "Chance of a spot"), `<p>${L(`הערכה לפי היום והשעה${s.live_lots ? `, ולפי התפוסה עכשיו ב-${esc(s.live_lots)} חניונים קרובים` : ""}. לא נתון חי מהרחוב.`,
      `An estimate from the day and time${s.live_lots ? `, and from how full ${esc(s.live_lots)} nearby lots are right now` : ""}. Not live street data.`)}</p>`)}
    <p class="note warn">${L("התמרור בתחילת הרחוב קובע: חלק מהרחובות מיועדים לבעלי תו האזור בלבד, ובחלק השעות שונות.", "The sign at the start of the street decides: some streets are for zone permit holders only, and some have other hours.")}</p>
  </div>
  </details>
</li>`;
list.addEventListener("click", (e) => {
  const b = e.target.closest("[data-id]"), a = e.target.closest("[data-alt]");
  if (b) openLot(b.dataset.id);
  if (e.target.closest("[data-settings]")) showSettings();
  if (e.target.closest("#savePlace")) addPlace(state.center).then(() => me && showList());
  if (a) { e.preventDefault(); const pick = state.alts[+a.dataset.alt]; state.alts = [state.center, ...state.alts.filter((x) => x !== pick)]; goTo(pick); }
});

// published facts only; a missing field means unknown, so nothing is said about it
function features(d) {
  const f = [d.ev_chargers && `${L("עמדות טעינה לרכב חשמלי: ", "EV charging stations: ")}${d.ev_chargers}`, d.height_m && `${L("הגבלת גובה: ", "Height limit: ")}${d.height_m} ${L("מ׳", "m")}`,
    d.covered && L("חניון מקורה", "Covered lot"), d.accessible && L("מונגש לנכים", "Wheelchair accessible")].filter(Boolean);
  return f.length ? `<div class="facts">${f.map((x) => `<p>${esc(x)}</p>`).join("")}</div>` : "";
}

// street motorcycle bays (city GIS layer 951, public/moto.json): a map layer, not lots
let moto;
async function drawMoto() {
  if (state.moto && !moto) moto = await (await fetch("/moto.json")).json().catch(() => ((state.moto = false), undefined));
  const on = () => {
    if (map.getLayer("moto")) return map.setLayoutProperty("moto", "visibility", state.moto ? "visible" : "none");
    if (!state.moto || !moto) return;
    map.addSource("moto", { type: "geojson", data: { type: "FeatureCollection", features: moto.map((b) => ({ type: "Feature", properties: b, geometry: { type: "Point", coordinates: [b.lng, b.lat] } })) } });
    map.addLayer({ id: "moto", type: "circle", source: "moto", paint: { "circle-color": "#7b1fa2", "circle-stroke-color": "#fff", "circle-stroke-width": 1.5,
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 3, 17, 9] } });
    map.on("click", "moto", (e) => {
      const p = e.features[0].properties;
      new Popup().setLngLat(e.lngLat).setHTML(`<b>${L("חניית אופנועים", "Motorcycle parking")}</b><br>${esc(p.address)}${p.spaces ? `<br>${esc(p.spaces)} ${L("מקומות", "spaces")}` : ""}<br>${L("חינם, ברחוב", "Free, on the street")}`).addTo(map);
    });
    map.on("mouseenter", "moto", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "moto", () => (map.getCanvas().style.cursor = ""));
  };
  map.isStyleLoaded() ? on() : map.once("load", on);
}

async function openLot(id, fly = true) {
  state.lot = id; sync(); select(id);
  const r = await fetch(`/api/lots/${encodeURIComponent(id)}?${qs()}`);
  if (!r.ok) return;
  const d = await r.json(), q = d.quote;
  const offer = (o) => q.applied_offers.includes(o.id) ? `<p class="note green">${L("ההטבה חלה עליכם: ", "This offer applies to you: ")}${esc(o.title[LANG])}</p>`
    : q.potential_offers.includes(o.id) ? `<p class="note yellow">${L("אפשר לחסוך: ", "You could save: ")}${esc(o.title[LANG])}</p>` : "";
  const restricted = d.sign && !d.sign.free && d.operator === "ahuzot", op = OPERATOR[d.operator] ?? d.operator;
  const dur = $("#dur").selectedOptions[0]?.text ?? `${q.duration_minutes} ${L("דק׳", "min")}`;
  const ms = subOf() && d.subscriptions?.filter((s) => s.type === subOf()).sort((a, b) => monthly(a) - monthly(b))[0]; // pass mode: the pass is the headline
  const subBoard = ms && `<div class="board ${subTier(monthly(ms))}"><div class="board-price" dir="ltr">${ils(monthly(ms))}</div>
      <div class="board-when">${SUBNAME[ms.type]}, ${L("לחודש", "per month")}${ms.hours ? `, <span dir="ltr">${esc(ms.hours)}</span>` : ""}</div></div>`;
  const subRows = (d.subscriptions ?? []).map((s) => `<tr><td>${SUBNAME[s.type]}${s.hours ? ` <span dir="ltr">${esc(s.hours)}</span>` : ""}${s.text ? `<br><small>${esc(s.text)}</small>` : ""}</td>
      <td>${ils(s.price_ils)} ${s.period === "week" ? L("לשבוע", "per week") : L("לחודש", "per month")}</td></tr>`).join("");
  const subsHtml = subRows ? `<h3>${L("מנויים", "Subscriptions")}</h3><table class="tariff"><tbody>${subRows}</tbody></table>
      <p class="tariff-note">${d.subscriptions.some((s) => s.source === "city") ? L("המחיר לפי נתוני העירייה וייתכן שאינו עדכני: כדאי לוודא מול החניון.", "Price from city data; it may be out of date: confirm with the lot.") : L("המחיר לפי אתר המפעיל, כולל מע״מ.", "Price from the operator's site, including VAT.")}</p>`
    : d.operator === "ahuzot" ? `<h3>${L("מנויים", "Subscriptions")}</h3><p class="tariff-note">${L("אחוזות החוף מציעה הסדר מנוי חודשי בחניוניה (על בסיס מקום פנוי). המחיר אינו מפורסם באתר. ", "Ahuzot HaHof offers a monthly subscription at its lots (subject to free space). The price isn't published online. ")}<a href="https://www.ahuzot.co.il/Parking/?ID=7" target="_blank" rel="noopener">${L("לפרטים", "Details")}</a></p>` : "";
  panel.innerHTML = `
    <button id="close" class="icon-btn" aria-label="${L("סגירה", "Close")}"><span class="ms">close</span></button>
    <h2>${esc(d.name)}</h2>
    <p class="sub">${esc(d.address)}<br>${esc(op)}${d.spaces ? `, ${d.spaces} ${L("מקומות", "spaces")}` : ""}</p>
    ${subBoard || `<div class="board ${tier(q)}">
      ${q.price_ils == null ? `<div class="board-price small">${L("לפי השילוט", "Per the sign")}</div>` : `<div class="board-price" dir="ltr">${esc(price(q))}</div>`}
      <div class="board-when">${whenText(q.start)}, <span dir="ltr">${q.start.slice(11)}–${endOf(q.start, q.duration_minutes)}</span> (${esc(dur)})${state.res && (d.resident_discount_pct || d.resident_tariffs) ? `<br>${L("כולל הנחת תושב/ת ת״א", "Includes Tel Aviv resident discount")}` : ""}</div>
    </div>
    ${q.app_price_ils != null && state.cp ? `<div class="split"><div class="${state.cp ? "" : "on"}">${L("בקופה", "At the gate")}<b dir="ltr">${ils(q.gate_price_ils)}</b></div><div class="${state.cp ? "on" : ""}">${L(`באפליקציית ${esc(op)}`, `In the ${esc(op)} app`)}<b dir="ltr">${ils(q.app_price_ils)}</b></div></div>` : ""}
    <div class="facts">
      ${liveOf(d) ? `<p><span class="status ${liveOf(d)}" style="display:inline">${LIVE[liveOf(d)]}</span>${d.live.free ? L(` (כ-${d.live.free} מקומות)`, ` (about ${d.live.free} spaces)`) : ""} ${L("עכשיו, עודכן ב-", "now, updated at ")}${esc(d.live.updated.slice(11))}${d.live.source === "crowd" ? L(" (דווח על ידי נהגים)", " (reported by drivers)") : ""}</p>` : ""}
      ${q.breakdown.length > 1 ? q.breakdown.map((b) => `<p>${b.from.slice(11)}–${b.to.slice(11)}: ${KIND[b.kind]}, ₪${b.price}</p>`).join("") : q.breakdown.map((b) => `<p>${L("תשלום ", "Billing: ")}${KIND[b.kind]}</p>`).join("")}
    </div>
    `}
    ${features(d)}
    ${d.sign ? `<p class="note${restricted ? " red" : ""}">${esc(d.sign[LANG])}</p>` : ""}
    ${!q.can_enter ? `<p class="note red">${L("אין כניסה לחניון בשעה הזו.", "No entry to the lot at this time.")}</p>` : !q.open_whole_stay ? `<p class="note red">${L("החניון סגור בחלק מזמן החניה, וייתכן שלא תוכלו לצאת.", "The lot is closed for part of your stay, and you may not be able to leave.")}</p>` : ""}
    ${d.offers.map(offer).join("")}
    <div class="actions">
      <a class="act primary" href="${esc(d.links.waze)}" target="_blank" rel="noopener"><span class="ms">directions</span>${L("ניווט ב-Waze", "Navigate with Waze")}</a>
      <a class="act" href="${esc(d.links.google_maps)}" target="_blank" rel="noopener"><span class="ms">map</span>Google Maps</a>
      <button class="act" id="share"><span class="ms">link</span><span>${L("העתקת קישור", "Copy link")}</span></button>
    </div>
    <div id="attach"></div>
    ${subsHtml}
    <div id="report"></div>
    ${d.tariffs ? `<h3>${L("תעריף", "Tariff")}</h3>${tariffTable(d.tariffs, state.cp && d.app_tariffs)}
      ${d.grace_minutes ? `<p class="tariff-note">${L(`עד ${d.grace_minutes} דקות בחניון: חינם`, `Free for up to ${d.grace_minutes} minutes`)}</p>` : ""}
      ${d.resident_discount_pct && state.res ? `<p class="tariff-note">${d.resident_discount_pct}% ${L("הנחה לתושבי תל אביב-יפו", "discount for Tel Aviv-Yafo residents")}</p>` : ""}
      ${d.resident_tariffs && state.res ? `<h3>${L("לתושבי תל אביב-יפו", "For Tel Aviv-Yafo residents")}</h3>${tariffTable(d.resident_tariffs)}` : ""}
      ${d.tariff_text ? `<details><summary>${L("הנוסח המפורסם", "Published text (Hebrew)")}</summary><pre>${esc(d.tariff_text)}</pre></details>` : ""}`
    : d.tariff_text ? `<h3>${L("התעריף המפורסם", "Published tariff (Hebrew)")}</h3><pre>${esc(d.tariff_text)}</pre>` : ""}
    ${d.hours_text ? `<h3>${L("שעות פעילות", "Opening hours (Hebrew)")}</h3><p>${esc(d.hours_text)}</p>` : ""}
    ${d.serves ? `<p class="sub">${L("משרת את ", "Serves: ")}${esc(d.serves)}</p>` : ""}
    <p class="fine">${L("המחיר הוא הערכה לפי התעריף שפורסם, והשילוט בחניון קובע. נבדק ב-", "The price is an estimate from the published tariff; the sign at the lot is what counts. Checked ")}${esc(d.verified_at)}.
      <a href="${esc(d.source_url)}" target="_blank" rel="noopener">${L("למקור", "Source")}</a>, <a href="${esc(d.links.report)}" target="_blank" rel="noopener">${L("טעות אחרת?", "Something else wrong?")}</a></p>`;
  panel.hidden = false; list.hidden = true; panel.dataset.view = "lot";
  $("#listBtn").setAttribute("aria-pressed", "false");
  drawAttach(d);
  drawReport(d, q);
  $("#close").onclick = () => { panel.hidden = true; state.lot = null; sync(); select(null); };
  $("#share").onclick = () => navigator.clipboard.writeText(location.href).then(() => ($("#share span:last-child").textContent = L("הועתק ✓", "Copied ✓")));
  if (fly) map.easeTo({ center: [d.lng, d.lat], zoom: Math.max(map.getZoom(), 15), padding: sidePad() });
}

// a lot's rules (same shape as src/engine.ts Rule) as a day ▸ hours ▸ price table; app[i] is the app price of rules[i]
const DAYKEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat", "holiday_eve", "holiday"];
function daysText(ds) {
  const w = ds.map((x) => DAYKEYS.indexOf(x)).filter((i) => i < 7);
  if (w.length === 7) return L("כל יום", "Every day");
  const wk = !w.length ? "" : w.length === 1 ? L(`יום ${DAYS[w[0]]}`, DAYS[w[0]]) : w.every((x, i) => !i || x === w[i - 1] + 1)
    ? L(`${DAYS[w[0]]} ${w.length === 2 ? "ו" : "עד "}${DAYS[w.at(-1)]}`, `${DAYS[w[0]]}${w.length === 2 ? " & " : " – "}${DAYS[w.at(-1)]}`) : w.map((i) => DAYS[i]).join(", ");
  const eve = ds.includes("holiday_eve"), hol = ds.includes("holiday");
  return [wk, eve && hol ? L("ערבי חג וחגים", "Holiday eves & holidays") : eve ? L("ערבי חג", "Holiday eves") : hol ? L("חגים", "Holidays") : ""].filter(Boolean).join(", ");
}
const STEP_TEXT = { 15: L("כל רבע שעה נוספת", "Each extra 15 min"), 30: L("כל חצי שעה נוספת", "Each extra 30 min"), 60: L("כל שעה נוספת", "Each extra hour") };
// [label, ₪] rows; app rules share the shape, so their rows zip by index
const ruleRows = (r) => [
  ...(r.kind === "flat" ? [[L(`כניסה חד פעמית${r.valid_hours ? `, תקף ${r.valid_hours} שעות` : r.valid_until ? `, תקף עד ${r.valid_until}` : ""}`,
      `Flat entry${r.valid_hours ? `, valid ${r.valid_hours} hours` : r.valid_until ? `, valid until ${r.valid_until}` : ""}`), r.price]]
    : r.kind === "step" ? [[L("שעה ראשונה", "First hour"), r.first_hour], [STEP_TEXT[r.step_minutes] ?? L(`כל ${r.step_minutes} דק׳ נוספות`, `Each extra ${r.step_minutes} min`), r.step_price]]
    : r.tiers?.length ? [...r.tiers.map(([upTo, rate], i) => [L(`לשעה, דקות ${i ? r.tiers[i - 1][0] + 1 : 1}–${upTo}`, `Per hour, minutes ${i ? r.tiers[i - 1][0] + 1 : 1}–${upTo}`), rate]), [L(`לשעה, מהדקה ה-${r.tiers.at(-1)[0] + 1}`, `Per hour, from minute ${r.tiers.at(-1)[0] + 1}`), r.rate]]
    : [[L("לשעה (חיוב לפי דקה)", "Per hour (billed per minute)"), r.rate]]),
  ...(r.daily_max != null ? [[L("מקסימום ליום", "Daily maximum"), r.daily_max]] : []),
];
function tariffTable(rules, app) {
  const groups = {};
  rules.forEach((r, i) => (groups[r.days.join()] ??= []).push([r, app?.[i]]));
  return Object.values(groups).sort((a, b) => DAYKEYS.indexOf(a[0][0].days[0]) - DAYKEYS.indexOf(b[0][0].days[0])).map((items) => {
    items.sort(([a], [b]) => a.from.localeCompare(b.from));
    const allDay = items.length === 1 && items[0][0].from === items[0][0].to; // nothing to split by hour
    return `<table class="tariff"><caption>${daysText(items[0][0].days)}</caption>
    ${app ? `<thead><tr><th scope="col"><span class="sr">${L("פריט", "Item")}</span></th><th scope="col">${L("מחיר מלא", "Full price")}</th><th scope="col">${L("באפליקציה", "In the app")}</th></tr></thead>` : ""}
    ${items.map(([r, a]) => { const ar = a && ruleRows(a); return `<tbody>${allDay ? "" : `<tr><th colspan="3" scope="rowgroup" dir="ltr">${r.from === r.to ? L("כל היום", "All day") : `${r.from}–${r.to}`}</th></tr>`}
      ${ruleRows(r).map(([t, p], i) => `<tr><td>${t}</td><td>${ils(p)}</td>${ar ? `<td class="app">${ils(ar[i]?.[1])}</td>` : ""}</tr>`).join("")}</tbody>`; }).join("")}
  </table>`;
  }).join("");
}

// keep the focused point visible beside the sheet (right side on desktop, bottom sheet on mobile)
const sidePad = () => {
  const top = $("#bar").offsetHeight;
  return innerWidth > 700 ? { top, [EN ? "left" : "right"]: 424, bottom: 0 } : { top, bottom: innerHeight * 0.62, left: 0, right: 0 };
};

function goTo(c) {
  state.center = c;
  pin?.remove();
  pin = new Marker({ color: "#ea4335" }).setLngLat([c.lng, c.lat]).addTo(map);
  showList();
  map.flyTo({ center: [c.lng, c.lat], zoom: 15, padding: sidePad() });
  load();
}

// --- controls
$("#search").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("#q").value.trim();
  if (!q) return;
  const { candidates = [], error } = await (await fetch(`/api/places?q=${encodeURIComponent(q)}`)).json().catch(() => ({ error: true }));
  if (!candidates.length) { $("#q").setCustomValidity(error ? L("שירות החיפוש לא זמין כרגע. נסו שוב בעוד רגע.", "Search is unavailable right now. Try again in a moment.") : L("לא נמצא. נסו שם מקום, או רחוב ומספר בית.", "Not found. Try a place name, or a street and house number.")); $("#q").reportValidity(); return; }
  state.alts = candidates.slice(1);
  goTo(candidates[0]);
});
$("#q").addEventListener("input", () => $("#q").setCustomValidity(""));
// when: "" = now, else Jerusalem wall clock "YYYY-MM-DDTHH:MM"
const STEP = 15 * 6e4;
const dateFmt = new Intl.DateTimeFormat(L("he-IL", "en-GB"), { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
function showWhen() {
  $("#mode").value = state.when ? "at" : "now";
  $("#mode").closest(".chip").hidden = !!subOf(); // a pass has no entry time
  $("#at").hidden = !state.when || !!subOf();
  if (!state.when) return;
  $("#timeTxt").textContent = state.when.slice(11);
  $("#dateTxt").textContent = dateFmt.format(Date.parse(state.when + ":00Z"));
}
const setWhen = (v) => { state.when = v; showWhen(); sync(); load(); };
$("#mode").addEventListener("change", (e) => setWhen(e.target.value === "now" ? "" : fmt(Math.ceil(jlmNow() / STEP) * STEP)));
// time arrows snap to the quarter hour (21:40 ▸ 21:45), date arrows keep the time
document.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => {
  const t = Date.parse(state.when + ":00Z"), d = +b.dataset.step;
  setWhen(fmt(b.dataset.unit === "date" ? t + d * DAY : Math[d > 0 ? "floor" : "ceil"](t / STEP) * STEP + d * STEP));
}));

// Popups for the time and date chips, as in Google Maps' "leave at": a list of half-hour slots
// (21:40 highlights 21:30) and a Sunday-first month calendar. Each opens under its chip, inside the screen.
const place = (pop, chip) => {
  const r = chip.getBoundingClientRect(), w = pop.offsetWidth;
  pop.style.top = `${r.bottom + 6}px`;
  pop.style.left = `${Math.min(Math.max(8, EN ? r.left : r.right - w), innerWidth - w - 8)}px`;
};
const SLOTS = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const timePop = $("#timePop"), datePop = $("#datePop");
timePop.addEventListener("beforetoggle", (e) => {
  if (e.newState !== "open") return;
  const cur = SLOTS.findLast((s) => s <= state.when.slice(11));
  timePop.innerHTML = SLOTS.map((s) => `<button type="button" data-time="${s}"${s === cur ? ' aria-pressed="true"' : ""}>${s}</button>`).join("");
});
timePop.addEventListener("toggle", (e) => {
  if (e.newState !== "open") return;
  place(timePop, $("#timeBtn").closest(".chip"));
  const sel = timePop.querySelector("[aria-pressed]");
  timePop.scrollTop = sel.offsetTop - (timePop.clientHeight - sel.offsetHeight) / 2;
  sel.focus({ preventScroll: true });
});
timePop.addEventListener("click", (e) => {
  const b = e.target.closest("[data-time]");
  if (b) { timePop.hidePopover(); setWhen(state.when.slice(0, 11) + b.dataset.time); }
});

const monthFmt = new Intl.DateTimeFormat(L("he-IL", "en-GB"), { timeZone: "UTC", month: "long", year: "numeric" });
const wdFmt = new Intl.DateTimeFormat(L("he-IL", "en-GB"), { timeZone: "UTC", weekday: "short" });
const dayFmt = new Intl.DateTimeFormat(L("he-IL", "en-GB"), { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
let calMonth = 0; // fake-UTC ms of the 1st of the month on show
function drawCal() {
  const first = new Date(calMonth), start = calMonth - first.getUTCDay() * DAY; // 6 weeks from the Sunday on or before the 1st
  const sel = state.when.slice(0, 10), today = fmt(jlmNow()).slice(0, 10);
  const days = Array.from({ length: 42 }, (_, i) => start + i * DAY);
  datePop.innerHTML = `<div class="cal-head">
    <button type="button" class="arr" data-month="-1" aria-label="${L("חודש קודם", "Previous month")}"><span class="ms">chevron_right</span></button>
    <span>${monthFmt.format(calMonth)}</span>
    <button type="button" class="arr" data-month="1" aria-label="${L("חודש הבא", "Next month")}"><span class="ms">chevron_left</span></button>
  </div><div class="cal">${days.slice(0, 7).map((d) => `<span aria-hidden="true">${wdFmt.format(d)}</span>`).join("")}${days.map((d) => {
    const iso = fmt(d).slice(0, 10), cls = [new Date(d).getUTCMonth() !== first.getUTCMonth() && "out", iso === today && "today"].filter(Boolean).join(" ");
    return `<button type="button" data-day="${iso}"${cls ? ` class="${cls}"` : ""} aria-label="${dayFmt.format(d)}"${iso === sel ? ' aria-pressed="true"' : ""}>${new Date(d).getUTCDate()}</button>`;
  }).join("")}</div>`;
}
datePop.addEventListener("beforetoggle", (e) => {
  if (e.newState !== "open") return;
  const t = new Date(Date.parse(state.when + ":00Z"));
  calMonth = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1);
  drawCal();
});
datePop.addEventListener("toggle", (e) => {
  if (e.newState !== "open") return;
  place(datePop, $("#dateBtn").closest(".chip"));
  datePop.querySelector("[aria-pressed]")?.focus();
});
datePop.addEventListener("click", (e) => {
  const m = e.target.closest("[data-month]"), d = e.target.closest("[data-day]");
  if (m) {
    const t = new Date(calMonth);
    calMonth = Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + +m.dataset.month, 1);
    drawCal();
    datePop.querySelector(`[data-month="${m.dataset.month}"]`).focus(); // the redraw replaced the button
  } else if (d) { datePop.hidePopover(); setWhen(d.dataset.day + state.when.slice(10)); }
});
$("#dur").addEventListener("change", (e) => { state.dur = e.target.value; showWhen(); sync(); load(); });
for (const k of ["ev", "cov"]) $("#" + k).addEventListener("change", (e) => { state[k] = e.target.checked; sync(); load(); });
$("#listBtn").addEventListener("click", () => (list.hidden ? showList() : ((list.hidden = true), $("#listBtn").setAttribute("aria-pressed", "false"))));
new ResizeObserver(() => document.documentElement.style.setProperty("--bar-h", `${$("#bar").offsetHeight}px`)).observe($("#bar"));

// --- account: favorite places (נקודות ציון), each with its own favorite lots
let me = null, favs = [];
async function api(path, method = "GET", body) {
  const r = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status });
  return d;
}
async function loadMe() {
  me = (await api("/api/me").catch(() => ({}))).user ?? null;
  favs = me ? (await api("/api/favorites")).favorites : [];
  $("#meBtn").classList.toggle("on", !!me);
}
const savedPlace = (c) => favs.find((f) => f.lat === c.lat && f.lng === c.lng);
async function addPlace(c, label = c.label) {
  if (!me) return showAccount(L("התחברו כדי לשמור נקודות ציון.", "Sign in to save places."));
  await api("/api/favorites", "POST", { label, lat: c.lat, lng: c.lng });
  await loadMe();
}

// crowd reports: occupancy buttons (shown as the live status for 30 min) and "what I paid" (listed beside the tariff, never changes the price)
const REPORT_ERR = { 429: L("הגעתם למגבלת הדיווחים היומית.", "You've reached the daily report limit."), 400: L("הנתונים לא תקינים. בדקו את המחיר והשעה.", "Invalid data. Check the price and time.") };
const SIGN_IN_TO_REPORT = () => L("התחברו כדי לדווח.", "Sign in to report.");
function drawReport(d, q) {
  const box = $("#report"), c = d.crowd_prices, now = fmt(jlmNow());
  const paid = (r) => `<p>₪${+r.price.toFixed(2)}, ${r.minutes >= 120 ? `${+(r.minutes / 60).toFixed(1)} ${L("שעות", "h")}` : `${r.minutes} ${L("דק׳", "min")}`}, ${whenText(r.entered_at)}${r.resident ? L(", תושב/ת", ", resident") : ""}</p>`;
  box.innerHTML = `<h3>${L("דיווחי נהגים", "Driver reports")}</h3>
    ${c?.recent.length ? `<div class="facts"><p class="sub">${L("מה נהגים כתבו ששילמו:", "What drivers say they paid:")}</p>${c.recent.map(paid).join("")}</div>` : ""}
    ${c?.mismatches >= 2 ? `<p class="note yellow">${L(`${c.mismatches} דיווחים בחודש האחרון שונים מהמחיר שמוצג. בדקו את השילוט.`, `${c.mismatches} reports in the last month differ from the price shown. Check the sign.`)}</p>` : ""}
    <div class="attach">
      <button class="chip" data-kind="full"><span class="ms">block</span>${L("החניון מלא", "Lot is full")}</button>
      <button class="chip" data-kind="space"><span class="ms">check_circle</span>${L("יש מקום", "Has space")}</button>
    </div>
    <details><summary>${L("כמה שילמתי?", "What did I pay?")}</summary>
      <form class="form" id="paid">
        <label>${L("מחיר ששילמתי (₪)", "Price I paid (₪)")}<input name="price" type="number" inputmode="decimal" min="0" max="1000" step="any" required></label>
        <label>${L("שעת כניסה", "Entry time")}<input name="entered_at" type="datetime-local" required max="${now}" value="${q.start < now ? q.start : now}"></label>
        <label>${L("משך החניה בדקות", "Stay length in minutes")}<input name="minutes" type="number" inputmode="numeric" min="1" max="10080" step="1" required value="${q.duration_minutes}"></label>
        <label class="chip tog"><input type="checkbox" name="resident"${state.res ? " checked" : ""}><span class="ms">home</span>${L("תושב/ת תל אביב-יפו", "Tel Aviv-Yafo resident")}</label>
        <p class="note red" id="rerr" hidden></p>
        <div class="btns"><button class="btn primary">${L("שליחה", "Send")}</button></div>
      </form>
    </details>`;
  const send = async (body) => {
    if (!me) return showAccount(SIGN_IN_TO_REPORT());
    try { await api("/api/reports", "POST", { lot_id: d.id, ...body }); await load(); openLot(d.id, false); }
    catch (err) {
      if (err.status === 401) return showAccount(SIGN_IN_TO_REPORT());
      Object.assign($("#rerr"), { hidden: false, textContent: REPORT_ERR[err.status] ?? L("משהו השתבש. נסו שוב.", "Something went wrong. Try again.") });
    }
  };
  box.onclick = (e) => { const k = e.target.closest("[data-kind]")?.dataset.kind; if (k) send({ kind: k }); };
  $("#paid").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    send({ kind: "price", price: +f.get("price"), entered_at: f.get("entered_at"), minutes: +f.get("minutes"), resident: f.has("resident") });
  };
}

// lot details: tick the places this lot is a favorite for
function drawAttach(d) {
  const box = $("#attach");
  box.innerHTML = `<h3>${L("חניון מועדף ליד", "Favorite lot near")}</h3>` + (!me ? `<button class="save" id="signin">${L("התחברו כדי לשמור חניונים מועדפים", "Sign in to save favorite lots")}</button>`
    : !favs.length ? `<p class="sub">${L(`עוד אין לכם נקודות ציון. חפשו מקום ולחצו "שמירה כנקודת ציון".`, `You have no saved places yet. Search for a place and press "Save as a place".`)}</p>`
    : `<div class="attach">${favs.map((f) => `<label class="chip tog"><input type="checkbox" data-attach="${f.id}"${f.lots.some((l) => l.lot_id === d.id) ? " checked" : ""}><span class="ms">place</span>${esc(f.label)}</label>`).join("")}</div>`);
  box.onclick = (e) => e.target.closest("#signin") && showAccount();
  box.onchange = (e) => {
    const id = e.target.dataset.attach, on = e.target.checked;
    (on ? api(`/api/favorites/${id}/lots`, "POST", { lot_id: d.id }) : api(`/api/favorites/${id}/lots/${encodeURIComponent(d.id)}`, "DELETE"))
      .then(loadMe, () => (e.target.checked = !on));
  };
}

const AUTH_ERR = { 401: L("שם משתמש או סיסמה שגויים.", "Wrong username or password."), 409: L("שם המשתמש הזה תפוס.", "That username is taken.") };
function showAccount(msg = "") {
  state.lot = null; sync(); select(null);
  panel.innerHTML = `<button id="close" class="icon-btn" aria-label="${L("סגירה", "Close")}"><span class="ms">close</span></button>` + (me ? `
    <h2>${L("שלום, ", "Hello, ")}${esc(me.username)}</h2>
    <h3>${L("נקודות הציון שלי", "My places")}</h3>
    ${favs.length ? `<ol class="favs">${favs.map((f, i) => `<li>
      <div class="row">
        <button class="go" data-place="${i}"><span class="ms">place</span>${esc(f.label)}</button>
        <button class="icon-btn" data-rename="${i}" aria-label="${esc(L(`שינוי השם של ${f.label}`, `Rename ${f.label}`))}" title="${L("שינוי שם", "Rename")}"><span class="ms">edit</span></button>
        <button class="icon-btn" data-del="${i}" aria-label="${esc(L(`מחיקת ${f.label}`, `Delete ${f.label}`))}" title="${L("מחיקה", "Delete")}"><span class="ms">delete</span></button>
      </div>
      ${f.lots.length ? `<ul class="lots">${f.lots.map((l) => `<li class="lot">
        <button class="go" data-lot="${esc(l.lot_id)}"><span class="ms">local_parking</span>${esc(l.name)}</button>
        <button class="icon-btn" data-unpin="${i}" data-lot-id="${esc(l.lot_id)}" aria-label="${esc(L(`הסרת ${l.name} מ${f.label}`, `Remove ${l.name} from ${f.label}`))}"><span class="ms">close</span></button></li>`).join("")}</ul>`
        : `<p class="hint">${L(`אין עדיין חניונים מועדפים. פתחו חניון וסמנו את "${esc(f.label)}".`, `No favorite lots yet. Open a lot and tick "${esc(f.label)}".`)}</p>`}
    </li>`).join("")}</ol>` : `<p class="sub">${L("עוד אין לכם נקודות ציון. הוסיפו כתובת, למשל הבית או העבודה.", "You have no saved places yet. Add an address, such as home or work.")}</p>`}
    <form class="add" id="addPlace">
      <input name="q" required placeholder="${L("כתובת או מקום, למשל דיזנגוף 50", "Address or place, e.g. Dizengoff 50")}" aria-label="${L("הוספת נקודת ציון: כתובת או מקום", "Add a place: address or place name")}">
      <button class="btn primary"><span class="ms">add</span>${L("הוספה", "Add")}</button>
    </form>
    <p class="note red" id="err" hidden></p>
    <div class="btns"><button class="btn" id="logout"><span class="ms">logout</span>${L("התנתקות", "Sign out")}</button></div>` : `
    <h2>${L("החשבון שלי", "My account")}</h2>
    <p class="sub">${esc(msg || L("התחברו כדי לשמור נקודות ציון וחניונים מועדפים לכל אחת.", "Sign in to save places, and favorite lots for each."))}</p>
    <form class="form" id="auth">
      <label>${L("שם משתמש", "Username")}<input name="username" required minlength="3" maxlength="32" pattern="[\\p{L}\\p{N}_.\\-]+" title="${L("אותיות, ספרות, _ . -", "Letters, digits, _ . -")}" autocomplete="username"></label>
      <label>${L("סיסמה", "Password")}<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="current-password"></label>
      <p class="note red" id="err" hidden></p>
      <div class="btns"><button class="btn primary" value="login">${L("התחברות", "Sign in")}</button><button class="btn" value="register">${L("הרשמה", "Register")}</button></div>
    </form>`);
  panel.hidden = false; list.hidden = true; panel.dataset.view = "me";
  $("#listBtn").setAttribute("aria-pressed", "false");
  const fail = (text) => Object.assign($("#err"), { hidden: false, textContent: text });
  $("#close").onclick = () => (panel.hidden = true);
  $("#logout")?.addEventListener("click", async () => { await api("/api/auth/logout", "POST"); await loadMe(); showAccount(); });
  $("#auth")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await api(`/api/auth/${e.submitter.value}`, "POST", Object.fromEntries(new FormData(e.target))); await loadMe(); showAccount(); }
    catch (err) { fail(AUTH_ERR[err.status] ?? L("משהו השתבש. נסו שוב.", "Something went wrong. Try again.")); }
  });
  $("#addPlace")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim();
    const { candidates = [] } = await api(`/api/places?q=${encodeURIComponent(q)}`).catch(() => ({}));
    if (!candidates.length) return fail(L("לא נמצא. נסו שם מקום, או רחוב ומספר בית.", "Not found. Try a place name, or a street and house number."));
    await addPlace(candidates[0], q); // named as typed; rename any time
    showAccount();
  });
}
panel.addEventListener("click", async (e) => {
  const t = (k) => e.target.closest(`[data-${k}]`)?.dataset;
  const f = (k) => favs[+t(k)[k]];
  if (t("place")) { state.alts = []; const p = f("place"); goTo({ label: p.label, lat: p.lat, lng: p.lng }); }
  if (t("lot")) openLot(t("lot").lot);
  if (t("rename")) {
    const name = prompt(L("שם חדש לנקודת הציון", "New name for this place"), f("rename").label)?.trim();
    if (name) { await api(`/api/favorites/${f("rename").id}`, "PATCH", { label: name }); await loadMe(); showAccount(); }
  }
  if (t("del") && confirm(L(`למחוק את "${f("del").label}" ואת החניונים ששמרתם לידה?`, `Delete "${f("del").label}" and the lots you saved for it?`))) { await api(`/api/favorites/${f("del").id}`, "DELETE"); await loadMe(); showAccount(); }
  if (t("unpin")) { await api(`/api/favorites/${f("unpin").id}/lots/${encodeURIComponent(t("unpin").lotId)}`, "DELETE"); await loadMe(); showAccount(); }
});
// --- my settings: discounts and car, saved in this browser; prices, lots and the street card follow them
const PREFS = ["res", "zone", "cp", "bus", "h", "acc", "moto", "walk"], ZONES = [1, 2, 4, 6, 7, 9, 10, 12, 13], HEIGHTS = ["1.8", "1.9", "2", "2.1", "2.2"];
function setLabel() {
  const parts = [state.zone ? `${L("אזור", "Zone")} ${state.zone}` : state.res && L("תושב/ת", "Resident"), state.cp && L("סנטרל פארק", "Central Park"),
    state.bus && L("פנגו + אוטובוס", "Pango + bus"), state.h && L(`עד ${(+state.h).toFixed(1)} מ׳`, `≤ ${(+state.h).toFixed(1)} m`), state.acc && L("תג נכה", "Disabled badge"), state.moto && L("אופנוע", "Motorcycle"),
    state.walk === "far" && L("הולך/ת רחוק", "Walks far"), state.walk === "near" && L("חונה קרוב", "Parks close")].filter(Boolean);
  $("#setTxt").textContent = parts.length ? parts.join(" · ") : L("ההגדרות שלי", "My settings");
  $("#setBtn").classList.toggle("on", parts.length > 0);
}
function showSettings() {
  state.lot = null; sync(); select(null);
  const opt = (v, t, cur) => `<option value="${v}"${String(cur) === String(v) ? " selected" : ""}>${t}</option>`;
  const box = (k, icon, t, sub) => `<label><input type="checkbox" name="${k}"${state[k] ? " checked" : ""}${k === "res" && state.zone ? " disabled" : ""}><span class="ms">${icon}</span><span>${t}<small>${sub}</small></span></label>`;
  panel.innerHTML = `<button id="close" class="icon-btn" aria-label="${L("סגירה", "Close")}"><span class="ms">close</span></button>
    <h2>${L("ההגדרות שלי", "My settings")}</h2>
    <p class="sub">${L("המחירים והחניונים מוצגים לפיהן. נשמר בדפדפן הזה.", "Prices and lots are shown for these. Saved in this browser.")}</p>
    <form class="prefs" id="prefs">
      <fieldset><legend>${L("ההנחות שלי", "My discounts")}</legend>
        <label><span class="ms">badge</span><span>${L("תו חניה אזורי", "Residential parking permit")}<small>${L("כחול-לבן חינם באזור התו", "Blue-white parking is free in your zone")}</small></span>
          <select name="zone">${opt("", L("אין", "None"), state.zone)}${ZONES.map((z) => opt(z, `${L("אזור", "Zone")} ${z}`, state.zone)).join("")}</select></label>
        ${box("res", "home", L("תושב/ת תל אביב-יפו", "Tel Aviv-Yafo resident"), L("מחיר תושב בחניוני אחוזות החוף", "Resident prices at Ahuzot HaHof lots"))}
        ${box("cp", "smartphone", L("אפליקציית סנטרל פארק", "Central Park app"), L("מחיר מוזל בחניוני סנטרל פארק", "Lower prices at Central Park lots"))}
        ${box("bus", "directions_bus", L("פנגו/סלו + אוטובוס", "Pango/Cello + bus"), L("הנחה בחניונים כשנוסעים באוטובוס בת״א באותו יום", "Lot discounts when you ride a Tel Aviv bus the same day"))}
      </fieldset>
      <fieldset><legend>${L("הרכב שלי", "My car")}</legend>
        <label><span class="ms">height</span><span>${L("גובה הרכב", "Car height")}<small>${L("מסתיר חניונים נמוכים יותר", "Hides lots with a lower limit")}</small></span>
          <select name="h">${opt("", L("לא משנה", "Any"), state.h)}${HEIGHTS.map((h) => opt(h, L(`עד ${(+h).toFixed(1)} מ׳`, `up to ${(+h).toFixed(1)} m`), state.h)).join("")}</select></label>
        ${box("acc", "accessible", L("תג נכה", "Disabled parking badge"), L("רק חניונים מונגשים", "Only accessible lots"))}
        ${box("moto", "two_wheeler", L("אופנוע", "Motorcycle"), L("חניות אופנועים ברחוב על המפה", "Street motorcycle bays on the map"))}
      </fieldset>
      <fieldset><legend>${L("ההעדפות שלי", "My preferences")}</legend>
        <label><span class="ms">directions_walk</span><span>${L("הליכה", "Walking")}<small>${L("משפיע על ההמלצה", "Shapes the recommendation")}</small></span>
          <select name="walk">${opt("far", L("לא אכפת לי ללכת", "Happy to walk far"), state.walk)}${opt("", L("רגיל", "Normal"), state.walk)}${opt("near", L("כמה שיותר קרוב", "As close as possible"), state.walk)}</select></label>
      </fieldset>
    </form>`;
  panel.hidden = false; list.hidden = true; panel.dataset.view = "settings";
  $("#listBtn").setAttribute("aria-pressed", "false");
  $("#close").onclick = () => (panel.hidden = true);
  $("#prefs").addEventListener("change", (e) => {
    const t = e.target, f = t.form;
    state[t.name] = t.type === "checkbox" ? t.checked : t.value;
    if (t.name === "zone") { state.res = f.res.checked = f.res.checked || !!state.zone; f.res.disabled = !!state.zone; } // a permit means a resident
    try { localStorage.settings = JSON.stringify(Object.fromEntries(PREFS.map((k) => [k, state[k] === true ? "1" : state[k] || ""]))); } catch {}
    setLabel();
    t.name === "moto" ? drawMoto() : load();
  });
}
$("#setBtn").addEventListener("click", () => (panel.hidden || panel.dataset.view !== "settings" ? showSettings() : (panel.hidden = true)));
$("#meBtn").addEventListener("click", () => (panel.hidden || panel.dataset.view !== "me" ? showAccount() : (panel.hidden = true)));

// language: reload with the other one, so every view is rebuilt from the same code path
$("#langBtn").addEventListener("click", () => {
  const next = EN ? "he" : "en";
  try { localStorage.lang = next; } catch {}
  const u = new URL(location.href);
  u.searchParams.set("lang", next);
  location.href = u;
});

// --- init from URL (deep links from the MCP land here)
showWhen();
$("#dur").value = [...$("#dur").options].some((o) => o.value === state.dur) ? state.dur : ($("#dur").add(new Option(`${state.dur} ${L("דק׳", "min")}`, state.dur)), state.dur);
for (const k of ["ev", "cov"]) $("#" + k).checked = state[k];
setLabel();
state.moto && drawMoto();
load();
loadMe().then(() => state.lot && openLot(state.lot)); // after loadMe: the lot card shows the user's places
