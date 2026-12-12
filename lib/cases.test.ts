import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Book, type Tools, Refusal, assignCase, blinkCase, callerZone, checkTeams, fanView,
  newBook, openCase, setCallerZone, stepCase, visibleCases,
} from "./cases.ts";
import type { Site } from "./shapes.ts";

const site: Site = {
  name: "test",
  width: 200,
  height: 100,
  places: [
    { id: "arena-left", name: "Arena Left", type: "arena", x: 0, y: 0, width: 100, height: 50 },
    { id: "arena-right", name: "Arena Right", type: "arena", x: 100, y: 0, width: 100, height: 50 },
    { id: "post-near", name: "Post Near", type: "medical", x: 0, y: 60, width: 20, height: 20 },
    { id: "post-far", name: "Post Far", type: "medical", x: 180, y: 60, width: 20, height: 20 },
    { id: "guard", name: "Guard", type: "security", x: 90, y: 60, width: 20, height: 20 },
  ],
  paths: [],
};

const seeds = [
  { id: "medic-near", name: "Medic Near", kind: "medic" as const, place: "post-near" },
  { id: "medic-far", name: "Medic Far", kind: "medic" as const, place: "post-far" },
  { id: "security-1", name: "Security 1", kind: "security" as const, place: "guard" },
];

// A clock the test moves by hand, a fixed "random", and straight-line travel at 80 m a minute.
function setup(): { book: Book; tools: Tools; clock: { at: number } } {
  const clock = { at: Date.parse("2026-12-12T18:00:00Z") };
  const tools: Tools = {
    now: () => new Date(clock.at),
    random: () => 0.5,
    travel: (team, c) => Math.hypot(team.x - c.x, team.y - c.y) / 80,
  };
  return { book: newBook(site, seeds), tools, clock };
}

function refused(status: number, work: () => unknown) {
  assert.throws(work, (e: unknown) => e instanceof Refusal && e.status === status);
}

test("a fresh book has every team free at its post", () => {
  const { book } = setup();
  assert.equal(book.teams.length, 3);
  assert.deepEqual(book.teams[0], {
    id: "medic-near", name: "Medic Near", kind: "medic", x: 10, y: 70, place: "post-near", status: "free", case: null,
  });
});

test("each button sets the team kind, the urgency and the blinking", () => {
  const expected = {
    collapsed: ["medic", 1, true],
    hurt: ["medic", 2, true],
    unsafe: ["security", 2, false],
    tight: [null, 3, false],
    lost: ["steward", 3, true],
    other: [null, 3, false],
  } as const;
  for (const [kind, [team_kind, urgency, blink]] of Object.entries(expected)) {
    const { book, tools } = setup();
    const c = openCase(book, site, { kind, device: "d1" }, tools);
    assert.deepEqual([c.team_kind, c.urgency, c.blink], [team_kind, urgency, blink], kind);
    assert.equal(c.status, "open");
  }
});

test("a case with x and y lands in the place that holds the point", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "hurt", device: "d1", x: 150, y: 20 }, tools);
  assert.deepEqual([c.x, c.y, c.place], [150, 20, "arena-right"]);
});

test("a point between places goes to the closest place", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "hurt", device: "d1", x: 30, y: 55 }, tools);
  assert.equal(c.place, "arena-left");
});

test("a case with only a place is put inside that place", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "hurt", device: "d1", place: "arena-right" }, tools);
  assert.deepEqual([c.x, c.y, c.place], [150, 25, "arena-right"]);
});

test("a case with only a place uses a crowd dot there when there is one", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "hurt", device: "d1", place: "arena-right" }, { ...tools, dotIn: () => ({ x: 111, y: 7 }) });
  assert.deepEqual([c.x, c.y], [111, 7]);
});

test("a case with no location goes to the caller zone", () => {
  const { book, tools } = setup();
  assert.equal(callerZone(book, site).id, "arena-left");
  assert.equal(openCase(book, site, { kind: "hurt", device: "d1" }, tools).place, "arena-left");
  setCallerZone(book, site, "arena-right", tools);
  assert.equal(openCase(book, site, { kind: "hurt", device: "d2" }, tools).place, "arena-right");
  refused(400, () => setCallerZone(book, site, "nowhere", tools));
});

test("bad bodies for a new case are refused with 400", () => {
  const { book, tools } = setup();
  refused(400, () => openCase(book, site, null, tools));
  refused(400, () => openCase(book, site, { kind: "fire", device: "d1" }, tools));
  refused(400, () => openCase(book, site, { kind: "hurt" }, tools));
  refused(400, () => openCase(book, site, { kind: "hurt", device: "d1", x: 5 }, tools));
  refused(400, () => openCase(book, site, { kind: "hurt", device: "d1", x: "5", y: 5 }, tools));
  refused(400, () => openCase(book, site, { kind: "hurt", device: "d1", x: 500, y: 5 }, tools));
  refused(400, () => openCase(book, site, { kind: "hurt", device: "d1", place: "nowhere" }, tools));
  assert.equal(book.cases.length, 0);
});

test("one phone holds one case at a time", () => {
  const { book, tools } = setup();
  const first = openCase(book, site, { kind: "hurt", device: "d1" }, tools);
  const again = openCase(book, site, { kind: "unsafe", device: "d1" }, tools);
  assert.equal(again.id, first.id);
  assert.equal(again.kind, "hurt");
  assert.equal(book.cases.length, 1);
  stepCase(book, first.id, { status: "closed" }, tools);
  const next = openCase(book, site, { kind: "unsafe", device: "d1" }, tools);
  assert.notEqual(next.id, first.id);
});

test("ids count up and colours go round, skipping those in use", () => {
  const { book, tools } = setup();
  const made = ["a", "b", "c", "d"].map((d) => openCase(book, site, { kind: "tight", device: d }, tools));
  assert.deepEqual(made.map((c) => c.id), ["c-001", "c-002", "c-003", "c-004"]);
  assert.deepEqual(made.map((c) => c.colour), ["green", "blue", "magenta", "orange"]);
  // Blue is freed; green, magenta and orange are still held, so the next case is blue.
  stepCase(book, "c-002", { status: "closed" }, tools);
  assert.equal(openCase(book, site, { kind: "tight", device: "e" }, tools).colour, "blue");
  // All four held: the round carries on and a colour repeats.
  assert.equal(openCase(book, site, { kind: "tight", device: "f" }, tools).colour, "magenta");
});

test("the suggested team is the free team of the right kind that arrives soonest", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "hurt", device: "d1", x: 20, y: 40 }, tools);
  assert.equal(c.suggested_team, "medic-near");
  assert.equal(openCase(book, site, { kind: "unsafe", device: "d2" }, tools).suggested_team, "security-1");
  assert.equal(openCase(book, site, { kind: "lost", device: "d3" }, tools).suggested_team, null);
  assert.equal(openCase(book, site, { kind: "tight", device: "d4" }, tools).suggested_team, null);
});

test("the suggestion moves on when the nearest team becomes busy, and back when it is free", () => {
  const { book, tools } = setup();
  const first = openCase(book, site, { kind: "hurt", device: "d1", x: 20, y: 40 }, tools);
  const second = openCase(book, site, { kind: "hurt", device: "d2", x: 30, y: 40 }, tools);
  assert.equal(second.suggested_team, "medic-near");
  assignCase(book, first.id, { team: "medic-near" }, tools);
  assert.equal(second.suggested_team, "medic-far");
  stepCase(book, first.id, { status: "closed" }, tools);
  assert.equal(second.suggested_team, "medic-near");
});

test("assign, with the person, closed: the full run", () => {
  const { book, tools, clock } = setup();
  const c = openCase(book, site, { kind: "collapsed", device: "d1", x: 10, y: 30 }, tools);
  const team = book.teams.find((t) => t.id === "medic-near")!;

  clock.at += 10_000;
  assignCase(book, c.id, { team: "medic-near" }, tools);
  assert.equal(c.status, "assigned");
  assert.equal(c.team, "medic-near");
  assert.equal(c.minutes, 0.5); // 40 m at 80 m a minute
  assert.equal(c.assigned_at, "2026-12-12T18:00:10.000Z");
  assert.deepEqual([team.status, team.case], ["busy", c.id]);

  clock.at += 30_000;
  stepCase(book, c.id, { status: "with_person" }, tools);
  assert.equal(c.status, "with_person");
  assert.equal(c.minutes, 0);
  assert.equal(c.with_person_at, "2026-12-12T18:00:40.000Z");
  assert.equal(team.status, "busy");

  clock.at += 60_000;
  stepCase(book, c.id, { status: "closed", note: " Taken to the medical post " }, tools);
  assert.equal(c.status, "closed");
  assert.equal(c.closed_at, "2026-12-12T18:01:40.000Z");
  assert.equal(c.note, "Team: Taken to the medical post");
  assert.deepEqual([team.status, team.case], ["free", null]);

  assert.deepEqual(book.log.map((l) => [l.who, l.what]), [
    ["fan", "Opened: collapsed at arena-left"],
    ["hub", "Assigned to medic-near, 0.5 minutes away"],
    ["medic-near", "With the person"],
    ["medic-near", "Closed: Taken to the medical post"],
  ]);
});

test("assigning is refused when the step is not allowed", () => {
  const { book, tools } = setup();
  const hurt = openCase(book, site, { kind: "hurt", device: "d1" }, tools);
  const other = openCase(book, site, { kind: "hurt", device: "d2" }, tools);
  const report = openCase(book, site, { kind: "tight", device: "d3" }, tools);

  refused(400, () => assignCase(book, hurt.id, {}, tools));
  refused(404, () => assignCase(book, "c-999", { team: "medic-near" }, tools));
  refused(404, () => assignCase(book, hurt.id, { team: "medic-9" }, tools));
  refused(409, () => assignCase(book, hurt.id, { team: "security-1" }, tools)); // wrong kind
  refused(409, () => assignCase(book, report.id, { team: "medic-near" }, tools)); // a report for the hub

  assignCase(book, hurt.id, { team: "medic-near" }, tools);
  refused(409, () => assignCase(book, hurt.id, { team: "medic-far" }, tools)); // not open any more
  refused(409, () => assignCase(book, other.id, { team: "medic-near" }, tools)); // the team is busy
  assert.equal(other.status, "open");
});

test("steps are refused when they are not allowed", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "hurt", device: "d1" }, tools);
  refused(400, () => stepCase(book, c.id, { status: "open" }, tools));
  refused(400, () => stepCase(book, c.id, { status: "closed", note: 5 }, tools));
  refused(404, () => stepCase(book, "c-999", { status: "closed" }, tools));
  refused(409, () => stepCase(book, c.id, { status: "with_person" }, tools)); // not assigned yet
  stepCase(book, c.id, { status: "closed" }, tools);
  refused(409, () => stepCase(book, c.id, { status: "closed" }, tools));
  refused(409, () => stepCase(book, c.id, { status: "with_person" }, tools));
});

test("the hub closes a report straight from open, and its note is marked as the hub's", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "tight", device: "d1" }, tools);
  stepCase(book, c.id, { status: "closed", note: "Stewards sent" }, tools);
  assert.equal(c.status, "closed");
  assert.equal(c.note, "Hub: Stewards sent");
  assert.equal(book.log.at(-1)!.who, "hub");
});

test("the fan can turn the blinking on and off until the case is closed", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "unsafe", device: "d1" }, tools);
  assert.equal(c.blink, false);
  assert.equal(blinkCase(book, c.id, { on: true }, tools).blink, true);
  refused(400, () => blinkCase(book, c.id, { on: "yes" }, tools));
  refused(404, () => blinkCase(book, "c-999", { on: true }, tools));
  stepCase(book, c.id, { status: "closed" }, tools);
  refused(409, () => blinkCase(book, c.id, { on: false }, tools));
});

test("the fan's message follows the status", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "collapsed", device: "d1", x: 10, y: 30 }, tools);
  assert.equal(fanView(book, c.id).message, "We have your call. A team is being sent.");
  assert.equal(fanView(book, c.id).team_name, null);

  assignCase(book, c.id, { team: "medic-far" }, tools);
  // 185 m at 80 m a minute is 2.3 minutes, shown as 2.
  assert.equal(fanView(book, c.id).message, "A medic team is 2 minutes away. Stay where you are. Hold your phone up.");
  assert.equal(fanView(book, c.id).team_name, "Medic Far");

  blinkCase(book, c.id, { on: false }, tools);
  assert.equal(fanView(book, c.id).message, "A medic team is 2 minutes away. Stay where you are.");

  stepCase(book, c.id, { status: "with_person" }, tools);
  assert.equal(fanView(book, c.id).message, "The team is with you.");
  stepCase(book, c.id, { status: "closed" }, tools);
  assert.equal(fanView(book, c.id).message, "This call is closed. Scan again if you need help.");

  const report = openCase(book, site, { kind: "tight", device: "d2" }, tools);
  assert.equal(fanView(book, report.id).message, "Thank you. The control room has your report.");
  refused(404, () => fanView(book, "c-999"));
});

test("a team under a minute away is said to be 1 minute away", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "hurt", device: "d1", x: 10, y: 55 }, tools);
  assignCase(book, c.id, { team: "medic-near" }, tools);
  assert.match(fanView(book, c.id).message, /is 1 minute away/);
});

test("a closed case stays visible for ten minutes, then leaves", () => {
  const { book, tools, clock } = setup();
  const c = openCase(book, site, { kind: "tight", device: "d1" }, tools);
  openCase(book, site, { kind: "tight", device: "d2" }, tools);
  stepCase(book, c.id, { status: "closed" }, tools);
  clock.at += 9 * 60_000;
  assert.equal(visibleCases(book, tools).length, 2);
  clock.at += 2 * 60_000;
  assert.deepEqual(visibleCases(book, tools).map((one) => one.id), ["c-002"]);
});

test("a team list is checked against the site", () => {
  assert.deepEqual(checkTeams(site, seeds), []);
  assert.equal(checkTeams(site, "none").length, 1);
  const problems = checkTeams(site, [
    { id: "a", name: "A", kind: "medic", place: "nowhere" },
    { id: "a", name: "", kind: "pilot", place: "guard" },
  ]);
  assert.equal(problems.length, 4, problems.join("\n"));
});
