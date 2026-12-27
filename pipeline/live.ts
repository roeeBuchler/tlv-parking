// Backup for the Worker's own 5-minute cron (src/live.ts): reads the same sources and writes live.sql, which live.yml loads into D1.
import { writeFileSync } from "node:fs";
import { readLive } from "../src/live.ts";

const got = Object.entries(await readLive());
if (!got.length) throw new Error("no occupancy source answered");
const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
writeFileSync("live.sql", got.map(([name, data]) =>
  `INSERT INTO live (source, data) VALUES (${q(name)}, ${q(JSON.stringify(data))}) ON CONFLICT (source) DO UPDATE SET data = excluded.data;\n`).join(""));
for (const [name, data] of got) {
  const n: Record<string, number> = {};
  for (const v of Object.values(data)) n[v.status] = (n[v.status] ?? 0) + 1;
  console.log(`live ${name}: ${Object.keys(data).length} lots, ${JSON.stringify(n)}`);
}
