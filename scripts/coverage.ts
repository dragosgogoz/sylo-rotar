// How well the team posts cover the site: for every public square, the minutes
// the nearest team of each kind needs on the empty site.
//
// Run: node scripts/coverage.ts

import { readFileSync } from "node:fs";
import path from "node:path";
import type { Site, TeamKind } from "../lib/shapes.ts";
import { fieldTo, groundOf, minutesFrom } from "../lib/route.ts";

const site = JSON.parse(readFileSync(path.join(process.cwd(), "data", "site.json"), "utf8")) as Site;
const raw = JSON.parse(readFileSync(path.join(process.cwd(), "data", "teams.json"), "utf8"));
const teams = (Array.isArray(raw) ? raw : raw.teams) as { kind: TeamKind; place: string }[];
const ground = groundOf(site)!;
const w = site.walkable!;
const mid = (id: string) => { const p = site.places.find((one) => one.id === id)!; return { x: p.x + p.width / 2, y: p.y + p.height / 2 }; };
const placeAt = (x: number, y: number) =>
  site.places.filter((p) => x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height).sort((a, b) => a.width * a.height - b.width * b.height)[0]?.name ?? "open ground";

for (const kind of ["medic", "security", "steward"] as TeamKind[]) {
  const posts = [...new Set(teams.filter((t) => t.kind === kind).map((t) => t.place))];
  const fields = posts.map((post) => fieldTo(ground, {}, mid(post)));
  const times: { m: number; x: number; y: number }[] = [];
  for (let r = 0; r < w.rows; r++) for (let c = 0; c < w.cols; c++) {
    if (w.grid[r][c] !== ".") continue;
    const p = { x: (c + 0.5) * w.cell, y: (r + 0.5) * w.cell };
    const m = Math.min(...fields.map((f) => minutesFrom(ground, f, p)));
    if (Number.isFinite(m)) times.push({ m, ...p });
  }
  times.sort((a, b) => a.m - b.m);
  const avg = times.reduce((n, t) => n + t.m, 0) / times.length;
  const p90 = times[Math.floor(times.length * 0.9)].m;
  const worst = times[times.length - 1];
  const over3 = times.filter((t) => t.m > 3).length / times.length;
  console.log(`${kind}: ${teams.filter((t) => t.kind === kind).length} teams at ${posts.length} posts · average ${avg.toFixed(1)} min · 9 of 10 spots within ${p90.toFixed(1)} min · worst ${worst.m.toFixed(1)} min at ${placeAt(worst.x, worst.y)} · ${(over3 * 100).toFixed(0)}% of the ground over 3 min`);
}
