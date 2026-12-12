import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Kept, type Levels, fieldTo, groundOf, keepOrChange, minutesAlong, routeFor, squareOf, travelMinutes, walkAlong, wayFrom,
} from "./route.ts";
import type { Case, Place, Site, Team } from "./shapes.ts";

// Squares of 10 m. Each row of the grid is one string.
function siteOf(grid: string[], places: Place[] = []): Site {
  const cols = grid[0].length;
  return {
    name: "test",
    width: cols * 10,
    height: grid.length * 10,
    places,
    paths: [],
    walkable: { cell: 10, cols, rows: grid.length, key: {}, grid },
  };
}

function place(id: string, name: string, x: number, y: number, width: number, height: number): Place {
  return { id, name, type: "arena", x, y, width, height };
}

function teamAt(x: number, y: number, at = "post", id = "medic-1"): Team {
  return { id, name: id, kind: "medic", x, y, place: at, status: "free", case: null };
}

function caseAt(x: number, y: number, zone: string): Case {
  return {
    id: "c-001", kind: "hurt", team_kind: "medic", urgency: 2, x, y, place: zone, note: "", colour: "green",
    blink: true, status: "assigned", suggested_team: null, team: "medic-1", minutes: null,
    opened_at: "", assigned_at: null, with_person_at: null, closed_at: null,
    wristband: null, flagged: false, code: "G-1", beacon_key: "k",
  };
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 0.001, `${actual} is not ${expected}`);
}

// A field along the top, a wall under it with a staff road round the wall.
const field = place("field", "Field", 0, 0, 70, 10);
const road = place("road", "Road", 0, 10, 70, 20);
const fieldAndRoad = siteOf([".......", "s#####s", "sssssss"], [field, road]);

test("a site without walkable ground gets the straight line at 80 m a minute", () => {
  const site: Site = { name: "test", width: 200, height: 100, places: [], paths: [] };
  const route = routeFor(site, {}, teamAt(0, 0), caseAt(160, 0, "zone"));
  assert.equal(route.minutes, 2);
  assert.deepEqual(route.stops, ["post"]);
  assert.deepEqual(route.points, [{ x: 0, y: 0 }, { x: 160, y: 0 }]);
  assert.equal(travelMinutes(site, {}, teamAt(0, 0), caseAt(160, 0, "zone")), 2);
});

test("a grid with rows of the wrong length is not used", () => {
  const site = siteOf(["....", ".."]);
  assert.equal(groundOf(site), null);
  assert.equal(routeFor(site, {}, teamAt(5, 5), caseAt(35, 5, "zone")).stops[0], "post");
});

test("open ground at level 1: four squares of 10 m take half a minute", () => {
  const site = siteOf(["....."]);
  near(travelMinutes(site, {}, teamAt(5, 5), caseAt(45, 5, "zone")), 0.5);
});

test("a diagonal step is 14.1 m", () => {
  const site = siteOf(["..", ".."]);
  near(travelMinutes(site, {}, teamAt(5, 5), caseAt(15, 15, "zone")), (10 * Math.SQRT2) / 80);
});

test("the way goes round blocked ground and never over it", () => {
  const site = siteOf([".......", "...#...", "...#...", "...#...", "......."]);
  const ground = groundOf(site)!;
  const way = wayFrom(ground, fieldTo(ground, {}, { x: 65, y: 25 }), { x: 5, y: 25 })!;
  assert.equal(way[0], squareOf(ground, { x: 5, y: 25 }));
  assert.equal(way[way.length - 1], squareOf(ground, { x: 65, y: 25 }));
  for (const square of way) assert.notEqual(ground.kind[square], "#");
  assert.ok(minutesAlong(ground, {}, way) > 60 / 80);
});

test("a diagonal step does not cut the corner of blocked ground", () => {
  // The only short way from the top left to the bottom right would cut between the two blocked squares.
  const site = siteOf([".#", "#."]);
  const ground = groundOf(site)!;
  assert.equal(wayFrom(ground, fieldTo(ground, {}, { x: 15, y: 15 }), { x: 5, y: 5 }), null);
});

test("each level slows public ground by the table", () => {
  const site = siteOf(["....."], [place("zone", "Zone", 0, 0, 50, 10)]);
  const speeds = { 1: 80, 2: 60, 3: 35, 4: 15, 5: 6 };
  for (const [level, speed] of Object.entries(speeds)) {
    const levels = { zone: Number(level) } as Levels;
    near(travelMinutes(site, levels, teamAt(5, 5), caseAt(45, 5, "zone")), 40 / speed);
  }
});

test("an emergency lane is one level better than its surroundings, and never better than level 1", () => {
  const site = siteOf(["eeeee"], [place("zone", "Zone", 0, 0, 50, 10)]);
  near(travelMinutes(site, { zone: 3 }, teamAt(5, 5), caseAt(45, 5, "zone")), 40 / 60);
  near(travelMinutes(site, { zone: 1 }, teamAt(5, 5), caseAt(45, 5, "zone")), 40 / 80);
});

test("staff ground is always 80 m a minute", () => {
  const site = siteOf(["sssss"], [place("zone", "Zone", 0, 0, 50, 10)]);
  near(travelMinutes(site, { zone: 5 }, teamAt(5, 5), caseAt(45, 5, "zone")), 0.5);
});

test("a step costs half at each square's speed", () => {
  const site = siteOf([".."], [place("slow", "Slow", 0, 0, 10, 10), place("fast", "Fast", 10, 0, 10, 10)]);
  near(travelMinutes(site, { slow: 5 }, teamAt(5, 5), caseAt(15, 5, "fast")), 5 / 6 + 5 / 80);
});

test("through an empty field the way is straight; through a packed one it takes the staff road", () => {
  const team = teamAt(5, 5, "field");
  const c = caseAt(65, 5, "field");

  const empty = routeFor(fieldAndRoad, {}, team, c);
  assert.deepEqual(empty.stops, ["field"]);
  assert.equal(empty.entry, "field");
  assert.equal(empty.minutes, 0.8);
  assert.equal(empty.metres_in, 60);
  assert.deepEqual(empty.points, [{ x: 5, y: 5 }, { x: 65, y: 5 }]);

  const packed = routeFor(fieldAndRoad, { field: 5 }, team, c);
  assert.deepEqual(packed.stops, ["field", "road"]);
  assert.equal(packed.entry, "road");
  assert.equal(packed.zone, "field");
  // Only the last step is inside the person's zone.
  assert.equal(packed.metres_in, 10);
  // Two steps between the field and the road, eight on the road.
  assert.equal(packed.minutes, Math.round((2 * (5 / 6 + 5 / 80) + 8 * (10 / 80)) * 10) / 10);
  // The team, the two corners of the road, the square under the person, the person.
  assert.deepEqual(packed.points, [
    { x: 5, y: 5 }, { x: 5, y: 25 }, { x: 65, y: 25 }, { x: 65, y: 5 },
  ]);
});

test("a team standing on blocked ground starts from the nearest open square", () => {
  const site = siteOf(["#...."]);
  near(travelMinutes(site, {}, teamAt(5, 5), caseAt(45, 5, "zone")), 30 / 80);
});

test("with no way over the ground, the answer is the straight line", () => {
  const site = siteOf([".#."]);
  const route = routeFor(site, {}, teamAt(5, 5), caseAt(25, 5, "zone"));
  assert.deepEqual(route.points, [{ x: 5, y: 5 }, { x: 25, y: 5 }]);
  near(travelMinutes(site, {}, teamAt(5, 5), caseAt(25, 5, "zone")), 20 / 80);
});

test("nearest team: the closer team in metres loses when its way is packed", () => {
  const site = siteOf(["..........."], [place("west", "West", 0, 0, 50, 10), place("east", "East", 50, 0, 60, 10)]);
  const c = caseAt(55, 5, "east");
  const close = teamAt(25, 5, "west", "medic-close");
  const far = teamAt(105, 5, "east", "medic-far");
  assert.ok(travelMinutes(site, {}, close, c) < travelMinutes(site, {}, far, c));
  assert.ok(travelMinutes(site, { west: 5 }, close, c) > travelMinutes(site, { west: 5 }, far, c));
});

// The way in use for the field-and-road site, worked out again at new levels.
function again(kept: Kept | null, levels: Levels, nowMs: number): Kept {
  const ground = groundOf(fieldAndRoad)!;
  const team = teamAt(5, 5, "field");
  const c = caseAt(65, 5, "field");
  const best = wayFrom(ground, fieldTo(ground, levels, c), team)!;
  return keepOrChange(ground, levels, kept, best, team, c, nowMs);
}

test("the way is kept when the new one is not clearly faster, and its minutes follow the crowd", () => {
  const first = again(null, {}, 0);
  assert.deepEqual(first.route.stops, ["field"]);
  assert.equal(first.route.changed_because, null);

  // At level 3 the road is faster, but by less than 20%: 1.41 against 1.71 minutes.
  const second = again(first, { field: 3 }, 5000);
  assert.deepEqual(second.route.stops, ["field"]);
  assert.equal(second.route.minutes, 1.7);
  assert.equal(second.route.changed_because, null);
});

test("the way changes when the new one is clearly faster, and says why for ten seconds", () => {
  const first = again(null, {}, 0);
  const changed = again(first, { field: 4 }, 5000);
  assert.deepEqual(changed.route.stops, ["field", "road"]);
  assert.equal(changed.route.changed_because, "Field is now at level 4. The new way goes through Road.");

  const stillSaying = again(changed, { field: 4 }, 10_000);
  assert.deepEqual(stillSaying.route.stops, ["field", "road"]);
  assert.equal(stillSaying.route.changed_because, "Field is now at level 4. The new way goes through Road.");

  const quiet = again(stillSaying, { field: 4 }, 15_000);
  assert.equal(quiet.route.changed_because, null);
});

test("it changes back when the field empties, and says a faster way opened", () => {
  const first = again(null, {}, 0);
  const onRoad = again(first, { field: 4 }, 5000);
  // At level 3 the road is still the best way, so it stays.
  const stays = again(onRoad, { field: 3 }, 30_000);
  assert.deepEqual(stays.route.stops, ["field", "road"]);
  assert.equal(stays.route.changed_because, null);
  // Back at level 1 the straight way is 0.75 minutes against 1.15 by the road: clearly faster.
  const back = again(stays, {}, 35_000);
  assert.deepEqual(back.route.stops, ["field"]);
  assert.equal(back.route.changed_because, "A faster way opened.");
});

test("a way for another team starts afresh", () => {
  const ground = groundOf(fieldAndRoad)!;
  const first = again(null, {}, 0);
  const other = teamAt(5, 5, "field", "medic-2");
  const c = caseAt(65, 5, "field");
  const best = wayFrom(ground, fieldTo(ground, { field: 4 }, c), other)!;
  const kept = keepOrChange(ground, { field: 4 }, first, best, other, c, 5000);
  assert.equal(kept.route.team, "medic-2");
  assert.equal(kept.route.changed_because, null);
});

test("a team walks along its way at the ground's speed, and the squares behind it are dropped", () => {
  const site = siteOf(["....."]);
  const ground = groundOf(site)!;
  const person = { x: 45, y: 5 };
  const way = wayFrom(ground, fieldTo(ground, {}, person), { x: 5, y: 5 })!;
  assert.equal(way.length, 5);

  // A quarter of a minute at 80 m a minute is 20 m: two squares on.
  const step = walkAlong(ground, {}, way, { x: 5, y: 5 }, 0.25, person);
  near(step.at.x, 25);
  near(step.at.y, 5);
  assert.equal(step.arrived, false);
  assert.deepEqual(step.squares, way.slice(2));
  near(minutesAlong(ground, {}, step.squares), 0.25);

  // The other quarter brings it to the person, and more time does not carry it past.
  const there = walkAlong(ground, {}, step.squares, step.at, 5, person);
  assert.deepEqual(there.at, person);
  assert.equal(there.arrived, true);
  assert.equal(there.squares.length, 1);
});

test("a walking team is slowed by the crowd it walks through", () => {
  const site = siteOf(["....."], [place("zone", "Zone", 0, 0, 50, 10)]);
  const ground = groundOf(site)!;
  const person = { x: 45, y: 5 };
  const way = wayFrom(ground, fieldTo(ground, { zone: 5 }, person), { x: 5, y: 5 })!;
  // A minute at level 5 is 6 m.
  const step = walkAlong(ground, { zone: 5 }, way, { x: 5, y: 5 }, 1, person);
  near(step.at.x, 11);
  // It has not reached the middle of the next square yet.
  assert.equal(step.squares.length, 5);
});

test("walking in small steps arrives at the same time as the route says", () => {
  const team = teamAt(5, 5, "field");
  const c = caseAt(65, 5, "field");
  const ground = groundOf(fieldAndRoad)!;
  const levels: Levels = { field: 5 };
  let squares = wayFrom(ground, fieldTo(ground, levels, c), team)!;
  const whole = minutesAlong(ground, levels, squares);
  let at = { x: team.x, y: team.y };
  let walked = 0;
  let arrived = false;
  while (!arrived && walked < 10) {
    const step = walkAlong(ground, levels, squares, at, 0.01, c);
    at = step.at;
    squares = step.squares;
    arrived = step.arrived;
    walked += 0.01;
    // It never stands on blocked ground.
    assert.notEqual(ground.kind[squareOf(ground, at)], "#");
  }
  assert.ok(arrived);
  assert.ok(Math.abs(walked - whole) < 0.05, `${walked} against ${whole}`);
});

// --- The people on each square, when the crowd is known that finely ---------

/** People per square metre on each square, from one digit a square. */
function densityOf(rows: string[]): number[] {
  return rows.join("").split("").map(Number);
}

test("with the people on each square known, a square is slowed by its own crowd, not by its place's level", () => {
  const site = siteOf([".....", "....."], [place("field", "Field", 0, 0, 50, 20)]);
  const team = teamAt(5, 5);
  const c = caseAt(45, 5, "field");
  // The place is at level 5, but the squares on the way are empty: open-ground speed.
  near(travelMinutes(site, { field: 5 }, team, c, densityOf(["00000", "00000"])), 0.5);
  // One packed square in a calm place is walked round along the other row.
  const round = routeFor(site, { field: 1 }, team, c, densityOf(["00500", "00000"]));
  near(travelMinutes(site, { field: 1 }, team, c, densityOf(["00500", "00000"])), (20 + 2 * 10 * Math.SQRT2) / 80);
  assert.ok(round.points.some((p) => p.y === 15), JSON.stringify(round.points));
});

test("the way goes round a dense patch because it is faster, and through it when there is no other way", () => {
  const field = place("field", "Field", 0, 0, 70, 50);
  const site = siteOf([".......", ".......", ".......", ".......", "......."], [field]);
  const patch = densityOf(["0000000", "0055500", "0055500", "0055500", "0000000"]);
  const ground = groundOf(site)!;
  const way = wayFrom(ground, fieldTo(ground, {}, { x: 65, y: 25 }, patch), { x: 5, y: 25 })!;
  for (const square of way) assert.equal(patch[square], 0, `square ${square} is in the patch`);
  // A caller inside the patch is still reached: the last squares are slow.
  const inside = routeFor(site, {}, teamAt(5, 25), caseAt(35, 25, "field"), patch);
  assert.ok(inside.minutes > 1.5, String(inside.minutes));
});

test("a team walks at the speed of the square it is on", () => {
  const site = siteOf(["......"]);
  const ground = groundOf(site)!;
  const crowd = densityOf(["000550"]);
  const squares = wayFrom(ground, fieldTo(ground, {}, { x: 55, y: 5 }, crowd), { x: 5, y: 5 })!;
  // A quarter of a minute on open ground: 20 m.
  const open = walkAlong(ground, {}, squares, { x: 5, y: 5 }, 0.25, { x: 55, y: 5 }, crowd);
  near(open.at.x, 25);
  // The next quarter of a minute runs into the packed squares at 6 m a minute and gets 5 m and a bit.
  const slow = walkAlong(ground, {}, open.squares, open.at, 0.25, { x: 55, y: 5 }, crowd);
  assert.ok(slow.at.x > 30 && slow.at.x < 32, String(slow.at.x));
});

test("a changed way names the place that holds the densest part of the old way", () => {
  const top = place("top", "Top Field", 0, 0, 70, 10);
  const low = place("low", "Low Road", 0, 10, 70, 20);
  const site = siteOf([".......", "s#####s", "sssssss"], [top, low]);
  const ground = groundOf(site)!;
  const team = teamAt(5, 5);
  const c = caseAt(65, 5, "top");
  const calm = densityOf(["0000000", "0000000", "0000000"]);
  const first = keepOrChange(ground, {}, null, wayFrom(ground, fieldTo(ground, {}, c, calm), team)!, team, c, 0, calm);
  const packed = densityOf(["0055500", "0000000", "0000000"]);
  const best = wayFrom(ground, fieldTo(ground, {}, c, packed), team)!;
  const changed = keepOrChange(ground, {}, first, best, team, c, 1000, packed);
  assert.equal(changed.route.changed_because, "Top Field is now at level 5. The new way goes through Low Road.");
});
