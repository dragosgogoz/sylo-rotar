// The demo night on the real site: the files in data/ as they are. These tests
// hold the story the demo tells, so they change when the map or the schedule does.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { type SetRow, crowdDensity, crowdLevels, newCrowd, onSite, setStarts, stepCrowd } from "./crowd.ts";
import { checkTeams } from "./cases.ts";
import { fieldTo, groundOf, keepOrChange, pullLine, routeFor, speeds, walkLine, wayFrom } from "./route.ts";
import type { Case, Site, Team } from "./shapes.ts";
import { centre, checkSite } from "./site.ts";

const file = (name: string) => path.join(process.cwd(), "data", name);
const real = existsSync(file("site.json"));
const read = (name: string) => JSON.parse(readFileSync(file(name), "utf8"));

// The same numbers every run.
function dice(seed: number): () => number {
  let n = seed;
  return () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
}

function teamAtPost(site: Site, post: string): Team {
  const at = centre(site.places.find((p) => p.id === post)!);
  return { id: "medic-test", name: "Medic", kind: "medic", ...at, place: post, status: "busy", case: "c-001" };
}

function caseIn(site: Site, zone: string): Case {
  const at = centre(site.places.find((p) => p.id === zone)!);
  return {
    id: "c-001", kind: "collapsed", team_kind: "medic", urgency: 1, ...at, place: zone, note: "", colour: "green",
    blink: true, status: "assigned", suggested_team: null, team: "medic-test", minutes: null,
    opened_at: "", assigned_at: null, with_person_at: null, closed_at: null,
    wristband: null, flagged: false, code: "G-1", beacon_key: "k",
  };
}

test("the real site, its teams and its schedule fit together", { skip: !real }, () => {
  const site: Site = read("site.json");
  assert.deepEqual(checkSite(site), []);
  assert.deepEqual(checkTeams(site, read("teams.json")), []);
  const stages = site.places.filter((p) => p.type === "stage").map((p) => p.id);
  const schedule: SetRow[] = read("schedule.json");
  for (const row of schedule) assert.ok(stages.includes(row.stage), row.stage);
  for (const stage of stages) assert.ok(schedule.some((row) => row.stage === stage), stage);
});

test("the main stage's headline set brings everyone in and packs the front of the field, and a team goes round it", { skip: !real }, () => {
  const site: Site = read("site.json");
  const random = dice(7);
  const crowd = newCrowd(site, read("schedule.json"), { people: 150_000, on_site_share: 0.4 }, random);
  assert.ok(Math.abs(onSite(crowd) - 60_000) < 1);
  const calm = crowdLevels(crowd);
  assert.ok(Object.values(calm).every((level) => level <= 3), JSON.stringify(calm));

  const sets = crowd.schedule.filter((row) => row.stage === "main-stage");
  // "Set starts" takes the sets in order; the last one is the headline.
  for (let i = 0; i < sets.length; i++) setStarts(crowd, "main-stage", random);
  for (let i = 0; i < 360; i++) stepCrowd(crowd, random);
  assert.ok(Math.abs(onSite(crowd) - 150_000) < 1, String(onSite(crowd)));
  const levels = crowdLevels(crowd);
  const fronts = ["west", "centre", "east"].map((side) => levels[`main-arena-front-${side}`]);
  const mids = ["west", "centre", "east"].map((side) => levels[`main-arena-mid-${side}`]);
  assert.ok(fronts.every((level) => level >= 4) && fronts.includes(5), JSON.stringify(levels));
  // The middle of the field is looser than the front, and the far end looser still.
  assert.ok(mids.every((level, i) => level < fronts[i] || level < 5), JSON.stringify(levels));
  assert.ok(levels["main-arena-far-west"] <= 2 && levels["main-arena-far-east"] <= 2, JSON.stringify(levels));

  // A caller in the front of the field: the team's way is slower than over empty ground, and it does
  // not cut straight through the packed squares when the staff pit along the stage is faster.
  const density = crowdDensity(crowd);
  const team = teamAtPost(site, "medical-stage-east");
  const c = caseIn(site, "main-arena-front-centre");
  const empty = routeFor(site, {}, team, c);
  const packed = routeFor(site, levels, team, c, density);
  assert.ok(packed.minutes > 1.5 * empty.minutes, `${packed.minutes} against ${empty.minutes}`);
  assert.ok(packed.metres_in < empty.metres_in || packed.stops.join() !== empty.stops.join(), `${packed.stops.join(" > ")} against ${empty.stops.join(" > ")}`);
});

test("on the packed map of issue 2, the three medical posts get the times we agreed", { skip: !real }, () => {
  const site: Site = read("site.json");
  const packed: { [id: string]: 1 | 2 | 3 | 4 | 5 } = {
    "main-lane-east": 3, "main-lane-west": 3, "the-bus": 4, "central-roundabout": 4, "roundabout-north": 3,
  };
  for (const p of site.places) {
    if (/^main-arena-(front|mid)/.test(p.id)) packed[p.id] = 5;
    if (/^main-arena-(back|far)/.test(p.id)) packed[p.id] = 4;
  }
  const c = { ...caseIn(site, "main-arena-mid-centre"), x: 285, y: 650 };
  const expected: { [post: string]: [number, number] } = {
    "medical-main": [4.8, 13.9],
    "medical-central": [5.4, 20.1],
    "medical-stage-east": [2.6, 16.3],
  };
  for (const [post, [emptyMinutes, packedMinutes]] of Object.entries(expected)) {
    const team = teamAtPost(site, post);
    assert.equal(routeFor(site, {}, team, c).minutes, emptyMinutes, post);
    assert.equal(routeFor(site, packed, team, c).minutes, packedMinutes, post);
  }
});

test("a team's line is straightened but never leaves open ground, and a team walking it arrives", { skip: !real }, () => {
  const site: Site = read("site.json");
  const ground = groundOf(site)!;
  const team = teamAtPost(site, "medical-main");
  const c = caseIn(site, "main-arena-back-east");
  const speed = speeds(ground, {}, null);
  const way = wayFrom(ground, fieldTo(ground, {}, c), team)!;
  const line = pullLine(ground, speed, way, team, c);
  // Fewer corners than the square-by-square way, and no longer than it.
  const length = (pts: { x: number; y: number }[]) => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
  assert.ok(line.length < way.length / 2, `${line.length} points for ${way.length} squares`);
  assert.ok(length(line) <= way.length * ground.cell * Math.SQRT2);
  // Every metre of it is on open ground.
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const y = a.y + ((b.y - a.y) * k) / n;
      const kind = site.walkable!.grid[Math.floor(y / ground.cell)][Math.floor(x / ground.cell)];
      assert.notEqual(kind, "#", `blocked at ${x.toFixed(0)}, ${y.toFixed(0)}`);
    }
  }
  // Walking it: the team moves a little each second and gets there.
  let walk = { at: line[0], line, arrived: false };
  let moves = 0;
  while (!walk.arrived && moves < 2000) {
    const before = walk.at;
    walk = walkLine(ground, speed, walk.line, 1 / 60);
    assert.ok(Math.hypot(walk.at.x - before.x, walk.at.y - before.y) <= 80 / 60 + 0.01);
    moves += 1;
  }
  assert.ok(walk.arrived, `not there after ${moves} seconds`);
  assert.ok(Math.hypot(walk.at.x - c.x, walk.at.y - c.y) < 0.5);
});

test("a team on its way is sent another way when the crowd closes in on its way, and is told why", { skip: !real }, () => {
  const site: Site = read("site.json");
  const ground = groundOf(site)!;
  const random = dice(7);
  const crowd = newCrowd(site, read("schedule.json"), { people: 150_000, on_site_share: 0.4 }, random);
  const team = teamAtPost(site, "medical-stage-east");
  const c = caseIn(site, "main-arena-mid-centre");
  const calmLevels = crowdLevels(crowd);
  const calm = crowdDensity(crowd);
  const first = wayFrom(ground, fieldTo(ground, calmLevels, c, calm), team)!;
  let kept = keepOrChange(ground, calmLevels, null, first, team, c, 0, calm);
  assert.equal(kept.route.changed_because, null);

  // The headline set starts while the team is still at its post.
  const sets = crowd.schedule.filter((row) => row.stage === "main-stage");
  for (let i = 0; i < sets.length; i++) setStarts(crowd, "main-stage", random);
  let changedAt = -1;
  for (let second = 1; second <= 360 && changedAt < 0; second++) {
    stepCrowd(crowd, random);
    if (second % 5 !== 0) continue;
    const levels = crowdLevels(crowd);
    const density = crowdDensity(crowd);
    const best = wayFrom(ground, fieldTo(ground, levels, c, density), team)!;
    const before = kept.squares;
    kept = keepOrChange(ground, levels, kept, best, team, c, second * 1000, density);
    if (kept.squares !== before) changedAt = second;
  }
  assert.ok(changedAt > 0, "the way never changed");
  assert.match(kept.route.changed_because ?? "", /is now at level [3-5]\. The new way goes/);
});
