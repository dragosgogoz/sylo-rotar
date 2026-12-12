import assert from "node:assert/strict";
import { test } from "node:test";
import { type Tools, newBook, openCase } from "./cases.ts";
import type { Level, Site } from "./shapes.ts";
import { warningsNow } from "./warnings.ts";

const site: Site = {
  name: "test",
  width: 100,
  height: 50,
  places: [
    { id: "left", name: "Left", type: "arena", x: 0, y: 0, width: 50, height: 50 },
    { id: "right", name: "Right", type: "arena", x: 50, y: 0, width: 50, height: 50 },
  ],
  paths: [],
};

function setup() {
  const clock = { at: Date.parse("2026-12-12T18:00:00Z") };
  const tools: Tools = { now: () => new Date(clock.at), random: () => 0.5, travel: () => 1 };
  return { book: newBook(site, []), tools, clock };
}

const calm: { [id: string]: Level } = { left: 2, right: 3 };

test("no warning on a calm site", () => {
  const { book, tools } = setup();
  assert.deepEqual(warningsNow(book, calm, {}, tools.now()), []);
});

test("a place at level 5 is warned about, and the first time is kept", () => {
  const { book, tools, clock } = setup();
  const since = {};
  const first = warningsNow(book, { left: 5, right: 3 }, since, tools.now());
  assert.deepEqual(first, [{ place: "left", level: 5, reports: 0, since: "2026-12-12T18:00:00.000Z" }]);
  clock.at += 30_000;
  assert.equal(warningsNow(book, { left: 5, right: 3 }, since, tools.now())[0].since, "2026-12-12T18:00:00.000Z");
  // It ends, and a later warning starts its own clock.
  assert.deepEqual(warningsNow(book, calm, since, tools.now()), []);
  clock.at += 30_000;
  assert.equal(warningsNow(book, { left: 5, right: 3 }, since, tools.now())[0].since, "2026-12-12T18:01:00.000Z");
});

test("three too-tight reports from one place within five minutes raise a warning", () => {
  const { book, tools, clock } = setup();
  openCase(book, site, { kind: "tight", device: "a", place: "right" }, tools);
  openCase(book, site, { kind: "tight", device: "b", place: "right" }, tools);
  openCase(book, site, { kind: "tight", device: "c", place: "left" }, tools);
  openCase(book, site, { kind: "hurt", device: "d", place: "right" }, tools);
  assert.deepEqual(warningsNow(book, calm, {}, tools.now()), []);

  clock.at += 60_000;
  openCase(book, site, { kind: "tight", device: "e", place: "right" }, tools);
  const warnings = warningsNow(book, calm, {}, tools.now());
  assert.deepEqual(warnings.map((w) => [w.place, w.level, w.reports]), [["right", 3, 3]]);

  // Five minutes after the first two, they no longer count.
  clock.at += 4.5 * 60_000;
  assert.deepEqual(warningsNow(book, calm, {}, tools.now()), []);
});
