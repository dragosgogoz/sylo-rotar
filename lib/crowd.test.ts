import assert from "node:assert/strict";
import { test } from "node:test";
import { Refusal } from "./cases.ts";
import {
  type Crowd, type SetRow, crowdLevels, dotIn, newCrowd, setEnds, setStarts, stageZones, stepCrowd, surge, visibleDots,
} from "./crowd.ts";
import { countByPlace, levelOf } from "./density.ts";
import type { Site } from "./shapes.ts";

// Stage at the top, two front zones, one back zone, a plaza, food and an entrance below.
const site: Site = {
  name: "test",
  width: 300,
  height: 300,
  places: [
    { id: "stage", name: "Stage", type: "stage", x: 100, y: 0, width: 100, height: 20 },
    { id: "front-left", name: "Front Left", type: "arena", x: 100, y: 20, width: 50, height: 40 },
    { id: "front-right", name: "Front Right", type: "arena", x: 150, y: 20, width: 50, height: 40 },
    { id: "back", name: "Back", type: "arena", x: 100, y: 60, width: 100, height: 50 },
    { id: "plaza", name: "Plaza", type: "junction", x: 125, y: 140, width: 50, height: 40 },
    { id: "food", name: "Food", type: "food", x: 20, y: 140, width: 60, height: 60 },
    { id: "entrance", name: "Entrance", type: "entrance", x: 120, y: 250, width: 60, height: 40 },
    { id: "post", name: "Medical Post", type: "medical", x: 220, y: 30, width: 20, height: 20 },
  ],
  paths: [
    { from: "stage", to: "front-left", use: "service", width: 4 },
    { from: "stage", to: "front-right", use: "service", width: 4 },
    { from: "front-left", to: "front-right", use: "public", width: 40 },
    { from: "front-left", to: "back", use: "public", width: 50 },
    { from: "front-right", to: "back", use: "public", width: 50 },
    { from: "back", to: "plaza", use: "emergency", width: 12 },
    { from: "plaza", to: "food", use: "public", width: 8 },
    { from: "plaza", to: "entrance", use: "emergency", width: 12 },
    { from: "post", to: "front-right", use: "service", width: 4 },
    { from: "post", to: "stage", use: "service", width: 4 },
  ],
};

const schedule: SetRow[] = [
  { artist: "Small Act", stage: "stage", set_start: "", set_end: "", expected_crowd: 6000 },
  { artist: "Headliner", stage: "stage", set_start: "", set_end: "", expected_crowd: 30000 },
];

// The same numbers on every run.
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function make(seed = 1): { crowd: Crowd; random: () => number } {
  const random = seeded(seed);
  return { crowd: newCrowd(site, schedule, { dots: 400, people_per_dot: 100, on_site_share: 0.25 }, random), random };
}

function run(crowd: Crowd, random: () => number, steps: number) {
  for (let i = 0; i < steps; i++) stepCrowd(crowd, random);
}

function onSite(crowd: Crowd) {
  return crowd.dots.filter((d) => !d.away);
}

test("the level table, at each edge", () => {
  assert.deepEqual([0, 0.49, 0.5, 0.99, 1, 1.99, 2, 4, 4.01, 9].map(levelOf), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
});

test("dots are counted in the place that holds them", () => {
  const counts = countByPlace(site, [{ x: 110, y: 30 }, { x: 120, y: 40 }, { x: 160, y: 30 }, { x: 5, y: 5 }]);
  assert.equal(counts["front-left"], 2);
  assert.equal(counts["front-right"], 1);
  assert.equal(counts["back"], 0);
});

test("a stage's zones: the ones joined to it first, then the ones behind", () => {
  const zones = stageZones(site, "stage").map((z) => [z.place.id, z.ring]);
  assert.deepEqual(zones.sort(), [["back", 1], ["front-left", 0], ["front-right", 0]]);
});

test("a stage joined to no arena takes the nearest arena as its front", () => {
  const bare = { ...site, paths: site.paths.filter((p) => p.from !== "stage" && p.to !== "stage") };
  const zones = stageZones(bare, "stage");
  assert.equal(zones.filter((z) => z.ring === 0).length, 1);
  assert.equal(zones.length, 3);
});

test("a new crowd: a quarter on the site, in places the public can reach, the arena quiet", () => {
  const { crowd } = make();
  assert.equal(crowd.dots.length, 400);
  assert.equal(onSite(crowd).length, 100);
  for (const d of crowd.dots) assert.ok(crowd.open.includes(d.goal), d.goal);
  assert.ok(!crowd.open.includes("post") && !crowd.open.includes("stage"));
  const levels = crowdLevels(crowd);
  assert.ok(levels["front-left"] <= 2 && levels["front-right"] <= 2, JSON.stringify(levels));
});

test("dots never leave the plan, and never stand on staff-only places", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  for (let i = 0; i < 150; i++) {
    stepCrowd(crowd, random);
    for (const d of visibleDots(crowd)) {
      assert.ok(d.x >= 0 && d.x <= site.width && d.y >= 0 && d.y <= site.height, `${d.x},${d.y}`);
    }
  }
  assert.equal(countByPlace(site, visibleDots(crowd))["post"], 0);
});

test("the headliner fills the front zones to level 5, and the back less", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random); // the small act
  run(crowd, random, 150);
  const small = crowdLevels(crowd);
  setStarts(crowd, "stage", random); // the headliner: 30,000 people, 300 dots
  assert.equal(crowd.playing["stage"].artist, "Headliner");
  run(crowd, random, 200);
  const full = crowdLevels(crowd);
  assert.equal(full["front-left"], 5, JSON.stringify(full));
  assert.equal(full["front-right"], 5, JSON.stringify(full));
  assert.ok(full["back"] < 5 && full["back"] >= small["back"], JSON.stringify(full));
  assert.equal(crowd.dots.filter((d) => d.attending === "stage").length, 300);
});

test("a small set spreads over both front zones, not one", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random); // 6,000 people, 60 dots
  const going = crowd.dots.filter((d) => d.attending === "stage");
  const left = going.filter((d) => d.goal === "front-left").length;
  const right = going.filter((d) => d.goal === "front-right").length;
  assert.deepEqual([left, right], [30, 30]);
});

test("more people come in through the entrance when a set needs them", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  setStarts(crowd, "stage", random);
  assert.ok(onSite(crowd).length >= 300, String(onSite(crowd).length));
});

test("when the set ends the arena empties and part of the crowd leaves", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  setStarts(crowd, "stage", random);
  run(crowd, random, 200);
  const during = onSite(crowd).length;
  setEnds(crowd, "stage", random);
  assert.equal(crowd.playing["stage"], undefined);
  run(crowd, random, 250);
  const levels = crowdLevels(crowd);
  assert.ok(levels["front-left"] <= 2 && levels["front-right"] <= 2, JSON.stringify(levels));
  assert.ok(onSite(crowd).length < during, `${onSite(crowd).length} of ${during}`);
  assert.equal(crowd.dots.filter((d) => d.attending !== null).length, 0);
});

test("a surge packs the named place", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  run(crowd, random, 150);
  assert.ok(crowdLevels(crowd)["plaza"] < 5);
  surge(crowd, "plaza", random);
  run(crowd, random, 60);
  assert.equal(crowdLevels(crowd)["plaza"], 5);
});

test("the control actions refuse what makes no sense", () => {
  const { crowd, random } = make();
  const refused = (work: () => unknown) => assert.throws(work, (e: unknown) => e instanceof Refusal && e.status === 400);
  refused(() => setStarts(crowd, "plaza", random)); // not a stage
  refused(() => setStarts(crowd, "nowhere", random));
  refused(() => setEnds(crowd, "plaza", random));
  refused(() => surge(crowd, "nowhere", random));
  refused(() => surge(crowd, "post", random)); // staff only
  const quiet = newCrowd(site, [], { dots: 10, people_per_dot: 100, on_site_share: 1 }, random);
  refused(() => setStarts(quiet, "stage", random)); // nothing on the schedule
});

test("the sets of a stage come round in the order of the schedule", () => {
  const { crowd, random } = make();
  const names = [1, 2, 3].map(() => setStarts(crowd, "stage", random).artist);
  assert.deepEqual(names, ["Small Act", "Headliner", "Small Act"]);
});

test("a caller is put on a dot in the place, or nowhere if it is empty", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  setStarts(crowd, "stage", random);
  run(crowd, random, 200);
  const front = site.places[2];
  const spot = dotIn(crowd, front, random)!;
  assert.ok(spot.x >= front.x && spot.x <= front.x + front.width && spot.y >= front.y && spot.y <= front.y + front.height);
  assert.equal(dotIn(crowd, site.places[7], random), null);
});

test("the same start gives the same crowd", () => {
  const a = make(42);
  const b = make(42);
  setStarts(a.crowd, "stage", a.random);
  setStarts(b.crowd, "stage", b.random);
  run(a.crowd, a.random, 50);
  run(b.crowd, b.random, 50);
  assert.deepEqual(visibleDots(a.crowd), visibleDots(b.crowd));
});
