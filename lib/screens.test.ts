import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Site, Warning } from "./shapes.ts";
import { screenMessages } from "./screens.ts";

// A field with a plaza on each side, and three screens: by the field, by the east plaza, far away.
const site: Site = {
  name: "test",
  width: 1000,
  height: 300,
  places: [
    { id: "west", name: "West Plaza", type: "junction", x: 0, y: 100, width: 100, height: 100 },
    { id: "field", name: "The Field", type: "arena", x: 100, y: 100, width: 200, height: 100 },
    { id: "east", name: "East Plaza", type: "junction", x: 300, y: 100, width: 100, height: 100 },
    { id: "far", name: "Far Plaza", type: "junction", x: 800, y: 100, width: 100, height: 100 },
  ],
  paths: [],
  screens: [
    { id: "s-field", label: "Field", x: 310, y: 150 },
    { id: "s-east", label: "East", x: 390, y: 150 },
    { id: "s-far", label: "Far", x: 850, y: 150 },
  ],
};
const calm = { west: 1, field: 1, east: 1, far: 1 } as const;
const warning: Warning = { place: "field", level: 5, reports: 0, since: "2026-12-13T01:00:00.000Z" };

test("a calm site: every screen keeps its usual content", () => {
  for (const s of screenMessages(site, calm, [], [])) assert.deepEqual([s.message, s.tone], ["", "none"]);
});

test("a site without screens gives none", () => {
  assert.deepEqual(screenMessages({ ...site, screens: undefined }, calm, [warning], []), []);
});

test("screens near a full place send people toward the nearest calm place, away from it", () => {
  const out = screenMessages(site, { ...calm, field: 5 }, [warning], []);
  assert.equal(out[0].message, "THIS AREA IS FULL · PLEASE MOVE TOWARD EAST PLAZA");
  assert.equal(out[0].tone, "crowd");
  assert.equal(out[1].tone, "crowd");
  assert.equal(out[2].tone, "none");
});

test("a busy neighbour is not offered", () => {
  const out = screenMessages(site, { ...calm, field: 5, east: 4 }, [warning], []);
  assert.equal(out[0].message, "THIS AREA IS FULL · PLEASE MOVE TOWARD FAR PLAZA");
});

test("with nowhere calm, the screen only asks people not to come closer", () => {
  const out = screenMessages(site, { west: 4, field: 5, east: 4, far: 4 }, [warning], []);
  assert.equal(out[0].message, "THIS AREA IS FULL · PLEASE DO NOT COME CLOSER");
});

test("a team's way to a critical call comes first on the screens it passes", () => {
  const way = [{ x: 400, y: 220 }, { x: 200, y: 150 }];
  const out = screenMessages(site, { ...calm, field: 5 }, [warning], [way]);
  assert.equal(out[0].message, "MEDICAL TEAM COMING THROUGH · PLEASE MAKE SPACE");
  assert.equal(out[1].tone, "medical");
  assert.equal(out[2].tone, "none");
});

test("the real site's screens stand on public ground, each with its own id", () => {
  const real = JSON.parse(readFileSync(path.join(process.cwd(), "data", "site.json"), "utf8")) as Site;
  const screens = real.screens ?? [];
  assert.ok(screens.length >= 10 && screens.length <= 14);
  assert.equal(new Set(screens.map((s) => s.id)).size, screens.length);
  const w = real.walkable!;
  for (const s of screens) assert.equal(w.grid[Math.floor(s.y / w.cell)][Math.floor(s.x / w.cell)], ".", s.id);
});
