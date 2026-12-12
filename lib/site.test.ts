import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Site } from "./shapes.ts";
import { checkSite, placeAt } from "./site.ts";

// A small good site. Each test breaks one thing in a copy of it.
function good(): Site {
  return {
    name: "test",
    width: 100,
    height: 100,
    places: [
      { id: "stage", name: "Stage", type: "stage", x: 20, y: 0, width: 60, height: 10 },
      { id: "arena-left", name: "Arena Left", type: "arena", x: 20, y: 10, width: 30, height: 30 },
      { id: "arena-right", name: "Arena Right", type: "arena", x: 50, y: 10, width: 30, height: 30 },
      { id: "plaza", name: "Plaza", type: "junction", x: 35, y: 50, width: 30, height: 30 },
    ],
    paths: [
      { from: "stage", to: "arena-left", use: "service", width: 4 },
      { from: "stage", to: "arena-right", use: "service", width: 4 },
      { from: "arena-left", to: "arena-right", use: "public", width: 30 },
      { from: "arena-left", to: "plaza", use: "public", width: 8 },
      { from: "arena-right", to: "plaza", use: "emergency", width: 8 },
    ],
  };
}

function problemsWith(change: (site: Site) => void): string[] {
  const site = good();
  change(site);
  return checkSite(site);
}

test("a good site has no problems", () => {
  assert.deepEqual(checkSite(good()), []);
});

test("the placeholder site passes", () => {
  const site = JSON.parse(readFileSync("data/site.placeholder.json", "utf8"));
  assert.deepEqual(checkSite(site), []);
});

test("rule 1: an id used twice", () => {
  const p = problemsWith((s) => { s.places[3].id = "stage"; });
  assert.ok(p.some((line) => line.startsWith("Rule 1") && line.includes('"stage"')), p.join("\n"));
});

test("rule 1: a path to a place that does not exist", () => {
  const p = problemsWith((s) => { s.paths[0].to = "nowhere"; });
  assert.ok(p.some((line) => line.startsWith("Rule 1") && line.includes('"nowhere"')), p.join("\n"));
});

test("rule 2: a place outside the plan", () => {
  const p = problemsWith((s) => { s.places[3].x = 90; });
  assert.ok(p.some((line) => line.startsWith("Rule 2") && line.includes('"plaza"')), p.join("\n"));
});

test("rule 3: two arenas that overlap", () => {
  const p = problemsWith((s) => { s.places[2].x = 40; });
  assert.ok(p.some((line) => line.startsWith("Rule 3")), p.join("\n"));
});

test("rule 3: arenas that share an edge are fine", () => {
  assert.ok(!checkSite(good()).some((line) => line.startsWith("Rule 3")));
});

test("rule 4: a place nothing leads to", () => {
  const p = problemsWith((s) => {
    s.places.push({ id: "island", name: "Island", type: "food", x: 0, y: 90, width: 10, height: 10 });
  });
  assert.ok(p.some((line) => line.startsWith("Rule 4") && line.includes("island")), p.join("\n"));
});

test("rule 5: an arena with one way in", () => {
  const p = problemsWith((s) => {
    s.places.push({ id: "arena-far", name: "Arena Far", type: "arena", x: 0, y: 50, width: 20, height: 20 });
    s.paths.push({ from: "arena-far", to: "plaza", use: "public", width: 5 });
  });
  assert.ok(p.some((line) => line.startsWith("Rule 5") && line.includes('"arena-far"')), p.join("\n"));
});

test("a file that is not a site", () => {
  assert.equal(checkSite({ places: "none" }).length, 1);
});

test("an id with capitals or spaces is refused", () => {
  const p = problemsWith((s) => { s.places[3].id = "Main Plaza"; });
  assert.ok(p.some((line) => line.includes("lower case")), p.join("\n"));
});

test("placeAt finds the place under a point", () => {
  assert.equal(placeAt(good(), { x: 60, y: 20 })?.id, "arena-right");
  assert.equal(placeAt(good(), { x: 5, y: 5 }), null);
});
