import "https://cdn.jsdelivr.net/npm/@m3e/web@2.14.1/dist/all.min.js"; // Material 3 Expressive components (<m3e-*>)
import { Map, Marker, Popup, NavigationControl, GeolocateControl } from "https://cdn.jsdelivr.net/npm/maplibre-gl@6.23.1/dist/maplibre-gl.mjs";

const $ = (s) => document.querySelector(s);
const EN = document.documentElement.lang === "en"; // set by the inline script in index.html before first paint
const L = (he, en) => (EN ? en : he);
const LANG = EN ? "en" : "he";
// static markup carries its English next to the Hebrew: data-en (text), data-en-aria-label / -title / -placeholder
if (EN) {
  document.title = "Tel Aviv parking";
  $("meta[name=description]").content = "Map of Tel Aviv-Yafo parking lots (Ahuzot HaHof, Central Park, Green Parking) with an estimated price for your day and time, live availability and offers.";
  document.querySelectorAll("[data-en]").forEach((e) => (e.textContent = e.dataset.en));
  for (const a of ["aria-label", "title", "placeholder", "clear-label", "handle-label"]) document.querySelectorAll(`[data-en-${a}]`).forEach((e) => e.setAttribute(a, e.getAttribute(`data-en-${a}`)));
}
const P = new URL(location.href).searchParams;
// "my settings" (filters: EV charging, covered; discounts: resident, permit zone, Central Park app, Pango/Cello + bus; my car: height, disabled badge, motorcycle)
// belong to the user, not the search: saved in this browser; a link's res/zone/... override them for that visit only
const SAVED = (() => { try { return JSON.parse(localStorage.settings ?? "{}"); } catch { return {}; } })();
const mine = (k) => (P.has(k) ? P.get(k) : SAVED[k] ?? "");
const state = { lot: P.get("lot"), when: P.get("when") ?? "", dur: P.get("dur") ?? "120", res: mine("res") === "1" || !!mine("zone"), bus: mine("bus") === "1", cp: mine("cp") === "1", zone: mine("zone"),
  ev: mine("ev") === "1", cov: mine("cov") === "1", acc: mine("acc") === "1", h: mine("h"), moto: mine("moto") === "1", walk: mine("walk"), center: null, view: "list", shown: 0, results: [], street: null, best: null, alts: [] };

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
const endDay = (s, mins) => fmt(Date.parse(s + ":00Z") + mins * 6e4);
const DUR = L({ 60: "שעה", 120: "שעתיים", 180: "3 שעות", 240: "4 שעות", 480: "8 שעות", 720: "12 שעות", 1440: "יממה" },
  { 60: "1 hour", 120: "2 hours", 180: "3 hours", 240: "4 hours", 480: "8 hours", 720: "12 hours", 1440: "24 hours" });
const durText = (d) => DUR[d] ?? `${d} ${L("דק׳", "min")}`;
const forTime = (d) => { const t = durText(d); return /^\d/.test(t) ? `ל-${t}` : `ל${t}`; };
const icon = (name, attrs = "") => `<m3e-icon name="${name}"${attrs}></m3e-icon>`;
const iconBtn = (name, label, attrs) => `<m3e-icon-button aria-label="${esc(label)}" title="${esc(label)}" ${attrs}>${icon(name)}</m3e-icon-button>`;
const note = (cls, ic, text) => `<p class="note ${cls}">${icon(ic)}<span>${text}</span></p>`;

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

// --- the view: one header and one body, shown in the bottom sheet (phone) or the side pane (computer)
const sheet = $("#sheet"), pane = $("#pane"), vh = $("#vh"), vb = $("#vb"), wide = matchMedia("(min-width: 840px)");
const PEEK = 0, HALF = 1, FULL = 2; // the sheet's detents, see index.html
let level = PEEK;
function dock() {
  pane.hidden = !wide.matches;
  (wide.matches ? pane : sheet).append(vh, vb);
  wide.matches ? sheet.hide() : sheet.show(level);
}
wide.addEventListener("change", dock);
new ResizeObserver(() => document.documentElement.style.setProperty("--sheet-h", `${sheet.offsetHeight}px`)).observe(sheet);
// at: how far to raise the sheet; leave out for a redraw in place
function view(name, title, sub, body, at) {
  const fresh = at != null || state.view !== name;
  state.view = name;
  vh.innerHTML = `<div class="head"><div><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ""}</div>${name === "list" ? "" : iconBtn("close", L("סגירה", "Close"), 'id="close"')}</div>`;
  vb.innerHTML = body;
  if (!fresh) return;
  vb.scrollTop = 0;
  const inner = sheet.shadowRoot?.querySelector(".body"); // the sheet scrolls inside its shadow root
  if (inner) inner.scrollTop = 0;
  level = at ?? level;
  if (!wide.matches) sheet.show(level);
}
vh.addEventListener("click", (e) => {
  if (e.target.closest("#close")) return closeView();
  if (!wide.matches && sheet.offsetHeight < 160) sheet.show((level = HALF)); // a tap on the peeking header opens it
});
function closeView() {
  state.lot = null; sync(); select(null);
  showList(state.center ? HALF : PEEK);
}
let toastT;
function toast(text) {
  $("#toast").textContent = text;
  $("#toast").classList.add("on");
  clearTimeout(toastT);
  toastT = setTimeout(() => $("#toast").classList.remove("on"), 4000);
}
// a small question: resolves to true, to the typed text when `value` is given, or to null when cancelled
function ask(title, { text = "", value, ok }) {
  const box = $("#ask");
  $("#askT").textContent = title;
  $("#askB").innerHTML = value == null ? `<p>${esc(text)}</p>` : `<input id="askI" maxlength="100" aria-label="${esc(title)}" value="${esc(value)}">`;
  $("#askOk").textContent = ok;
  return new Promise((done) => {
    let answer = null;
    const yes = () => { answer = value == null ? true : $("#askI").value.trim() || null; box.hide(); };
    $("#askOk").onclick = yes;
    $("#askNo").onclick = () => box.hide();
    if (value != null) $("#askI").onkeydown = (e) => e.key === "Enter" && yes();
    box.addEventListener("closed", () => done(answer), { once: true });
    box.show();
  });
}

// --- map
// liberty (OpenStreetMap data) recoloured after today's Google Maps: pale land, blue-grey streets, no shop icons, labels in the page's language
const dark = matchMedia("(prefers-color-scheme: dark)");
const MAPS = {
  light: { land: "#f4f3f1", block: "#efedea", green: "#cfeed8", sand: "#f7ecd0", water: "#96d9ec", house: "#e6e4e0", minor: "#dbe1e8", mid: "#c6d1dc", major: "#b3c2d1", fast: "#93a8bd", rail: "#cfcdca", text: "#4a5563", sea: "#1c6a80", halo: "#ffffff" },
  dark: { land: "#1d2229", block: "#20262e", green: "#1e3a2b", sand: "#2f2c24", water: "#0f3a4a", house: "#282f38", minor: "#36404b", mid: "#435060", major: "#506072", fast: "#667a91", rail: "#39424c", text: "#b4c0cd", sea: "#7cc3d8", halo: "#1d2229" },
};
const MAP_NAME = ["coalesce", ["get", EN ? "name:en" : "name:he"], ...(EN ? [["get", "name_en"], ["get", "name:latin"]] : []), ["get", "name"]];
function paint(style, c) {
  const road = (id) => (/rail/.test(id) ? c.rail : /motorway/.test(id) ? c.fast : /trunk_primary/.test(id) ? c.major : /secondary|link/.test(id) ? c.mid : c.minor);
  const layers = style.layers.filter((l) => !/building-3d|poi_r|natural_earth|pattern|wetland|casing|hatching|park_outline|shield/.test(l.id)).map((l) => {
    const p = { ...l.paint }, src = l["source-layer"];
    if (l.type === "background") p["background-color"] = c.land;
    else if (l.type === "symbol") {
      const water = /water/.test(src ?? "");
      Object.assign(p, { "text-color": water ? c.sea : c.text, "text-halo-color": water ? c.water : c.halo, "text-halo-width": 1.5, "text-halo-blur": 0 });
      return { ...l, paint: p, layout: { ...l.layout, ...(l.layout?.["text-field"] && { "text-field": MAP_NAME, "text-transform": "none", "text-letter-spacing": 0 }) } };
    } else if (l.type === "line") {
      if (src === "waterway") p["line-color"] = c.water;
      if (src === "transportation") p["line-color"] = road(l.id);
      if (src === "boundary") p["line-color"] = c.rail;
    } else if (l.type === "fill") {
      delete p["fill-outline-color"];
      p["fill-color"] = src === "water" ? c.water : src === "building" ? c.house : /sand/.test(l.id) ? c.sand : /residential|school|hospital|aeroway/.test(l.id) ? c.block : c.green;
      if (/park|landcover/.test(src)) p["fill-opacity"] = 1;
    }
    return { ...l, paint: p };
  });
  return { ...style, layers };
}
let styled = false;
const drawMap = () => ((styled = false), map.setStyle("https://tiles.openfreemap.org/styles/liberty", { diff: false, transformStyle: (_, next) => paint(next, MAPS[dark.matches ? "dark" : "light"]) }));
// no WebGL (an old phone, a locked-down browser): the list, prices and search still work
const map = (() => {
  try { return new Map({ container: "map", center: [34.78, 32.075], zoom: 13, maxPitch: 0, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: true } }); }
  catch { $("#map").innerHTML = `<div class="nomap">${icon("map")}<p>${L("הדפדפן הזה לא מציג את המפה. הרשימה והחיפוש עובדים כרגיל.", "This browser can't show the map. The list and search work as usual.")}</p></div>`; return null; }
})();
const corner = EN ? "bottom-right" : "bottom-left"; // opposite the side pane
let geo;
if (map) {
  drawMap();
  dark.addEventListener("change", drawMap);
  map.on("style.load", () => { styled = true; drawMoto(); });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), corner);
  geo = new GeolocateControl({ positionOptions: { enableHighAccuracy: true } });
  map.addControl(geo, corner);
  geo.on("geolocate", (e) => atMe(e.coords));
  geo.on("error", noFix);
  const far = () => map.getContainer().classList.toggle("far", map.getZoom() < 14);
  map.on("zoom", far);
  far();
}
function atMe(c) { pin?.remove(); state.center = { lat: c.latitude, lng: c.longitude, label: L("המיקום שלי", "My location") }; state.alts = []; state.shown = 0; load().then(() => showList(HALF)); }
function noFix() { toast(L("לא קיבלנו את המיקום. אשרו גישה למיקום בדפדפן, או חפשו כתובת.", "No location. Allow location access in the browser, or search an address.")); }
$("#loc").addEventListener("click", () => (geo ? geo.trigger() : navigator.geolocation?.getCurrentPosition((e) => atMe(e.coords), noFix)));
let pin, pins = [];

// plates are decorative for assistive tech: the list is the accessible way to the same lots
const plateHtml = (l, extra = "", attrs = "") => `<span class="plate ${tier(l)}${extra}" dir="ltr"${attrs}>${esc(face(l))}${liveOf(l) ? `<i class="live ${liveOf(l)}"></i>` : ""}</span>`;
function drawPins() {
  if (!map) return;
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

let loads = 0, failed = false;
async function load() {
  const n = ++loads; // quick taps on the time fire fast: only the latest answer may draw
  const extra = state.center ? { lat: state.center.lat, lng: state.center.lng, max_walk: 100000 } : {};
  const r = await fetch(`/api/search?${qs(extra)}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  if (n !== loads) return;
  failed = !r;
  if (r) {
    // in pass mode the result's "price" is the pass, so plates, colours and the list need no second code path
    state.results = (r.results ?? []).map((x) => (x.subscription ? { ...x, price_ils: monthly(x.subscription), price_basis: "tariff", open_whole_stay: true } : x));
    state.street = r.street ?? null;
    state.best = r.best ?? null;
    drawPins();
    if (state.street && state.center) loadZones(state.center);
  }
  if (state.view === "list") showList();
  if (state.view === "lot") openLot(state.lot, false);
}

const PAGE = 40; // rows added at a time: 324 components at once stall a phone
const near = () => (state.center ? state.results.filter((l) => l.distance_m != null && l.distance_m <= 1000) : state.results);
const meters = (l) => `${l.distance_m} ${L("מ׳", "m")}`;
const rowHtml = (l) => `<m3e-list-action data-id="${esc(l.id)}">${plateHtml(l, "", ' slot="leading"')}<span class="nm"><bdi>${esc(l.name)}</bdi></span>
  <span slot="supporting-text">${esc(OPERATOR[l.operator] ?? l.operator)}</span>
  <span slot="trailing" class="tail">${l.distance_m != null ? `<span>${meters(l)}</span>` : ""}${liveOf(l) ? `<span class="status ${liveOf(l)}-c">${LIVE[liveOf(l)]}</span>` : ""}</span></m3e-list-action>`;
function showList(at) {
  const c = state.center, rows = near();
  if (!loads || (!rows.length && !failed && !state.results.length)) return view("list", L("חניונים בתל אביב", "Tel Aviv parking"), L("טוען מחירים", "Loading prices"), `<div class="wait"><m3e-loading-indicator></m3e-loading-indicator></div>`, at);
  if (failed && !state.results.length) {
    view("list", L("המחירים לא נטענו", "Prices didn't load"), "", `<div class="card"><p>${L("בדקו את החיבור לאינטרנט ונסו שוב.", "Check your internet connection and try again.")}</p><p class="row" style="margin-top:12px"><m3e-button variant="tonal" id="retry">${L("ניסיון נוסף", "Try again")}</m3e-button></p></div>`, at ?? HALF);
    return;
  }
  const title = c ? `${L("חניה ליד", "Parking near")} <bdi>${esc(c.label)}</bdi>` : L(`${rows.length} חניונים`, `${rows.length} parking lots`);
  const sub = c ? L(`${rows.length} חניונים עד קילומטר, מהזול ליקר`, `${rows.length} lots within 1 km, cheapest first`) : L("מהזול ליקר, לפי הזמן שבחרתם", "Cheapest first, for the time you chose");
  const tools = c ? `<div class="row pad" style="margin-bottom:12px">${savedPlace(c) ? `<m3e-chip>${icon("check_circle", ' slot="icon"')}${L("שמור במקומות שלך", "Saved to your places")}</m3e-chip>`
    : `<m3e-assist-chip id="savePlace">${icon("add", ' slot="icon"')}${L("שמירת המקום", "Save this place")}</m3e-assist-chip>`}
    ${state.alts.length ? `<span class="sub">${L("או אולי:", "Or maybe:")}</span>${state.alts.map((a, i) => `<m3e-assist-chip data-alt="${i}">${esc(a.label)}</m3e-assist-chip>`).join("")}` : ""}</div>` : "";
  state.shown = Math.max(state.shown, PAGE);
  view("list", title, sub, tools + (c && state.best ? bestCard(state.best) : "") + (c && state.street ? streetCard(state.street) : "")
    + (rows.length ? `<m3e-action-list id="items" variant="segmented">${rows.slice(0, state.shown).map(rowHtml).join("")}</m3e-action-list><div id="more" style="height:1px"></div>`
      : `<div class="card">${c ? L("אין חניונים ידועים עד קילומטר מכאן. חפשו כתובת אחרת, או בדקו את הסינון בהגדרות.", "No known lots within 1 km. Search another address, or check the filters in settings.") : L("אף חניון לא מתאים לסינון שבהגדרות.", "No lot matches the filters in settings.")} <button class="link" data-settings>${L("לשינוי ההגדרות", "Change settings")}</button></div>`), at);
  if (rows.length > state.shown) moreSeen.observe($("#more"));
}
const moreSeen = new IntersectionObserver((es) => {
  if (!es.some((e) => e.isIntersecting)) return;
  moreSeen.disconnect();
  const rows = near(), from = state.shown;
  $("#items")?.insertAdjacentHTML("beforeend", rows.slice(from, (state.shown += PAGE)).map(rowHtml).join(""));
  if ($("#more") && rows.length > state.shown) moreSeen.observe($("#more"));
});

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
  if (state.view === "list") showList();
}
const nums = (r) => `<bdi dir="ltr">${r.from === r.to ? r.from : `${r.from}–${r.to}`}</bdi>`;
// "details" of the street card: short sections with an icon each, coloured pills instead of sentences
const sec = (ic, title, body) => `<section class="sec"><h3>${icon(ic)}${title}</h3>${body}</section>`;
const pill = (cls, text) => `<span class="pill ${cls}">${text}</span>`;
function hoursBlock(s) {
  const free = pill("t1", L("חינם", "Free"));
  if (s.permit === "own_zone") return `<p>${free} ${L("עם התו שלך, בכל יום ובכל שעה", "with your permit, every day, at any hour")}</p>`;
  const paid = pill("t2", L(`₪${s.rate_ils_per_hour.toFixed(2)} לשעה`, `₪${s.rate_ils_per_hour.toFixed(2)} / hour`));
  const rows = [[L("א׳–ה׳", "Sun–Thu"), `08:00–${PAID_TO[s.area]}`, paid], [L("ו׳ וערבי חג", "Fri, holiday eves"), "08:00–17:00", paid], [L("שבת וחג", "Shabbat, holidays"), L("כל היום", "all day"), free]];
  return `<table>${rows.map(([d, t, p]) => `<tr><th scope="row">${d}</th><td><bdi dir="ltr">${t}</bdi></td><td>${p}</td></tr>`).join("")}</table>
    <p class="muted">${s.permit === "other_zone" ? L("עם תו לאזור אחר: שעתיים ביום חינם, ואז המחיר הזה. ", "With a permit for another zone: 2 free hours a day, then this price. ") : ""}${L("מחוץ לשעות האלה החניה חינם.", "Outside these hours parking is free.")}</p>`;
}
function zonesBlock(z) {
  const all = new Set([...z.odd, ...z.even].map((r) => r.zone)), name = esc(L(z.street, z.street_en));
  const chip = (r) => `<span class="pill ${r.zone === +state.zone ? "t1" : "sign"}">${L("אזור", "Zone")} ${r.zone}${all.size > 1 ? `, ${nums(r)}` : ""}</span>`;
  if (all.size === 1) return `<p>${L(`כל רחוב ${name} נמצא ב`, `All of ${name} is in `)}${chip((z.odd[0] ?? z.even[0]))}</p>`;
  const side = (rs, label) => (rs.length ? `<div class="side"><span>${label}</span><span class="row" style="gap:4px">${rs.map(chip).join("")}</span></div>` : "");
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
const lotLine = (l) => `${ils(l.price_ils)}, ${l.distance_m} ${L("מ׳ הליכה", "m walk")}`;
function bestCard(b) {
  const badge = `<m3e-shape name="12-sided-cookie">${icon("recommend")}</m3e-shape>`, head = L("הכי משתלם לך, לפי מחיר והליכה", "Best for you, by price and walk");
  if (b.kind === "lot") return `<button class="card best" data-id="${esc(b.lot.id)}">${badge}<span>${head}</span><span><b><bdi>${esc(b.lot.name)}</bdi></b>${lotLine(b.lot)}</span></button>`;
  return `<div class="card best">${badge}<span>${head}</span><span><b>${L("קודם לנסות ברחוב", "Try the street first")}</b>${L("כחול-לבן", "Blue-white")}, ${ils(state.street.price_ils)}, ${L("סיכוי", "chance")} ~${esc(state.street.chance_pct)}%</span>
    ${b.lot ? `<button class="link" data-id="${esc(b.lot.id)}">${L("אין מקום? ", "No spot? ")}<bdi>${esc(b.lot.name)}</bdi>, ${lotLine(b.lot)}</button>` : ""}</div>`;
}
const setUp = () => `<button class="link" data-settings>${state.res ? L("מה אזור התו שלך?", "What's your permit zone?") : L("יש לך תו חניה?", "Have a parking permit?")}</button>`;
// one line: what this stay costs the user, per "my discounts"
function streetLine(s) {
  if (s.permit === "own_zone") return L("חינם עם התו שלך, בכל שעה", "Free with your permit, at any hour");
  if (!s.paid_minutes) return L("ללא תשלום בשעות האלה", "No charge at these hours");
  if (s.permit === "other_zone") return L(`שעתיים ביום חינם, אחר כך ₪${s.rate_ils_per_hour.toFixed(2)} לשעה`, `2 free hours a day, then ₪${s.rate_ils_per_hour.toFixed(2)} per hour`) + (state.zone ? "" : `<br>${setUp()}`);
  return L(`₪${s.rate_ils_per_hour.toFixed(2)} לשעה`, `₪${s.rate_ils_per_hour.toFixed(2)} per hour`) + `<br>${setUp()}`;
}
const streetCard = (s) => `<div class="card street"><div class="top">
  <span class="plate sign" style="font-size:17px" dir="ltr">${esc(ils(s.price_ils))}</span>
  <span><b>${L("ברחוב, כחול-לבן", "Street, blue-white")}</b><span class="sub">${L("אזור", "Zone")} ${esc(s.zone)}. ${streetLine(s)}</span></span>
  <span class="tail"><span class="status ${s.chance_pct >= 50 ? "free" : s.chance_pct >= 25 ? "few" : "full"}-c">${L("סיכוי", "Chance")} ~${esc(s.chance_pct)}%</span><span>${L("הערכה", "estimate")}</span></span></div>
  ${state.zones && myStretch(state.zones) ? `<p class="mine" style="margin-top:8px">${myStretch(state.zones)}</p>` : ""}
  <details><summary>${L("מתי, איפה ואיך משלמים", "When, where and how to pay")}</summary>
    ${sec("schedule", L("מתי משלמים", "When you pay"), hoursBlock(s))}
    ${state.zones ? sec("place", L("אזורים לאורך הרחוב", "Zones along the street"), zonesBlock(state.zones)) : ""}
    ${s.permit === "own_zone" ? "" : sec("smartphone", L("איך משלמים", "How to pay"), `<p>${L("בפנגו או בסלו, לפי דקה, מהדקה הראשונה.", "With Pango or Cello, per minute, from the first minute.")}${s.permit === "other_zone" ? L(" גם בשעתיים החינמיות צריך להפעיל חניה.", " Start a parking session even in your 2 free hours.") : ""}</p>`)}
    ${sec("info", L("הסיכוי למצוא מקום", "Chance of a spot"), `<p>${L(`הערכה לפי היום והשעה${s.live_lots ? `, ולפי התפוסה עכשיו ב-${esc(s.live_lots)} חניונים קרובים` : ""}. לא נתון חי מהרחוב.`,
      `An estimate from the day and time${s.live_lots ? `, and from how full ${esc(s.live_lots)} nearby lots are right now` : ""}. Not live street data.`)}</p>`)}
    <div style="height:12px"></div>${note("t2", "warning", L("התמרור בתחילת הרחוב קובע: חלק מהרחובות מיועדים לבעלי תו האזור בלבד, ובחלק השעות שונות.", "The sign at the start of the street decides: some streets are for zone permit holders only, and some have other hours."))}
  </details></div>`;

// published facts only; a missing field means unknown, so nothing is said about it
function features(d) {
  const f = [d.spaces && ["local_parking", `${d.spaces} ${L("מקומות", "spaces")}`], d.ev_chargers && ["ev_station", `${L("עמדות טעינה:", "EV chargers:")} ${d.ev_chargers}`],
    d.height_m && ["height", `${L("עד גובה", "Up to")} ${d.height_m} ${L("מ׳", "m high")}`], d.covered && ["garage", L("מקורה", "Covered")], d.accessible && ["accessible", L("מונגש לנכים", "Wheelchair accessible")]].filter(Boolean);
  return f.length ? `<div class="facts">${f.map(([ic, t]) => `<span>${icon(ic)}${esc(t)}</span>`).join("")}</div>` : "";
}

// street motorcycle bays (city GIS layer 951, public/moto.json): a map layer, not lots. Runs again after every style load
let moto, motoWired = false;
async function drawMoto() {
  if (state.moto && !moto) moto = await fetch("/moto.json").then((r) => r.json()).catch(() => ((state.moto = false), undefined));
  if (!styled) return;
  if (map.getLayer("moto")) return map.setLayoutProperty("moto", "visibility", state.moto ? "visible" : "none");
  if (!state.moto || !moto) return;
  map.addSource("moto", { type: "geojson", data: { type: "FeatureCollection", features: moto.map((b) => ({ type: "Feature", properties: b, geometry: { type: "Point", coordinates: [b.lng, b.lat] } })) } });
  map.addLayer({ id: "moto", type: "circle", source: "moto", paint: { "circle-color": "#7b1fa2", "circle-stroke-color": "#fff", "circle-stroke-width": 1.5,
    "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 3, 17, 9] } });
  if (motoWired) return;
  motoWired = true;
  map.on("click", "moto", (e) => {
    const p = e.features[0].properties;
    new Popup().setLngLat(e.lngLat).setHTML(`<b>${L("חניית אופנועים", "Motorcycle parking")}</b><br>${esc(p.address)}${p.spaces ? `<br>${esc(p.spaces)} ${L("מקומות", "spaces")}` : ""}<br>${L("חינם, ברחוב", "Free, on the street")}`).addTo(map);
  });
  map.on("mouseenter", "moto", () => (map.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", "moto", () => (map.getCanvas().style.cursor = ""));
}

async function openLot(id, fly = true) {
  state.lot = id; sync(); select(id);
  const r = await fetch(`/api/lots/${encodeURIComponent(id)}?${qs()}`).catch(() => null);
  if (state.lot !== id) return; // another lot was opened meanwhile
  if (!r?.ok) { if (fly) toast(L("פרטי החניון לא נטענו. נסו שוב.", "The lot's details didn't load. Try again.")); return; }
  const d = await r.json(), q = d.quote;
  const offer = (o) => q.applied_offers.includes(o.id) ? note("t1", "local_offer", `${L("ההטבה חלה עליכם: ", "This offer applies to you: ")}${esc(o.title[LANG])}`)
    : q.potential_offers.includes(o.id) ? note("t2", "local_offer", `${L("אפשר לחסוך: ", "You could save: ")}${esc(o.title[LANG])}`) : "";
  const restricted = d.sign && !d.sign.free && d.operator === "ahuzot", op = OPERATOR[d.operator] ?? d.operator;
  const ms = subOf() && d.subscriptions?.filter((s) => s.type === subOf()).sort((a, b) => monthly(a) - monthly(b))[0]; // pass mode: the pass is the headline
  const live = liveOf(d) ? `<span class="now ${liveOf(d)}-c" title="${L("עודכן ב-", "Updated at ")}${esc(d.live.updated.slice(11))}">${LIVE[liveOf(d)]}${d.live.free ? L(` (כ-${esc(d.live.free)})`, ` (about ${esc(d.live.free)})`) : ""}, ${esc(d.live.updated.slice(11))}</span>` : "";
  const end = endDay(q.start, q.duration_minutes), mins = (b) => (Date.parse(b.to + ":00Z") - Date.parse(b.from + ":00Z")) / 6e4;
  const hero = ms ? `<div class="hero ${subTier(monthly(ms))}"><div class="up"><div class="price" dir="ltr">${ils(monthly(ms))}</div>${live}</div>
      <p class="per">${SUBNAME[ms.type]}, ${L("לחודש", "per month")}${ms.hours ? `, <span dir="ltr">${esc(ms.hours)}</span>` : ""}</p></div>`
    : `<div class="hero ${tier(q)}"><div class="up"><div class="price${q.price_ils > 0 && q.price_basis !== "municipal_data_unverified" ? "" : " words"}"${q.price_ils > 0 ? ' dir="ltr"' : ""}>${esc(price(q))}</div>${live}</div>
      ${q.price_ils == null ? "" : `<p class="per">${L(`מחיר משוער ${forTime(q.duration_minutes)}`, `Estimated price for ${durText(q.duration_minutes)}`)}${state.res && (d.resident_discount_pct || d.resident_tariffs) ? L(", כולל הנחת תושב/ת תל אביב", ", with the Tel Aviv resident discount") : ""}</p>`}
      <button class="stay" data-when aria-label="${L("שינוי הזמן", "Change the time")}: ${whenText(q.start)}, ${q.start.slice(11)}–${end.slice(11)}"><span class="rail">${(q.breakdown.length ? q.breakdown : [0]).map((b) => `<i style="flex:${b ? mins(b) : 1}"></i>`).join("")}</span>
        <span><b>${q.start.slice(11)}</b>${whenText(q.start)}</span><span><b>${end.slice(11)}</b>${end.slice(0, 10) === q.start.slice(0, 10) ? "" : whenText(end)}</span></button></div>
    ${q.app_price_ils != null && state.cp ? `<div class="split"><div>${L("בקופה", "At the gate")}<b dir="ltr">${ils(q.gate_price_ils)}</b></div><div class="on">${L(`באפליקציית ${esc(op)}`, `In the ${esc(op)} app`)}<b dir="ltr">${ils(q.app_price_ils)}</b></div></div>` : ""}
    ${q.breakdown.length > 1 ? `<div class="card"><table>${q.breakdown.map((b) => `<tr><th scope="row"><bdi dir="ltr">${b.from.slice(11)}–${b.to.slice(11)}</bdi></th><td>${KIND[b.kind]}</td><td>₪${b.price}</td></tr>`).join("")}</table></div>` : ""}`;
  const subRows = (d.subscriptions ?? []).map((s) => `<tr><td>${SUBNAME[s.type]}${s.hours ? ` <span dir="ltr">${esc(s.hours)}</span>` : ""}${s.text ? `<br><small>${esc(s.text)}</small>` : ""}</td>
      <td>${ils(s.price_ils)} ${s.period === "week" ? L("לשבוע", "per week") : L("לחודש", "per month")}</td></tr>`).join("");
  const subsHtml = subRows ? `<h2>${L("מנויים", "Subscriptions")}</h2><div class="rates"><table><tbody>${subRows}</tbody></table></div>
      <p class="pad muted">${d.subscriptions.some((s) => s.source === "city") ? L("המחיר לפי נתוני העירייה וייתכן שאינו עדכני: כדאי לוודא מול החניון.", "Price from city data; it may be out of date: confirm with the lot.") : L("המחיר לפי אתר המפעיל, כולל מע״מ.", "Price from the operator's site, including VAT.")}</p>`
    : d.operator === "ahuzot" ? `<h2>${L("מנויים", "Subscriptions")}</h2><p class="pad muted">${L("אחוזות החוף מציעה הסדר מנוי חודשי בחניוניה (על בסיס מקום פנוי). המחיר אינו מפורסם באתר. ", "Ahuzot HaHof offers a monthly subscription at its lots (subject to free space). The price isn't published online. ")}<a href="https://www.ahuzot.co.il/Parking/?ID=7" target="_blank" rel="noopener">${L("לפרטים", "Details")}</a></p>` : "";
  view("lot", `<bdi>${esc(d.name)}</bdi>`, `${esc(d.address)}<br>${esc(op)}`, `${hero}
    <div class="go"><m3e-button variant="filled" size="medium" href="${esc(d.links.waze)}" target="_blank" rel="noopener">${icon("navigation", ' slot="icon"')}${L("ניווט ב-Waze", "Navigate with Waze")}</m3e-button>
      <m3e-icon-button variant="tonal" size="medium" href="${esc(d.links.google_maps)}" target="_blank" rel="noopener" aria-label="${L("ניווט ב-Google Maps", "Navigate with Google Maps")}" title="Google Maps">${icon("map")}</m3e-icon-button>
      <m3e-icon-button variant="tonal" size="medium" id="share" aria-label="${L("העתקת קישור", "Copy link")}" title="${L("העתקת קישור", "Copy link")}">${icon("link")}</m3e-icon-button></div>
    ${!q.can_enter ? note("t4", "block", L("אין כניסה לחניון בשעה הזו.", "No entry to the lot at this time.")) : !q.open_whole_stay ? note("t4", "block", L("החניון סגור בחלק מזמן החניה, וייתכן שלא תוכלו לצאת.", "The lot is closed for part of your stay, and you may not be able to leave.")) : ""}
    ${d.sign ? note(restricted ? "t4" : "", restricted ? "block" : "info", esc(d.sign[LANG])) : ""}
    ${d.offers.map(offer).join("")}
    ${features(d)}
    ${d.tariffs ? `<h2>${L("תעריף", "Tariff")}</h2><div>${tariffTable(d.tariffs, state.cp && d.app_tariffs)}</div>
      ${d.grace_minutes ? `<p class="pad muted">${L(`עד ${d.grace_minutes} דקות בחניון: חינם`, `Free for up to ${d.grace_minutes} minutes`)}</p>` : ""}
      ${d.resident_discount_pct && state.res ? `<p class="pad muted">${d.resident_discount_pct}% ${L("הנחה לתושבי תל אביב-יפו", "discount for Tel Aviv-Yafo residents")}</p>` : ""}
      ${d.resident_tariffs && state.res ? `<h2>${L("לתושבי תל אביב-יפו", "For Tel Aviv-Yafo residents")}</h2><div>${tariffTable(d.resident_tariffs)}</div>` : ""}
      ${d.tariff_text ? `<details class="pad"><summary>${L("הנוסח המפורסם", "Published text (Hebrew)")}</summary><pre dir="rtl">${esc(d.tariff_text)}</pre></details>` : ""}`
    : d.tariff_text ? `<h2>${L("התעריף המפורסם", "Published tariff (Hebrew)")}</h2><pre dir="rtl">${esc(d.tariff_text)}</pre>` : ""}
    ${subsHtml}
    ${d.hours_text ? `<h2>${L("שעות פעילות", "Opening hours (Hebrew)")}</h2><p class="pad" dir="rtl">${esc(d.hours_text)}</p>` : ""}
    ${d.serves ? `<h2>${L("קרוב אל", "Close to (Hebrew)")}</h2><p class="pad" dir="rtl">${esc(d.serves)}</p>` : ""}
    <div id="attach"></div>
    <p class="fine">${L("המחיר הוא הערכה לפי התעריף שפורסם, והשילוט בחניון קובע. נבדק ב-", "The price is an estimate from the published tariff; the sign at the lot is what counts. Checked ")}${esc(d.verified_at)}.
      <a href="${esc(d.source_url)}" target="_blank" rel="noopener">${L("למקור", "Source")}</a></p>`, fly ? HALF : undefined);
  drawAttach(d);
  $("#share").onclick = () => navigator.clipboard.writeText(location.href).then(() => toast(L("הקישור הועתק", "Link copied")), () => toast(L("ההעתקה נחסמה. הקישור נמצא בשורת הכתובת.", "Copying was blocked. The link is in the address bar.")));
  if (fly) map?.easeTo({ center: [d.lng, d.lat], zoom: Math.max(map.getZoom(), 15), padding: sidePad() });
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
    return `<div class="rates"><table><caption>${daysText(items[0][0].days)}</caption>
    ${app ? `<thead><tr><th scope="col"><span class="sr">${L("פריט", "Item")}</span></th><th scope="col">${L("מחיר מלא", "Full price")}</th><th scope="col">${L("באפליקציה", "In the app")}</th></tr></thead>` : ""}
    ${items.map(([r, a]) => { const ar = a && ruleRows(a); return `<tbody>${allDay ? "" : `<tr><th colspan="3" scope="rowgroup">${r.from === r.to ? L("כל היום", "All day") : `<bdi dir="ltr">${r.from}–${r.to}</bdi>`}</th></tr>`}
      ${ruleRows(r).map(([t, p], i) => `<tr><td>${t}</td><td>${ils(p)}</td>${ar ? `<td class="app">${ils(ar[i]?.[1])}</td>` : ""}</tr>`).join("")}</tbody>`; }).join("")}
  </table></div>`;
  }).join("");
}

// keep the focused point visible beside the pane, or above the half-open sheet
const sidePad = () => {
  const top = $("#bar").offsetHeight;
  return wide.matches ? { top, bottom: 0, [EN ? "left" : "right"]: pane.offsetWidth + 16, [EN ? "right" : "left"]: 0 } : { top, bottom: innerHeight * 0.52, left: 0, right: 0 };
};

function goTo(c) {
  state.center = c; state.shown = 0; state.best = state.street = null; // the last place's picks
  pin?.remove();
  if (map) {
    const el = Object.assign(document.createElement("div"), { className: "dest-at", innerHTML: `<div class="dest">${icon("place", " filled")}</div>` });
    pin = new Marker({ element: el, anchor: "bottom" }).setLngLat([c.lng, c.lat]).addTo(map);
    map.flyTo({ center: [c.lng, c.lat], zoom: 15, padding: sidePad() });
  }
  state.lot = null; sync(); select(null);
  state.results = [];
  showList(HALF);
  load();
}

// --- search
$(".end").addEventListener("click", (e) => e.stopPropagation()); // else the bar takes a tap on its buttons as a tap on the text box
$("#search").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("#q").value.trim();
  if (!q) return $("#q").focus();
  $("#q").blur();
  const { candidates = [], error } = await fetch(`/api/places?q=${encodeURIComponent(q)}`).then((r) => r.json()).catch(() => ({ error: true }));
  if (!candidates.length) return toast(error ? L("החיפוש לא זמין כרגע. נסו שוב בעוד רגע.", "Search is unavailable right now. Try again in a moment.") : L("לא נמצא. נסו שם מקום, או רחוב ומספר בית.", "Not found. Try a place name, or a street and house number."));
  state.alts = candidates.slice(1);
  goTo(candidates[0]);
});

// --- time: now or an entry time, and how long. The prices on the map follow every tap
// when: "" = now, else Jerusalem wall clock "YYYY-MM-DDTHH:MM"
const STEP = 15 * 6e4;
const dateFmt = new Intl.DateTimeFormat(L("he-IL", "en-GB"), { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const SLOTS = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
function showWhen() {
  const day = state.when.slice(0, 10), today = fmt(jlmNow()).slice(0, 10), tomorrow = fmt(jlmNow() + DAY).slice(0, 10);
  $("#whenTxt").textContent = subOf() ? SUBNAME[subOf()] : `${!state.when ? L("עכשיו", "Now") : `${day === today ? L("היום", "Today") : day === tomorrow ? L("מחר", "Tomorrow") : dateFmt.format(Date.parse(state.when + ":00Z"))} ${state.when.slice(11)}`}, ${durText(state.dur)}`;
}
const setWhen = (v) => { state.when = v; showWhen(); if (state.view === "when") drawAt(); sync(); load(); };
const setDur = (v) => { state.dur = v; showWhen(); if (state.view === "when") drawAt(); sync(); load(); };
const roundNow = () => fmt(Math.ceil(jlmNow() / STEP) * STEP);
function showTime() {
  const chip = (v, t) => `<m3e-filter-chip value="${esc(v)}"${state.dur === v ? " selected" : ""}>${t}</m3e-filter-chip>`;
  const stays = [...Object.keys(DUR), ...(DUR[state.dur] || subOf() ? [] : [state.dur])];
  view("when", L("מתי חונים?", "When are you parking?"), L("המחירים על המפה מתעדכנים מיד", "Prices on the map update as you choose"), `
    <div class="card"><m3e-segmented-button id="mode"><m3e-button-segment value="now"${state.when ? "" : " checked"}>${L("נכנסים עכשיו", "Entering now")}</m3e-button-segment><m3e-button-segment value="at"${state.when ? " checked" : ""}>${L("בזמן אחר", "Another time")}</m3e-button-segment></m3e-segmented-button>
      <div id="at" hidden><div class="clock" style="margin-top:16px">${iconBtn("remove", L("רבע שעה קודם", "15 minutes earlier"), 'variant="tonal" data-step="-1"')}<output id="time" dir="ltr"></output>${iconBtn("add", L("רבע שעה אחרי", "15 minutes later"), 'variant="tonal" data-step="1"')}</div>
        <div class="slots" id="slots" role="group" aria-label="${L("שעת כניסה", "Entry time")}"></div></div></div>
    <div class="card"><p style="margin-bottom:12px;font-size:16px;font-weight:500">${L("לכמה זמן?", "For how long?")}</p><m3e-filter-chip-set id="dur" aria-label="${L("משך החניה", "Parking duration")}">${stays.map((k) => chip(k, durText(k))).join("")}</m3e-filter-chip-set>
      <p class="sub" style="margin:16px 0 8px">${L("או מנוי חודשי, במקום חניה חד-פעמית", "Or a monthly subscription instead of one stay")}</p><m3e-filter-chip-set id="pass" aria-label="${L("מנוי חודשי", "Monthly subscription")}">${["night", "full"].map((k) => chip(k, SUBNAME[k])).join("")}</m3e-filter-chip-set></div>
    <div class="card" id="calBox" hidden></div>`, HALF);
  drawAt(true);
  $("#mode").addEventListener("change", () => setWhen($("#mode").selected?.[0]?.value === "at" ? state.when || roundNow() : ""));
  for (const id of ["#dur", "#pass"]) $(id).addEventListener("change", () => {
    const v = $(id).selected?.[0]?.value;
    if (v) setDur(v); // the other set lets go in drawAt
    else if (id === "#pass") setDur("120");
    else drawAt(); // a stay always has a length: a tap on the chosen one keeps it
  });
}
// the parts of the time view that follow state.when and state.dur
function drawAt(centre = false) {
  document.querySelectorAll("#dur m3e-filter-chip, #pass m3e-filter-chip").forEach((c) => (c.selected = c.getAttribute("value") === state.dur));
  $("#mode").closest(".card").hidden = !!subOf(); // a pass has no entry time
  $("#at").hidden = $("#calBox").hidden = !state.when || !!subOf();
  if ($("#at").hidden) return;
  const t = state.when.slice(11), cur = SLOTS.findLast((s) => s <= t), was = $("#slots").scrollLeft;
  $("#time").textContent = t;
  $("#slots").innerHTML = SLOTS.map((s) => `<button type="button" class="tok" data-time="${s}" aria-pressed="${s === cur}">${s}</button>`).join("");
  $("#slots").scrollLeft = was;
  if (centre || !was) { const b = $("#slots [aria-pressed=true]"), box = $("#slots").getBoundingClientRect(), r = b.getBoundingClientRect(); $("#slots").scrollLeft += r.left + r.width / 2 - box.left - box.width / 2; }
  calMonth = Date.parse(state.when.slice(0, 8) + "01T00:00:00Z");
  drawCal();
}

const monthFmt = new Intl.DateTimeFormat(L("he-IL", "en-GB"), { timeZone: "UTC", month: "long", year: "numeric" });
const wdFmt = new Intl.DateTimeFormat(L("he-IL", "en-GB"), { timeZone: "UTC", weekday: "short" });
const dayFmt = new Intl.DateTimeFormat(L("he-IL", "en-GB"), { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
let calMonth = 0; // fake-UTC ms of the 1st of the month on show
function drawCal() {
  const first = new Date(calMonth), start = calMonth - first.getUTCDay() * DAY; // 6 weeks from the Sunday on or before the 1st
  const sel = state.when.slice(0, 10), today = fmt(jlmNow()).slice(0, 10);
  const days = Array.from({ length: 42 }, (_, i) => start + i * DAY);
  $("#calBox").innerHTML = `<div class="cal-head">
    ${iconBtn(EN ? "chevron_left" : "chevron_right", L("חודש קודם", "Previous month"), 'data-month="-1"')}
    <span>${monthFmt.format(calMonth)}</span>
    ${iconBtn(EN ? "chevron_right" : "chevron_left", L("חודש הבא", "Next month"), 'data-month="1"')}
  </div><div class="cal">${days.slice(0, 7).map((d) => `<span aria-hidden="true">${wdFmt.format(d)}</span>`).join("")}${days.map((d) => {
    const iso = fmt(d).slice(0, 10), cls = [new Date(d).getUTCMonth() !== first.getUTCMonth() && "out", iso === today && "today"].filter(Boolean).join(" ");
    return `<button type="button" data-day="${iso}"${cls ? ` class="${cls}"` : ""} aria-label="${dayFmt.format(d)}"${iso === sel ? ' aria-pressed="true"' : ""}>${new Date(d).getUTCDate()}</button>`;
  }).join("")}</div>`;
}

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
  favs = me ? (await api("/api/favorites").catch(() => ({}))).favorites ?? [] : [];
  $("#meBtn m3e-icon").filled = !!me;
}
const savedPlace = (c) => favs.find((f) => f.lat === c.lat && f.lng === c.lng);
async function addPlace(c, label = c.label) {
  if (!me) return showAccount(L("התחברו כדי לשמור נקודות ציון.", "Sign in to save places."));
  await api("/api/favorites", "POST", { label, lat: c.lat, lng: c.lng });
  await loadMe();
}

// lot details: tick the places this lot is a favorite for
function drawAttach(d) {
  const box = $("#attach");
  box.innerHTML = `<h2>${L("חניון מועדף ליד", "Favorite lot near")}</h2><div class="pad">` + (!me ? `<button class="link" id="signin">${L("התחברו כדי לשמור חניונים מועדפים", "Sign in to save favorite lots")}</button>`
    : !favs.length ? `<p class="sub">${L("עוד אין לכם מקומות שמורים. חפשו מקום ולחצו „שמירת המקום”.", "You have no saved places yet. Search for a place and press “Save this place”.")}</p>`
    : `<m3e-filter-chip-set multi id="near">${favs.map((f) => `<m3e-filter-chip data-attach="${f.id}"${f.lots.some((l) => l.lot_id === d.id) ? " selected" : ""}>${icon("place", ' slot="icon"')}${esc(f.label)}</m3e-filter-chip>`).join("")}</m3e-filter-chip-set>`) + "</div>";
  box.onclick = (e) => e.target.closest("#signin") && showAccount();
  $("#near")?.addEventListener("change", () => $("#near").querySelectorAll("m3e-filter-chip").forEach((chip) => { // the event names the set, not the chip
    const id = chip.dataset.attach, on = chip.selected;
    if (on === favs.find((f) => String(f.id) === id).lots.some((l) => l.lot_id === d.id)) return;
    (on ? api(`/api/favorites/${id}/lots`, "POST", { lot_id: d.id }) : api(`/api/favorites/${id}/lots/${encodeURIComponent(d.id)}`, "DELETE"))
      .then(loadMe, () => { chip.selected = !on; toast(L("השמירה נכשלה. נסו שוב.", "Couldn't save. Try again.")); });
  }));
}

const AUTH_ERR = { 401: L("שם משתמש או סיסמה שגויים.", "Wrong username or password."), 409: L("שם המשתמש הזה תפוס.", "That username is taken.") };
const field = (label, attrs) => `<m3e-form-field variant="outlined" hide-required-marker><label slot="label" for="f-${attrs.name}">${label}</label><input id="f-${attrs.name}" ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(" ")} required></m3e-form-field>`;
function showAccount(msg = "") {
  state.lot = null; sync(); select(null);
  if (!me) {
    view("me", L("החשבון שלי", "My account"), esc(msg || L("התחברו כדי לשמור מקומות, ולכל מקום את החניונים שאתם אוהבים.", "Sign in to save places, and the lots you like for each.")), `
      <form class="card" id="auth">${field(L("שם משתמש", "Username"), { name: "username", minlength: 3, maxlength: 32, pattern: "[\\p{L}\\p{N}_.\\-]+", title: L("אותיות, ספרות, _ . -", "Letters, digits, _ . -"), autocomplete: "username" })}
        ${field(L("סיסמה", "Password"), { name: "password", type: "password", minlength: 8, maxlength: 200, autocomplete: "current-password" })}
        <div id="err"></div><div class="row"><m3e-button variant="filled" type="submit">${L("התחברות", "Sign in")}</m3e-button><m3e-button variant="text" id="register">${L("הרשמה", "Register")}</m3e-button></div></form>`, HALF);
    const send = async (path) => {
      const f = $("#auth");
      if (!f.reportValidity()) return;
      try { await api(`/api/auth/${path}`, "POST", Object.fromEntries(new FormData(f))); await loadMe(); showAccount(); }
      catch (err) { $("#err").innerHTML = note("t4", "warning", AUTH_ERR[err.status] ?? L("משהו השתבש. נסו שוב.", "Something went wrong. Try again.")); }
    };
    $("#auth").addEventListener("submit", (e) => { e.preventDefault(); send("login"); });
    $("#register").addEventListener("click", () => send("register"));
    return;
  }
  view("me", `${L("שלום, ", "Hello, ")}${esc(me.username)}`, favs.length ? L("המקומות שלכם, והחניונים המועדפים ליד כל אחד", "Your places, and your favorite lots near each") : L("הוסיפו כתובת, למשל הבית או העבודה", "Add an address, such as home or work"), `
    ${favs.map((f, i) => `<div class="card group"><div class="fav"><button class="link" data-place="${i}">${icon("place", " filled")}${esc(f.label)}</button>
      ${iconBtn("edit", L(`שינוי השם של ${f.label}`, `Rename ${f.label}`), `data-rename="${i}"`)}${iconBtn("delete", L(`מחיקת ${f.label}`, `Delete ${f.label}`), `data-del="${i}"`)}</div>
      ${f.lots.length ? f.lots.map((l) => `<div class="fav lot"><button class="link" data-lot="${esc(l.lot_id)}">${esc(l.name)}</button>${iconBtn("close", L(`הסרת ${l.name} מ${f.label}`, `Remove ${l.name} from ${f.label}`), `data-unpin="${i}" data-lot-id="${esc(l.lot_id)}"`)}</div>`).join("")
        : `<p class="sub" style="padding:0 36px 12px">${L("עוד אין כאן חניון מועדף. פתחו חניון וסמנו בו את המקום הזה.", "No favorite lot here yet. Open a lot and tick this place in it.")}</p>`}</div>`).join("")}
    <form class="card" id="addPlace">${field(L("כתובת או מקום", "Address or place"), { name: "q", placeholder: L("דיזנגוף 50", "Dizengoff 50") })}<div id="err"></div>
      <m3e-button variant="tonal" type="submit">${icon("add", ' slot="icon"')}${L("הוספת מקום", "Add place")}</m3e-button></form>
    <m3e-button variant="text" id="logout">${icon("logout", ' slot="icon"')}${L("התנתקות", "Sign out")}</m3e-button>`, HALF);
  $("#logout").addEventListener("click", async () => { await api("/api/auth/logout", "POST"); await loadMe(); showAccount(); });
  $("#addPlace").addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = $("#f-q").value.trim();
    const { candidates = [] } = await api(`/api/places?q=${encodeURIComponent(q)}`).catch(() => ({}));
    if (!candidates.length) return ($("#err").innerHTML = note("t4", "warning", L("לא נמצא. נסו שם מקום, או רחוב ומספר בית.", "Not found. Try a place name, or a street and house number.")));
    await addPlace(candidates[0], q); // named as typed; rename any time
    showAccount();
  });
}

// --- my settings: filters, discounts and car, saved in this browser; prices, lots and the street card follow them
const PREFS = ["ev", "cov", "res", "zone", "cp", "bus", "h", "acc", "moto", "walk"], ZONES = [1, 2, 4, 6, 7, 9, 10, 12, 13], HEIGHTS = ["1.8", "1.9", "2", "2.1", "2.2"];
function setLabel() {
  const parts = [state.ev && L("טעינה", "EV charging"), state.cov && L("מקורה", "Covered"), // first: they hide lots, so the chip must say so
    state.zone ? `${L("אזור", "Zone")} ${state.zone}` : state.res && L("תושב/ת", "Resident"), state.cp && L("סנטרל פארק", "Central Park"),
    state.bus && L("פנגו + אוטובוס", "Pango + bus"), state.h && L(`עד ${(+state.h).toFixed(1)} מ׳`, `≤ ${(+state.h).toFixed(1)} m`), state.acc && L("תג נכה", "Disabled badge"), state.moto && L("אופנוע", "Motorcycle"),
    state.walk === "far" && L("הולך/ת רחוק", "Walks far"), state.walk === "near" && L("חונה קרוב", "Parks close")].filter(Boolean);
  $("#setTxt").textContent = parts.length ? parts.join(", ") : L("ההגדרות שלי", "My settings");
  $("#setBtn").classList.toggle("on", parts.length > 0);
}
function showSettings() {
  state.lot = null; sync(); select(null);
  const line = (k, ic, t, sub) => `<label class="set">${icon(ic)}<span>${t}<small>${sub}</small></span><m3e-switch name="${k}"${state[k] ? " checked" : ""}${k === "res" && state.zone ? " disabled" : ""}></m3e-switch></label>`;
  const pick = (k, ic, t, sub, opts) => `<div class="set tall">${icon(ic)}<span>${t}<small>${sub}</small></span><m3e-filter-chip-set data-pick="${k}" aria-label="${t}">${opts.map(([v, label]) => `<m3e-filter-chip value="${v}"${String(state[k]) === String(v) ? " selected" : ""}>${label}</m3e-filter-chip>`).join("")}</m3e-filter-chip-set></div>`;
  view("settings", L("ההגדרות שלי", "My settings"), L("המחירים והחניונים מוצגים לפיהן. נשמר בדפדפן הזה.", "Prices and lots follow these. Saved in this browser."), `
    <h2>${L("להציג רק", "Show only")}</h2><div class="card group">
      ${line("ev", "ev_station", L("חניונים עם טעינה", "Lots with EV charging"), L("רק כשידוע שיש עמדות", "Only where chargers are known"))}
      ${line("cov", "garage", L("חניונים מקורים", "Covered lots"), L("רק כשידוע, לפי הגבלת הגובה", "Only where known, from the height limit"))}</div>
    <h2>${L("ההנחות שלי", "My discounts")}</h2><div class="card group">
      ${pick("zone", "badge", L("תו חניה אזורי", "Residential parking permit"), L("כחול-לבן חינם באזור התו", "Blue-white parking is free in your zone"), ZONES.map((z) => [z, z]))}
      ${line("res", "home", L("תושב/ת תל אביב-יפו", "Tel Aviv-Yafo resident"), L("מחיר תושב בחניוני אחוזות החוף", "Resident prices at Ahuzot HaHof lots"))}
      ${line("cp", "smartphone", L("אפליקציית סנטרל פארק", "Central Park app"), L("מחיר מוזל בחניוני סנטרל פארק", "Lower prices at Central Park lots"))}
      ${line("bus", "directions_bus", L("פנגו/סלו + אוטובוס", "Pango/Cello + bus"), L("הנחה בחניונים כשנוסעים באוטובוס בת״א באותו יום", "Lot discounts when you ride a Tel Aviv bus the same day"))}</div>
    <h2>${L("הרכב שלי", "My car")}</h2><div class="card group">
      ${pick("h", "height", L("גובה הרכב, במטרים", "Car height, in meters"), L("מסתיר חניונים נמוכים יותר", "Hides lots with a lower limit"), HEIGHTS.map((h) => [h, L(`עד ${(+h).toFixed(1)}`, `up to ${(+h).toFixed(1)}`)]))}
      ${line("acc", "accessible", L("תג נכה", "Disabled parking badge"), L("רק חניונים מונגשים", "Only accessible lots"))}
      ${line("moto", "two_wheeler", L("אופנוע", "Motorcycle"), L("חניות אופנועים ברחוב על המפה", "Street motorcycle bays on the map"))}</div>
    <h2>${L("ההעדפות שלי", "My preferences")}</h2><div class="card group">
      ${pick("walk", "directions_walk", L("הליכה", "Walking"), L("משפיע על ההמלצה", "Shapes the recommendation"), [["near", L("כמה שיותר קרוב", "As close as possible")], ["", L("רגיל", "Normal")], ["far", L("לא אכפת לי ללכת", "Happy to walk far")]])}</div>`, FULL);
}
vb.addEventListener("change", (e) => {
  if (state.view !== "settings") return;
  const set = e.target.closest("[data-pick]"), sw = e.target.closest("m3e-switch"), k = set?.dataset.pick ?? sw?.getAttribute("name");
  if (!k) return;
  if (sw) state[k] = sw.checked;
  else {
    state[k] = set.selected?.[0]?.getAttribute("value") ?? ""; // nothing chosen = no permit / any height
    if (k === "walk") set.querySelectorAll("m3e-filter-chip").forEach((c) => (c.selected = c.getAttribute("value") === state.walk)); // walking always has a value
  }
  if (k === "zone") { const res = $("m3e-switch[name=res]"); if (state.zone) state.res = res.checked = true; res.disabled = !!state.zone; } // a permit means a resident
  try { localStorage.settings = JSON.stringify(Object.fromEntries(PREFS.map((x) => [x, state[x] === true ? "1" : state[x] || ""]))); } catch {}
  setLabel(); sync();
  k === "moto" ? drawMoto() : load();
});

// --- taps inside the view, whichever it is
vb.addEventListener("click", async (e) => {
  const hit = (k) => e.target.closest(`[data-${k}]`)?.dataset, f = (k) => favs[+hit(k)[k]];
  if (hit("id")) return openLot(hit("id").id);
  if (hit("lot")) return openLot(hit("lot").lot);
  if (hit("settings")) return showSettings();
  if (hit("when")) return showTime();
  if (hit("time")) return setWhen(state.when.slice(0, 11) + hit("time").time);
  if (hit("step")) { // snaps to the quarter hour (21:40 ▸ 21:45)
    const t = Date.parse(state.when + ":00Z"), d = +hit("step").step;
    $("#slots").scrollLeft = 0; // bring the new hour back to the middle
    return setWhen(fmt(Math[d > 0 ? "floor" : "ceil"](t / STEP) * STEP + d * STEP));
  }
  if (hit("month")) {
    const t = new Date(calMonth), m = hit("month").month;
    calMonth = Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + +m, 1);
    drawCal();
    return $(`[data-month="${m}"]`).focus(); // the redraw replaced the button
  }
  if (hit("day")) { setWhen(hit("day").day + state.when.slice(10)); return $("#calBox [aria-pressed=true]")?.focus(); }
  if (e.target.closest("#retry")) { state.results = []; failed = false; showList(); return load(); }
  if (e.target.closest("#savePlace")) return addPlace(state.center).then(() => me && showList(), () => toast(L("השמירה נכשלה. נסו שוב.", "Couldn't save. Try again.")));
  if (hit("alt")) { const p = state.alts[+hit("alt").alt]; state.alts = [state.center, ...state.alts.filter((x) => x !== p)]; return goTo(p); }
  if (hit("place")) { state.alts = []; const p = f("place"); return goTo({ label: p.label, lat: p.lat, lng: p.lng }); }
  if (hit("rename")) {
    const p = f("rename"), name = await ask(L("שם חדש למקום", "New name for this place"), { value: p.label, ok: L("שמירה", "Save") });
    if (name) { await api(`/api/favorites/${p.id}`, "PATCH", { label: name }); await loadMe(); showAccount(); }
  } else if (hit("del")) {
    const p = f("del"), yes = await ask(L(`למחוק את ${p.label}?`, `Delete ${p.label}?`), { text: L("גם החניונים ששמרתם לידו יימחקו.", "The lots you saved for it will be deleted too."), ok: L("מחיקה", "Delete") });
    if (yes) { await api(`/api/favorites/${p.id}`, "DELETE"); await loadMe(); showAccount(); }
  } else if (hit("unpin")) { await api(`/api/favorites/${f("unpin").id}/lots/${encodeURIComponent(hit("unpin").lotId)}`, "DELETE"); await loadMe(); showAccount(); }
});
const toggle = (name, open) => () => (state.view === name && (wide.matches || sheet.offsetHeight > 160) ? closeView() : open());
$("#whenBtn").addEventListener("click", toggle("when", showTime));
$("#setBtn").addEventListener("click", toggle("settings", showSettings));
$("#meBtn").addEventListener("click", toggle("me", () => showAccount()));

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
setLabel();
showList(PEEK);
dock();
load();
loadMe().then(() => state.lot && openLot(state.lot)); // after loadMe: the lot card shows the user's places
