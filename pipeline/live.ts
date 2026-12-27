// The city's occupancy, for .github/workflows/live.yml: one read -> live.sql, which the workflow loads into D1.
// Limit agreed with the city: at most one read every 10 minutes, so don't run this by hand while the workflow is on.
import { writeFileSync } from "node:fs";
import { cityLive, cityStatus } from "../src/live.ts";

const data = cityLive(await cityStatus());
writeFileSync("live.sql", `INSERT INTO live (source, data) VALUES ('city', '${JSON.stringify(data).replaceAll("'", "''")}') ON CONFLICT (source) DO UPDATE SET data = excluded.data;\n`);
const n: Record<string, number> = {};
for (const v of Object.values(data)) n[v.status] = (n[v.status] ?? 0) + 1;
console.log(`live city: ${Object.keys(data).length} lots, ${JSON.stringify(n)}, newest ${Object.values(data).map((v) => v.updated).sort().at(-1)}`);
