// serves live/ as the site and passes /api on to the live one (reads only)
import { createServer } from "node:http"; import { readFile } from "node:fs/promises";
const T = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json" };
createServer(async (q, s) => { const u = new URL(q.url, "http://x");
  try {
    if (u.pathname.startsWith("/api/")) { if (u.pathname === "/api/me") { s.writeHead(401, { "content-type": "application/json" }); return s.end("{}"); } const r = await fetch("https://tlv-parking.roee-agents.workers.dev" + q.url); s.writeHead(r.status, { "content-type": "application/json" }); return s.end(Buffer.from(await r.arrayBuffer())); }
    const p = u.pathname === "/" ? "/index.html" : u.pathname, b = await readFile("." + (p.startsWith("/shot/") ? p : "/live" + p)); s.writeHead(200, { "content-type": T[p.split(".").pop()] ?? "text/plain" }); s.end(b);
  } catch (e) { s.writeHead(404); s.end(String(e)); } }).listen(8080);
