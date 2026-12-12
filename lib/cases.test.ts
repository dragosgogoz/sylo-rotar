import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Book, type Tools, Refusal, assignCase, beaconView, blinkCase, callerZone, checkTeams, fanView,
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

// ---- Wristbands, match codes, beacons ----

test("a call keeps the wristband's code, in capitals, and a call without one still works", () => {
  const { book, tools } = setup();
  const a = openCase(book, site, { kind: "hurt", device: "d-1", wristband: "bp-7k2m-91" }, tools);
  assert.equal(a.wristband, "BP-7K2M-91");
  assert.equal(a.flagged, false);
  const b = openCase(book, site, { kind: "hurt", device: "d-2" }, tools);
  assert.equal(b.wristband, null);
  assert.notEqual(a.id, b.id);
});

test("a wristband code that is not a code is refused", () => {
  const { book, tools } = setup();
  for (const wristband of ["", "ab", "has space", "x".repeat(30), 42, "BP--1", "<script>"]) {
    refused(400, () => openCase(book, site, { kind: "hurt", device: "d-1", wristband }, tools));
  }
});

test("one wristband holds one call: a second phone that scans it joins that call", () => {
  const { book, tools } = setup();
  const first = openCase(book, site, { kind: "collapsed", device: "d-owner", wristband: "BP-AAAA-01" }, tools);
  const friend = openCase(book, site, { kind: "hurt", device: "d-friend", wristband: "BP-AAAA-01" }, tools);
  assert.equal(friend.id, first.id);
  assert.equal(book.cases.length, 1);
  assert.equal(book.devices["d-friend"], first.id);
  // Once it is closed the wristband can call again.
  stepCase(book, first.id, { status: "closed" }, tools);
  const again = openCase(book, site, { kind: "hurt", device: "d-owner", wristband: "BP-AAAA-01" }, tools);
  assert.notEqual(again.id, first.id);
});

test("a wristband is flagged after two calls closed as false alarms, and not before", () => {
  const { book, tools } = setup();
  const call = () => openCase(book, site, { kind: "hurt", device: "d-1", wristband: "BP-FAKE-77" }, tools);
  const one = call();
  stepCase(book, one.id, { status: "closed", false_alarm: true }, tools);
  const two = call();
  assert.equal(two.flagged, false);
  stepCase(book, two.id, { status: "closed", false_alarm: true, note: "nobody there" }, tools);
  const three = call();
  assert.equal(three.flagged, true);
  assert.match(book.log.at(-1)!.what, /flagged/);
  // Another wristband is not touched, and an ordinary close does not count.
  const other = openCase(book, site, { kind: "hurt", device: "d-2", wristband: "BP-GOOD-01" }, tools);
  assert.equal(other.flagged, false);
  stepCase(book, other.id, { status: "closed" }, tools);
  assert.equal(book.false_alarms?.["BP-GOOD-01"], undefined);
});

test("false_alarm must be true or false, and only goes with closing", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "hurt", device: "d-1", wristband: "BP-AAAA-01" }, tools);
  assignCase(book, c.id, { team: "medic-near" }, tools);
  refused(400, () => stepCase(book, c.id, { status: "with_person", false_alarm: true }, tools));
  refused(400, () => stepCase(book, c.id, { status: "closed", false_alarm: "yes" }, tools));
});

test("a caller's short line is kept on the case, cut to 200 characters", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "lost", device: "d-1", note: "  I lost someone  " }, tools);
  assert.equal(c.note, "Caller: I lost someone");
  const long = openCase(book, site, { kind: "other", device: "d-2", note: "x".repeat(500) }, tools);
  assert.equal(long.note.length, "Caller: ".length + 200);
  refused(400, () => openCase(book, site, { kind: "other", device: "d-3", note: 5 }, tools));
});

test("the match code is the colour's letter and the case number", () => {
  const { book, tools } = setup();
  const codes = ["d-1", "d-2", "d-3", "d-4", "d-5"].map((device) => openCase(book, site, { kind: "hurt", device }, tools).code);
  assert.deepEqual(codes, ["G-1", "B-2", "M-3", "O-4", "G-5"]);
});

test("each case has its own beacon key, and the store's token is used when given", () => {
  const { book, tools } = setup();
  let n = 0;
  const a = openCase(book, site, { kind: "hurt", device: "d-1" }, { ...tools, random: () => (n++ % 36) / 36 });
  assert.equal(a.beacon_key.length, 16);
  const b = openCase(book, site, { kind: "hurt", device: "d-2" }, { ...tools, token: () => "from-the-store" });
  assert.equal(b.beacon_key, "from-the-store");
});

test("the beacon answers only with the right key, and tells nothing about the person", () => {
  const { book, tools } = setup();
  const c = openCase(book, site, { kind: "collapsed", device: "d-1", wristband: "BP-AAAA-01", note: "by the bar" }, { ...tools, token: () => "right-key" });
  refused(404, () => beaconView(book, c.id, "wrong-key", "v-1", tools));
  refused(404, () => beaconView(book, c.id, null, "v-1", tools));
  refused(404, () => beaconView(book, c.id, "", "v-1", tools));
  refused(404, () => beaconView(book, "c-999", "right-key", "v-1", tools));
  const view = beaconView(book, c.id, "right-key", "v-1", tools);
  assert.deepEqual(view, { colour: "green", code: "G-1", status: "open", team_kind: "medic", blink: true });
});

test("friends' phones are counted while a team is on its way, for ten seconds each", () => {
  const { book, tools, clock } = setup();
  const c = openCase(book, site, { kind: "hurt", device: "d-1" }, { ...tools, token: () => "k" });
  // Before a team is sent nobody is signalling.
  beaconView(book, c.id, "k", "v-1", tools);
  assert.equal(fanView(book, c.id, tools).friends, 0);
  assignCase(book, c.id, { team: "medic-near" }, tools);
  beaconView(book, c.id, "k", "v-1", tools);
  beaconView(book, c.id, "k", "v-1", tools);
  beaconView(book, c.id, "k", "v-2", tools);
  beaconView(book, c.id, "k", null, tools);
  assert.equal(fanView(book, c.id, tools).friends, 2);
  clock.at += 6_000;
  beaconView(book, c.id, "k", "v-2", tools);
  clock.at += 6_000;
  assert.equal(fanView(book, c.id, tools).friends, 1);
  stepCase(book, c.id, { status: "closed" }, tools);
  assert.equal(fanView(book, c.id, tools).friends, 0);
});
