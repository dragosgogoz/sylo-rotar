// Places the Sylo poles where teams really walk.
//
// For every team post and a spread of spots a call can come from, the fastest
// way on the empty site is searched. Squares that many ways share are the
// site's natural corridors: poles go there first, about 40 m apart, then on
// the less used ground until every public spot has a pole within sight.
// No pole stands in the front of a stage, where a crowd would hide it.
//
// Run: node scripts/place-poles.ts   (rewrites `poles` in data/site.json)

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Site } from "../lib/shapes.ts";
import { fieldTo, groundOf, squareOf, wayFrom } from "../lib/route.ts";

const file = path.join(process.cwd(), "data", "site.json");
const site = JSON.parse(readFileSync(file, "utf8")) as Site & { poles?: unknown };
const teams = JSON.parse(readFileSync(path.join(process.cwd(), "data", "teams.json"), "utf8")) as { place: string }[] | { teams: { place: string }[] };
const ground = groundOf(site)!;
const w = site.walkable!;
const centre = (sq: number) => ({ x: ((sq % w.cols) + 0.5) * w.cell, y: (Math.floor(sq / w.cols) + 0.5) * w.cell });
const placeOf = (id: string) => site.places.find((p) => p.id === id)!;
const mid = (id: string) => { const p = placeOf(id); return { x: p.x + p.width / 2, y: p.y + p.height / 2 }; };

const SPACING = 45; // metres between poles on a corridor
const REACH = 85; // no public spot farther than this from a pole
const hidden = (x: number, y: number) =>
  site.places.some((p) => (p.type === "stage" || p.id.includes("pit") || p.id.includes("front")) && x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height);

// 1. How many fastest ways cross each square.
const posts = [...new Set((Array.isArray(teams) ? teams : teams.teams).map((t) => t.place))];
const use = new Float64Array(w.cols * w.rows);
const goals: { x: number; y: number }[] = [];
for (let r = 2; r < w.rows; r += 5) for (let c = 2; c < w.cols; c += 5) if (w.grid[r][c] === ".") goals.push({ x: (c + 0.5) * w.cell, y: (r + 0.5) * w.cell });
for (const goal of goals) {
  const field = fieldTo(ground, {}, goal);
  for (const post of posts) {
    const way = wayFrom(ground, field, mid(post));
    if (way) for (const sq of way) use[sq] += 1;
  }
}

// 2. Poles on the busiest squares first, then fill what is left uncovered.
const open: number[] = [];
for (let r = 0; r < w.rows; r++) for (let c = 0; c < w.cols; c++) {
  const ch = w.grid[r][c];
  const p = { x: (c + 0.5) * w.cell, y: (r + 0.5) * w.cell };
  if ((ch === "." || ch === "e") && !hidden(p.x, p.y)) open.push(squareOf(ground, p));
}
const chosen: { x: number; y: number; use: number }[] = [];
const farFrom = (p: { x: number; y: number }, d: number) => chosen.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= d);
const busy = open.filter((sq) => use[sq] >= 60).sort((a, b) => use[b] - use[a]);
for (const sq of busy) { const p = centre(sq); if (farFrom(p, SPACING)) chosen.push({ ...p, use: use[sq] }); }
const onCorridors = chosen.length;
for (const sq of [...open].sort((a, b) => use[b] - use[a])) { const p = centre(sq); if (farFrom(p, REACH)) chosen.push({ ...p, use: use[sq] }); }

// 3. Names: the letters of the place a pole stands in or nearest to, and a number.
function nearestPlace(p: { x: number; y: number }) {
  let best = site.places[0];
  let bestD = Infinity;
  for (const place of site.places) {
    if (place.type === "stage" || place.type === "backstage" || place.type === "gate") continue;
    const dx = Math.max(place.x - p.x, 0, p.x - (place.x + place.width));
    const dy = Math.max(place.y - p.y, 0, p.y - (place.y + place.height));
    const d = Math.hypot(dx, dy) + (place.width * place.height) / 1e7;
    if (d < bestD) { best = place; bestD = d; }
  }
  return best;
}
const letters = (name: string) => name.replace(/[^A-Za-z ]/g, "").split(/\s+/).filter(Boolean).map((word) => word[0].toUpperCase()).join("").slice(0, 3);
const count: { [k: string]: number } = {};
chosen.sort((a, b) => a.y - b.y || a.x - b.x);
const poles = chosen.map((p) => {
  const place = nearestPlace(p);
  const key = letters(place.name);
  count[key] = (count[key] ?? 0) + 1;
  const label = `${key}-${count[key]}`;
  return { id: `pole-${label.toLowerCase()}`, label, x: p.x, y: p.y, place: place.id };
});
const ids = new Set(poles.map((p) => p.id));
if (ids.size !== poles.length) throw new Error("two poles share a name");

site.poles = poles;
const text = readFileSync(file, "utf8");
const at = text.indexOf('"poles"');
if (at < 0) throw new Error("no poles list in the site file");
const end = text.indexOf("]", at);
writeFileSync(file, text.slice(0, at) + '"poles": [\n    ' + poles.map((p) => JSON.stringify(p)).join(",\n    ") + "\n  " + text.slice(end));
console.log(`${poles.length} poles: ${onCorridors} on corridors, ${poles.length - onCorridors} filling the rest. ${goals.length} call spots x ${posts.length} posts searched.`);
