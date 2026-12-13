import assert from "node:assert/strict";
import { test } from "node:test";
import type { Level } from "../shapes.ts";
import { type Camera, CameraBusy, FRESH_MS, cameraViews, newWatch, readFrame, withCameras } from "./cameras.ts";
import { type Grader, parseReading } from "./vision.ts";

const cam: Camera = { id: "cam", name: "Camera", places: ["left", "right"], clip: "/c.mp4", source: "test" };
const levels: { [id: string]: Level } = { left: 1, right: 2, far: 3 };
const frame = Buffer.from([0xff, 0xd8, 0xff]);
const says = (level: Level): Grader => async () => ({ level, people_per_m2: "2-4", confidence: "medium", reason: "test" });

test("a plain JSON answer is read", () => {
  assert.deepEqual(parseReading('{"level": 4, "people_per_m2": "2-4", "confidence": "low", "reason": "Dense."}'), {
    level: 4,
    people_per_m2: "2-4",
    confidence: "low",
    reason: "Dense.",
  });
});

test("an answer in a code fence, with words round it, is read", () => {
  const text = 'Here it is:\n```json\n{"level": "2", "people_per_m2": "0.5-1", "confidence": "HIGH", "reason": " Open ground. "}\n```';
  assert.deepEqual(parseReading(text), { level: 2, people_per_m2: "0.5-1", confidence: "high", reason: "Open ground." });
});

test("a level outside 1 to 5, or not a whole number, is refused", () => {
  assert.equal(parseReading('{"level": 0}'), null);
  assert.equal(parseReading('{"level": 6}'), null);
  assert.equal(parseReading('{"level": 3.5}'), null);
  assert.equal(parseReading('{"level": "packed"}'), null);
});

test("no JSON, broken JSON and non-text are refused", () => {
  assert.equal(parseReading("I cannot see the image."), null);
  assert.equal(parseReading('{"level": 4'), null);
  assert.equal(parseReading(undefined), null);
});

test("an unknown confidence becomes low", () => {
  assert.equal(parseReading('{"level": 3, "confidence": "certain"}')?.confidence, "low");
});

test("a fresh reading sets the level of every place its camera watches, and nothing else", async () => {
  const watch = newWatch();
  await readFrame(watch, cam, frame, says(5), () => 1000);
  const out = withCameras(levels, watch, 2000, [cam]);
  assert.deepEqual(out, { left: 5, right: 5, far: 3 });
  assert.deepEqual(levels, { left: 1, right: 2, far: 3 }, "the input is left as it was");
});

test("a reading older than a minute is no longer used, but is still shown", async () => {
  const watch = newWatch();
  await readFrame(watch, cam, frame, says(5), () => 1000);
  const later = 1000 + FRESH_MS + 1;
  assert.deepEqual(withCameras(levels, watch, later, [cam]), levels);
  const view = cameraViews(watch, later, [cam])[0];
  assert.equal(view.reading?.level, 5);
  assert.equal(view.reading?.in_use, false);
});

test("with no reading the levels pass through untouched", () => {
  assert.equal(withCameras(levels, newWatch(), 1000, [cam]), levels);
});

test("a camera for a place the site does not have changes nothing", async () => {
  const watch = newWatch();
  const elsewhere: Camera = { ...cam, places: ["nowhere"] };
  await readFrame(watch, elsewhere, frame, says(5), () => 1000);
  assert.deepEqual(withCameras(levels, watch, 1000, [elsewhere]), levels);
});

test("a second frame is refused while the first is being read", async () => {
  const watch = newWatch();
  let finish: () => void = () => {};
  const slow: Grader = () =>
    new Promise((resolve) => {
      finish = () => resolve({ level: 3, people_per_m2: "1-2", confidence: "low", reason: "" });
    });
  const first = readFrame(watch, cam, frame, slow);
  assert.equal(cameraViews(watch, 0, [cam])[0].busy, true);
  await assert.rejects(readFrame(watch, cam, frame, says(5)), CameraBusy);
  finish();
  await first;
  assert.equal(cameraViews(watch, 0, [cam])[0].busy, false);
  assert.equal(watch.readings.cam.level, 3);
});

test("a failed reading keeps the last good one and says what went wrong", async () => {
  const watch = newWatch();
  await readFrame(watch, cam, frame, says(4), () => 1000);
  const broken: Grader = async () => {
    throw new Error("no answer");
  };
  await assert.rejects(readFrame(watch, cam, frame, broken, () => 2000));
  const view = cameraViews(watch, 2000, [cam])[0];
  assert.equal(view.reading?.level, 4);
  assert.equal(view.error, "no answer");
  assert.equal(view.busy, false);
});

test("one odd frame does not move the level: the middle of the last three is used", async () => {
  const watch = newWatch();
  const camera = cam;
  let t = 0;
  const answers: Level[] = [4, 2, 4, 4, 5];
  const seen: Level[] = [];
  for (const level of answers) {
    t += 15_000;
    await readFrame(watch, camera, Buffer.from("x"), async () => ({ level, people_per_m2: "2-4", confidence: "low", reason: "r" }), () => t);
    seen.push(watch.readings[camera.id].level);
  }
  assert.deepEqual(seen, [4, 4, 4, 4, 4]);
});

test("every camera has its own id and clip and watches places of the real site; the demo's camera is there", async () => {
  const { CAMERAS } = await import("./cameras.ts");
  const { readFileSync, existsSync } = await import("node:fs");
  const path = await import("node:path");
  const site = JSON.parse(readFileSync(path.join(process.cwd(), "data", "site.json"), "utf8")) as { places: { id: string }[] };
  const ids = new Set(site.places.map((p) => p.id));
  assert.equal(new Set(CAMERAS.map((c) => c.id)).size, CAMERAS.length);
  assert.equal(new Set(CAMERAS.map((c) => c.clip)).size, CAMERAS.length);
  assert.ok(CAMERAS.some((c) => c.id === "cam-main-front"));
  for (const camera of CAMERAS) {
    assert.ok(camera.places.length > 0);
    for (const place of camera.places) assert.ok(ids.has(place), `${camera.id} watches "${place}", which is not on the site`);
    assert.ok(existsSync(path.join(process.cwd(), "public", camera.clip)), `${camera.clip} is missing`);
  }
});
