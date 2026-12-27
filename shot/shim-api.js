// preview only: the page is served from a file host, so API calls go to the live site, and the account is a stand-in kept in memory
{
  const LIVE = "https://tlv-parking.roee-agents.workers.dev", f = window.fetch, demo = new URLSearchParams(location.search).get("demo");
  const J = (d, s = 200) => Promise.resolve(new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } }));
  const fake = new URLSearchParams(location.search).get("live");
  let user = demo ? { username: "roee" } : null, id = 3;
  let favs = demo ? [{ id: 1, label: "הבימה", lat: 32.0725, lng: 34.7796, lots: [{ lot_id: "ahuzot-94", name: "חניון התרבות" }] }, { id: 2, label: "שוק הכרמל", lat: 32.0683, lng: 34.7683, lots: [] }] : [];
  window.fetch = (u, o = {}) => {
    if (typeof u !== "string" || !u.startsWith("/")) return f(u, o);
    if (u.startsWith("/moto.json")) return f("moto.json");
    const m = o.method ?? "GET", b = o.body ? JSON.parse(o.body) : {}, x = u.match(/^\/api\/favorites\/(\d+)(\/lots(?:\/(.+))?)?$/), p = x && favs.find((y) => y.id === +x[1]);
    if (u === "/api/me") return J({ user });
    if (u.startsWith("/api/auth/")) { if (u.endsWith("logout")) user = null; else if (b.password === "wrongpass") return J({}, 401); else user = { username: b.username }; return J({ user }); }
    if (u === "/api/favorites") { if (m === "POST") favs.push({ id: id++, ...b, lots: [] }); return J({ favorites: structuredClone(favs) }); }
    if (x) { if (m === "PATCH") p.label = b.label; else if (m === "POST") p.lots.push({ lot_id: b.lot_id, name: b.lot_id }); else if (x[2]) p.lots = p.lots.filter((l) => l.lot_id !== decodeURIComponent(x[3])); else favs = favs.filter((y) => y !== p); return J({ ok: true }); }
    return f(LIVE + u, o).then(async (r) => {
      if (!fake || !r.ok) return r; // made-up occupancy, to see how it looks
      const d = await r.json(), S = ["free", "few", "full", "closed"], put = (l) => { l.live = { status: S[[...l.id].reduce((a, c) => a + c.charCodeAt(0), 0) % 4], updated: "2026-12-27T12:35", free: 78 }; };
      for (const k of ["results", "lots"]) if (Array.isArray(d[k])) d[k].forEach(put);
      if (d.id) put(d);
      return J(d);
    });
  };
  const s = new URLSearchParams(location.search).get("scheme");
  if (s) {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q) => { const r = mm(q), hit = q.match(/prefers-color-scheme: (\w+)/); return hit ? { matches: hit[1] === s, media: q, addEventListener() {}, removeEventListener() {} } : r; };
    document.documentElement.style.colorScheme = s;
    addEventListener("DOMContentLoaded", () => document.querySelector("m3e-theme").setAttribute("scheme", s));
  }
}
// ?do=search:הבימה|when|settings|me|scroll:300 — steps for the preview pictures
addEventListener("load", async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (s) => document.querySelector(s);
  for (const step of (new URLSearchParams(location.search).get("do") ?? "").split("|").filter(Boolean)) {
    await wait(1200);
    const [k, v] = step.split(":");
    if (k === "test") { await selftest(); return; }
    if (k === "search") { $("#q").value = v; $("#search").requestSubmit(); await wait(1500); }
    else if (k === "scroll") { const b = $("#sheet").shadowRoot.querySelector(".body"); (innerWidth < 840 ? b : $("#vb")).scrollTop = +v; }
    else if (k === "click") $(v).click();
    else $({ when: "#whenBtn", settings: "#setBtn", me: "#meBtn" }[k]).click();
  }
});
