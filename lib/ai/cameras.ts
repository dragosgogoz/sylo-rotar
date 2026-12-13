// The cameras over the site and what the model last read from each.
//
// A reading younger than a minute stands in for the simulated crowd in the
// places its camera watches: the camera is the first source, the simulation
// the second. Older readings are shown but no longer used.

import type { CameraView, Level } from "../shapes.ts";
import type { Grader, Reading } from "./vision.ts";

export type Camera = {
  id: string;
  name: string;
  /** The places this camera looks at. One reading sets the level of all of them. */
  places: string[];
  /** The clip that stands in for the live picture. */
  clip: string;
  /** Where the clip is from, said on the screen. */
  source: string;
};

/** Stock clips, not this festival. A real site would list its own cameras here. */
export const CAMERAS: Camera[] = [
  {
    id: "cam-main-front",
    name: "Camera 1 · Main Field Front",
    places: ["main-arena-front-west", "main-arena-front-centre", "main-arena-front-east"],
    clip: "/cameras/main-front.mp4",
    source: "Stock footage, not this festival",
  },
  {
    id: "cam-main-middle",
    name: "Camera 2 · Main Field Middle",
    places: ["main-arena-mid-west", "main-arena-mid-centre", "main-arena-mid-east"],
    clip: "/cameras/main-middle.mp4",
    source: "Stock footage, not this festival",
  },
  {
    id: "cam-nibiru",
    name: "Camera 3 · NIBIRU Field",
    places: ["nibiru-arena-front-west", "nibiru-arena-front-east"],
    clip: "/cameras/nibiru-field.mp4",
    source: "Stock footage, not this festival",
  },
  {
    id: "cam-market",
    name: "Camera 4 · Central Market",
    places: ["market-central"],
    clip: "/cameras/central-market.mp4",
    source: "Stock footage, not this festival",
  },
  {
    id: "cam-plaza",
    name: "Camera 5 · East Plaza",
    places: ["plaza-i"],
    clip: "/cameras/east-plaza.mp4",
    source: "Stock footage, not this festival",
  },
  {
    id: "cam-promenade",
    name: "Camera 6 · Mid Promenade",
    places: ["promenade-mid"],
    clip: "/cameras/promenade.mp4",
    source: "Stock footage, not this festival",
  },
];

/** How long a reading stands in for the simulated crowd. */
export const FRESH_MS = 60_000;

export type Watch = {
  readings: { [cameraId: string]: Reading & { at: number; took_ms: number } };
  busy: { [cameraId: string]: boolean };
  errors: { [cameraId: string]: string };
  /** The last few raw levels per camera, newest last, used to steady the level. */
  recent?: { [cameraId: string]: { level: Level; at: number }[] };
};

/** One frame can be misread, so the level in use is the middle of the last three (the higher one of two). */
const STEADY_OVER = 3;
const STEADY_MS = 120_000;

function steady(levels: Level[]): Level {
  const sorted = [...levels].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function newWatch(): Watch {
  return { readings: {}, busy: {}, errors: {} };
}

export class CameraBusy extends Error {}

/**
 * Reads one frame. Only one frame per camera is read at a time; a second one
 * that arrives meanwhile is refused, so frames never queue up.
 */
export async function readFrame(watch: Watch, camera: Camera, jpeg: Buffer, grader: Grader, now: () => number = Date.now): Promise<void> {
  if (watch.busy[camera.id]) throw new CameraBusy(`${camera.name} is still reading its last frame.`);
  watch.busy[camera.id] = true;
  const started = now();
  try {
    const reading = await grader(jpeg);
    const at = now();
    const recent = ((watch.recent ??= {})[camera.id] ??= []);
    recent.push({ level: reading.level, at });
    const kept = recent.filter((r) => at - r.at <= STEADY_MS).slice(-STEADY_OVER);
    watch.recent[camera.id] = kept;
    watch.readings[camera.id] = { ...reading, level: steady(kept.map((r) => r.level)), at, took_ms: at - started };
    delete watch.errors[camera.id];
  } catch (e) {
    watch.errors[camera.id] = (e as Error).message;
    throw e;
  } finally {
    watch.busy[camera.id] = false;
  }
}

/** The levels with every fresh camera reading laid over them. The input is not changed. */
export function withCameras(
  levels: { [placeId: string]: Level },
  watch: Watch,
  now: number,
  cameras: Camera[] = CAMERAS,
): { [placeId: string]: Level } {
  let out = levels;
  for (const camera of cameras) {
    const reading = watch.readings[camera.id];
    if (!reading || now - reading.at > FRESH_MS) continue;
    for (const place of camera.places) {
      if (!(place in levels)) continue; // a camera for a place this site does not have
      if (out === levels) out = { ...levels };
      out[place] = reading.level;
    }
  }
  return out;
}

/** What the screens are told about each camera. */
export function cameraViews(watch: Watch, now: number, cameras: Camera[] = CAMERAS): CameraView[] {
  return cameras.map((camera) => {
    const reading = watch.readings[camera.id];
    return {
      id: camera.id,
      name: camera.name,
      places: camera.places,
      clip: camera.clip,
      source: camera.source,
      busy: Boolean(watch.busy[camera.id]),
      error: watch.errors[camera.id] ?? null,
      reading: reading
        ? {
            level: reading.level,
            people_per_m2: reading.people_per_m2,
            confidence: reading.confidence,
            reason: reading.reason,
            at: new Date(reading.at).toISOString(),
            took_ms: reading.took_ms,
            in_use: now - reading.at <= FRESH_MS,
          }
        : null,
    };
  });
}

/**
 * A reading written by the demo's script, so the story does not depend on the
 * model answering in time. A real fresh reading is never overwritten, and the
 * reason says plainly that it is a demo reading.
 */
export function demoReading(watch: Watch, cameraId: string, level: Level, now: number, cameras: Camera[] = CAMERAS): boolean {
  const camera = cameras.find((one) => one.id === cameraId);
  if (!camera) return false;
  const real = watch.readings[camera.id];
  if (real && now - real.at <= FRESH_MS && !real.reason.startsWith("Demo reading")) return false;
  watch.readings[camera.id] = {
    level,
    people_per_m2: level >= 5 ? "4+" : level === 4 ? "2-4" : level === 3 ? "1-2" : "0.5-1",
    confidence: "medium",
    reason: level >= 5 ? "Demo reading: the crowd in front of the stage is packed, with no gaps to be seen." : "Demo reading: the crowd in front of the stage looks shoulder to shoulder.",
    at: now,
    took_ms: 0,
  };
  return true;
}
