import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Site } from "./shapes.ts";
import { guide } from "./guidance.ts";

// A small site: a post on the left, a plaza, a field split in two, a stage above the field.
const site: Site = {
  name: "test",
  width: 400,
  height: 200,
  places: [
    { id: "post", name: "Medical Post", type: "medical", x: 0, y: 80, width: 40, height: 40 },
    { id: "plaza", name: "West Plaza", type: "junction", x: 40, y: 60, width: 100, height: 80 },
    { id: "field-west", name: "Field West", type: "arena", x: 140, y: 60, width: 100, height: 80 },
    { id: "field-east", name: "Field East", type: "arena", x: 240, y: 60, width: 100, height: 80 },
    { id: "stage", name: "Big Stage", type: "stage", x: 140, y: 0, width: 200, height: 40 },
  ],
  paths: [],
};

test("no line, no steps", () => {
  assert.deepEqual(guide(site, []), []);
  assert.deepEqual(guide(site, [{ x: 10, y: 100 }]), []);
});

test("a way across the site is told place by place", () => {
  const steps = guide(site, [
    { x: 20, y: 100 },
    { x: 300, y: 100 },
  ]);
  assert.deepEqual(
    steps.map((s) => s.kind),
    ["leave", "go", "go", "enter", "arrive"],
  );
  assert.equal(steps[0].text, "Leave Medical Post.");
  assert.match(steps[1].text, /^Cross West Plaza, 100 m/);
  // Walking east with the stage to the north: it is on the left.
  assert.match(steps[2].text, /^Go 100 m through Field West, Big Stage on your left\.$/);
  assert.equal(steps[3].text, "Enter Field East from Field West, on its west side.");
  assert.match(steps[4].text, /^The person is 60 m in, near its middle\. Big Stage is to your left\.$/);
});

test("a way inside one place only says how far", () => {
  const steps = guide(site, [
    { x: 150, y: 100 },
    { x: 220, y: 100 },
  ]);
  assert.deepEqual(
    steps.map((s) => s.kind),
    ["leave", "arrive"],
  );
  assert.match(steps[1].text, /70 m away, inside Field West/);
});

test("staff ground is said as the staff way", () => {
  const withGround: Site = {
    ...site,
    walkable: { cell: 10, cols: 40, rows: 20, key: {}, grid: Array.from({ length: 20 }, () => "s".repeat(14) + ".".repeat(26)) },
  };
  const steps = guide(withGround, [
    { x: 20, y: 100 },
    { x: 300, y: 100 },
  ]);
  assert.match(steps[1].text, /^Take the staff way through West Plaza/);
  assert.equal(steps[1].staff, true);
});

test("on the real site every step names a real place and the list stays short", () => {
  const real = JSON.parse(readFileSync(path.join(process.cwd(), "data", "site.json"), "utf8")) as Site;
  const post = real.places.find((p) => p.id === "medical-stage-east")!;
  const steps = guide(real, [
    { x: post.x + post.width / 2, y: post.y + post.height / 2 },
    { x: 360, y: 750 },
    { x: 240, y: 750 },
    { x: 240, y: 650 },
  ]);
  assert.ok(steps.length >= 3 && steps.length <= 7, `got ${steps.length} steps`);
  assert.equal(steps[0].text, "Leave Medical Post Stage East.");
  assert.ok(
    steps.some((s) => /along the pit in front of Beach, Please! Stage/.test(s.text)),
    steps.map((s) => s.text).join(" | "),
  );
  for (const s of steps) if (s.place) assert.ok(real.places.some((p) => p.id === s.place));
});

test("each step says where along the way it starts, in order", () => {
  const steps = guide(site, [
    { x: 20, y: 100 },
    { x: 300, y: 100 },
  ]);
  assert.deepEqual(
    steps.map((s) => s.from),
    [0, 25, 125, 200, 225],
  );
});
