import assert from "node:assert/strict";
import { test } from "node:test";
import { Refusal } from "./cases.ts";
import {
  type Crowd, type SetRow, CAP, crowdDensity, crowdLevels, crowdState, dotIn, newCrowd, onSite, peopleIn, setEnds, setStarts,
  stageZones, stepCrowd, surge,
} from "./crowd.ts";
import { levelOf } from "./density.ts";
import { packPeople, unpackPeople } from "./pack.ts";
import type { Site } from "./shapes.ts";

// Stage at the top, two front zones, one back zone, a plaza, food and an entrance below.
// No walkable layer: every 10 m square is open, except the stage and the medical post.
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

const EVERYONE = 40_000;

// The same numbers on every run.
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function make(seed = 1): { crowd: Crowd; random: () => number } {
  const random = seeded(seed);
  return { crowd: newCrowd(site, schedule, { people: EVERYONE, on_site_share: 0.25 }, random), random };
}

function run(crowd: Crowd, random: () => number, steps: number) {
  for (let i = 0; i < steps; i++) stepCrowd(crowd, random);
}

/** People per square metre in a place. */
function density(crowd: Crowd, placeId: string): number {
  const squares = crowd.squares[crowd.site.places.findIndex((p) => p.id === placeId)];
  return peopleIn(crowd, placeId) / (squares.length * 100);
}

function near(actual: number, expected: number, slack = 0.01) {
  assert.ok(Math.abs(actual - expected) <= slack, `${actual} is not ${expected}`);
}

test("the level table, at each edge", () => {
  assert.deepEqual([0, 0.49, 0.5, 0.99, 1, 1.99, 2, 4, 4.01, 9].map(levelOf), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
});

test("the people on the squares survive packing into text, and empty stretches cost three letters", () => {
  const people = [0, 0, 0, 12.4, 550, 0, 1, 4095, 9000, ...new Array(5000).fill(0), 7];
  const text = packPeople(people);
  assert.equal(text.length, 3 + 2 + 2 + 3 + 2 + 2 + 2 + 6 + 2);
  const back = unpackPeople(text, people.length);
  assert.deepEqual([...back.slice(0, 9)], [0, 0, 0, 12, 550, 0, 1, 4095, 4095]);
  assert.equal(back[people.length - 1], 7);
  assert.equal(unpackPeople("x", 4).length, 4); // text that is cut short does not throw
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

test("a new crowd: a quarter on the site, the rest outside, the arena quiet", () => {
  const { crowd } = make();
  near(onSite(crowd), EVERYONE / 4);
  near(crowd.outside, (EVERYONE * 3) / 4);
  const levels = crowdLevels(crowd);
  assert.ok(levels["front-left"] <= 2 && levels["front-right"] <= 2, JSON.stringify(levels));
  const state = crowdState(crowd);
  assert.deepEqual([state.cell, state.cols, state.rows, state.total], [10, 30, 30, EVERYONE / 4]);
});

test("nobody is lost or made: the people on the site and outside always add up to everyone", () => {
  const { crowd, random } = make();
  const check = () => near(onSite(crowd) + crowd.outside, EVERYONE);
  setStarts(crowd, "stage", random);
  run(crowd, random, 40);
  check();
  setStarts(crowd, "stage", random);
  surge(crowd, "plaza", random);
  run(crowd, random, 120);
  check();
  setEnds(crowd, "stage", random);
  run(crowd, random, 200);
  check();
});

test("no square ever holds more than it can, and nobody stands on staff-only ground", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  setStarts(crowd, "stage", random);
  surge(crowd, "front-left", random);
  const open = new Set(crowd.open);
  for (let i = 0; i < 200; i++) {
    stepCrowd(crowd, random);
    crowdDensity(crowd).forEach((d, square) => {
      assert.ok(d <= CAP + 1e-6, `${d} people per m² on square ${square} at step ${i}`);
      assert.ok(d >= -1e-9);
      if (!open.has(square)) assert.equal(crowd.total[square], 0);
    });
  }
  assert.equal(peopleIn(crowd, "post"), 0);
  assert.equal(peopleIn(crowd, "stage"), 0);
});

test("a set fills the squares nearest the stage first, and the front stays denser than the back", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random); // 6,000 people
  for (let i = 0; i < 8; i++) {
    run(crowd, random, 15);
    const front = (density(crowd, "front-left") + density(crowd, "front-right")) / 2;
    assert.ok(front >= density(crowd, "back"), `step ${crowd.step}: front ${front}, back ${density(crowd, "back")}`);
  }
  // Inside the front zones, the row at the stage is denser than the row furthest from it.
  const row = (y: number) => [10, 11, 12, 13, 14, 15, 16, 17, 18, 19].reduce((n, col) => n + crowd.total[y * 30 + col], 0);
  assert.ok(row(2) > row(5), `${row(2)} at the stage, ${row(5)} behind`);
  // A small set spreads over both front zones, not one.
  assert.ok(density(crowd, "front-left") > 0.5 * density(crowd, "front-right"));
  assert.ok(density(crowd, "front-right") > 0.5 * density(crowd, "front-left"));
});

test("the headliner packs the front zones, and the back less", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random); // the small act
  run(crowd, random, 150);
  const small = crowdLevels(crowd);
  setStarts(crowd, "stage", random); // the headliner: 30,000 people
  assert.equal(crowd.playing["stage"].artist, "Headliner");
  run(crowd, random, 300);
  const full = crowdLevels(crowd);
  assert.ok(full["front-left"] >= 4 && full["front-right"] >= 4, JSON.stringify(full));
  // The squares at the stage itself are packed.
  assert.ok(crowdDensity(crowd)[2 * 30 + 15] > 4, String(crowdDensity(crowd)[2 * 30 + 15]));
  assert.ok(full["back"] >= small["back"], JSON.stringify(full));
  assert.ok(density(crowd, "back") < density(crowd, "front-left"));
});

test("more people come in through the entrance when a set needs them", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  setStarts(crowd, "stage", random);
  near(onSite(crowd), EVERYONE / 4); // nobody appears on the site at once
  run(crowd, random, 5);
  assert.ok(peopleIn(crowd, "entrance") > 500, String(peopleIn(crowd, "entrance")));
  run(crowd, random, 150);
  assert.ok(onSite(crowd) >= 30_000, String(onSite(crowd)));
});

test("when the last set of the night ends the arena empties and about half its crowd goes home", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  setStarts(crowd, "stage", random);
  run(crowd, random, 250);
  const during = onSite(crowd);
  setEnds(crowd, "stage", random);
  assert.equal(crowd.playing["stage"], undefined);
  run(crowd, random, 300);
  const levels = crowdLevels(crowd);
  assert.ok(levels["front-left"] <= 2 && levels["front-right"] <= 2, JSON.stringify(levels));
  assert.ok(onSite(crowd) < during - 10_000, `${onSite(crowd)} of ${during}`);
  assert.ok(onSite(crowd) > during - 20_000, `${onSite(crowd)} of ${during}`);
});

test("after an early set only a few go home", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random); // 6,000 people; the headliner is still to come
  run(crowd, random, 100);
  const during = onSite(crowd);
  setEnds(crowd, "stage", random);
  run(crowd, random, 300);
  assert.ok(onSite(crowd) < during && onSite(crowd) > during - 1000, `${onSite(crowd)} of ${during}`);
});

test("a surge packs the named place, and lets go after two and a half minutes", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  run(crowd, random, 150);
  assert.ok(crowdLevels(crowd)["plaza"] < 5);
  surge(crowd, "plaza", random);
  run(crowd, random, 60);
  assert.equal(crowdLevels(crowd)["plaza"], 5);
  run(crowd, random, 220);
  assert.ok(crowdLevels(crowd)["plaza"] < 5, JSON.stringify(crowdLevels(crowd)));
});

test("walkers queue at a narrow gap: thick before it, thin after it", () => {
  // A wall with one opening of 10 m between the entrance side and the stage side.
  const grid = [
    "..........#.........",
    "..........#.........",
    "..........#.........",
    "..........#.........",
    "....................",
    "..........#.........",
    "..........#.........",
    "..........#.........",
    "..........#.........",
  ];
  const walled: Site = {
    name: "walled", width: 200, height: 90,
    places: [
      { id: "gate", name: "Gate", type: "entrance", x: 0, y: 0, width: 30, height: 90 },
      { id: "yard", name: "Yard", type: "junction", x: 30, y: 0, width: 70, height: 90 },
      { id: "field", name: "Field", type: "arena", x: 110, y: 0, width: 70, height: 90 },
      { id: "stage", name: "Stage", type: "stage", x: 180, y: 0, width: 20, height: 90 },
    ],
    paths: [{ from: "stage", to: "field", use: "service", width: 4 }],
    walkable: { cell: 10, cols: 20, rows: 9, key: {}, grid: grid.map((row) => row.slice(0, 18) + "ss") },
  };
  const random = seeded(3);
  const crowd = newCrowd(walled, [{ artist: "Act", stage: "stage", set_start: "", set_end: "", expected_crowd: 12_000 }], { people: 12_000, on_site_share: 1 }, random);
  setStarts(crowd, "stage", random);
  run(crowd, random, 25);
  const d = crowdDensity(crowd);
  const before = d[4 * 20 + 9];
  const after = d[4 * 20 + 12];
  assert.ok(before > 3, `before the gap: ${before}`);
  assert.ok(after < before / 2, `after the gap: ${after}, before: ${before}`);
  // Nobody is in the wall.
  for (const row of [0, 1, 2, 3, 5, 6, 7, 8]) assert.equal(crowd.total[row * 20 + 10], 0);
  // The gap lets only so many through: after 25 steps most are still on the entrance side.
  assert.ok(peopleIn(crowd, "field") < 6000, String(peopleIn(crowd, "field")));
});

test("most people stand: in an ordinary minute only a small share is on a trip", () => {
  const { crowd, random } = make();
  run(crowd, random, 120);
  const walking = crowd.layers.filter((l) => l.kind === "trip").reduce((n, l) => n + l.people.reduce((a, b) => a + b, 0), 0);
  assert.ok(walking > 0 && walking < 0.35 * onSite(crowd), `${walking} of ${onSite(crowd)}`);
});

test("the control actions refuse what makes no sense", () => {
  const { crowd, random } = make();
  const refused = (work: () => unknown) => assert.throws(work, (e: unknown) => e instanceof Refusal && e.status === 400);
  refused(() => setStarts(crowd, "plaza", random)); // not a stage
  refused(() => setStarts(crowd, "nowhere", random));
  refused(() => setEnds(crowd, "plaza", random));
  refused(() => surge(crowd, "nowhere", random));
  refused(() => surge(crowd, "post", random)); // staff only
  const quiet = newCrowd(site, [], { people: 1000, on_site_share: 1 }, random);
  refused(() => setStarts(quiet, "stage", random)); // nothing on the schedule
});

test("the sets of a stage come round in the order of the schedule", () => {
  const { crowd, random } = make();
  const names = [1, 2, 3].map(() => setStarts(crowd, "stage", random).artist);
  assert.deepEqual(names, ["Small Act", "Headliner", "Small Act"]);
});

test("a caller is put where people stand in the place, or nowhere if it is empty", () => {
  const { crowd, random } = make();
  setStarts(crowd, "stage", random);
  setStarts(crowd, "stage", random);
  run(crowd, random, 200);
  const front = site.places[2];
  for (let i = 0; i < 20; i++) {
    const spot = dotIn(crowd, front, random)!;
    assert.ok(spot.x >= front.x && spot.x <= front.x + front.width && spot.y >= front.y && spot.y <= front.y + front.height);
  }
  assert.equal(dotIn(crowd, site.places[7], random), null);
});

test("the same start gives the same crowd", () => {
  const a = make(42);
  const b = make(42);
  setStarts(a.crowd, "stage", a.random);
  setStarts(b.crowd, "stage", b.random);
  run(a.crowd, a.random, 50);
  run(b.crowd, b.random, 50);
  assert.deepEqual(crowdState(a.crowd), crowdState(b.crowd));
});
