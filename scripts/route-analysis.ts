// Compares, on the app's own simulated crowd, the time a team needs on Sylo's
// crowd-aware fastest way with the time on the plain shortest way.
// Run: node scripts/route-analysis.ts   (prints JSON)
import { readFileSync } from "node:fs";
import { crowdDensity, newCrowd, setStarts, stepCrowd } from "../lib/crowd.ts";
import { fieldTo, groundOf, minutesAlong, minutesFrom, squareOf, wayFrom, SPEED } from "../lib/route.ts";
import { centre } from "../lib/site.ts";

// A fixed seed, so the numbers are the same on every run.
let seed = 20261213;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

const read = (name: string) => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8"));
const site = read("site.json");
const schedule = read("schedule.json");
const teams: { id: string; kind: string; place: string }[] = read("teams.json");
const ground = groundOf(site)!;

// The crowd as the app makes it (150,000 tickets, four in ten in at the start),
// then the headline set on the main stage, as the demo story starts it.
const crowd = newCrowd(site, schedule, { people: 150_000, on_site_share: 0.4 }, random);
for (let i = 0; i < 60; i++) stepCrowd(crowd, random);
const SETS = Number(process.env.SETS ?? 3);
for (let i = 0; i < SETS; i++) setStarts(crowd, "main-stage", random);
const STEPS = Number(process.env.STEPS ?? 240);
for (let i = 0; i < STEPS; i++) stepCrowd(crowd, random);
const density = crowdDensity(crowd);
const calm = new Float32Array(density.length); // nobody anywhere: the shortest way

const medics = teams.filter((t) => t.kind === "medic").map((t) => centre(site.places.find((p: { id: string }) => p.id === t.place)));
const publicPlaces = site.places.filter((p: { type: string }) => !["stage", "backstage", "gate"].includes(p.type));

const CALLS = 300;
const rows: { sylo: number; plain: number; metresSylo: number; metresPlain: number; differ: boolean }[] = [];
let tries = 0;
while (rows.length < CALLS && tries < CALLS * 20) {
  tries++;
  // A caller stands where people stand: the place is drawn by how many people it holds.
  const p = publicPlaces[Math.floor(random() * publicPlaces.length)];
  const at = { x: p.x + p.width * (0.1 + 0.8 * random()), y: p.y + p.height * (0.1 + 0.8 * random()) };
  if (ground.kind[squareOf(ground, at)] === "#") continue;
  if ((density[squareOf(ground, at)] ?? 0) < 0.3) continue; // nobody there to call
  const withCrowd = fieldTo(ground, {}, at, density);
  const noCrowd = fieldTo(ground, {}, at, calm);
  // Without Sylo: the team that is nearest by distance walks the shortest way.
  let near = medics[0];
  for (const m of medics) if (minutesFrom(ground, noCrowd, m) < minutesFrom(ground, noCrowd, near)) near = m;
  const shortWay = wayFrom(ground, noCrowd, near);
  // With Sylo: the team that is fastest through the crowd walks the fastest way.
  let fast = medics[0];
  for (const m of medics) if (minutesFrom(ground, withCrowd, m) < minutesFrom(ground, withCrowd, fast)) fast = m;
  const fastWay = wayFrom(ground, withCrowd, fast);
  if (!shortWay || !fastWay) continue;
  const metres = (way: number[]) => minutesAlong(ground, {}, way, calm) * SPEED[1];
  rows.push({
    sylo: minutesAlong(ground, {}, fastWay, density),
    plain: minutesAlong(ground, {}, shortWay, density),
    metresSylo: metres(fastWay),
    metresPlain: metres(shortWay),
    differ: fastWay.length !== shortWay.length || fastWay.some((s, i) => s !== shortWay[i]),
  });
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };
const r = (n: number) => Math.round(n * 100) / 100;
const sylo = rows.map((x) => x.sylo), plain = rows.map((x) => x.plain), saved = rows.map((x) => x.plain - x.sylo);
console.log(JSON.stringify({
  calls: rows.length, people_on_site: Math.round(crowd.total.reduce((x: number, y: number) => x + y, 0)), speed: SPEED,
  mean_plain: r(mean(plain)), mean_sylo: r(mean(sylo)), mean_saved: r(mean(saved)), saved_pct: r((100 * mean(saved)) / mean(plain)),
  median_plain: r(median(plain)), median_sylo: r(median(sylo)),
  worst_plain: r(Math.max(...plain)), worst_sylo: r(Math.max(...sylo)), largest_saving: r(Math.max(...saved)),
  differ_pct: r((100 * rows.filter((x) => x.differ).length) / rows.length),
  slower_with_sylo: rows.filter((x) => x.sylo > x.plain + 1e-9).length,
  mean_metres_plain: Math.round(mean(rows.map((x) => x.metresPlain))), mean_metres_sylo: Math.round(mean(rows.map((x) => x.metresSylo))),
}, null, 1));
