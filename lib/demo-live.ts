// The demo's script joined to the live app: each step of lib/demo-run.ts is
// done here on the real cases, crowd and cameras. The story moves when a
// screen asks for the state, like everything else, so nothing runs unseen.

import { demoReading } from "./ai/cameras.ts";
import { assignCase, openCase, stepCase } from "./cases.ts";
import { crowdLevels, setStarts, surge } from "./crowd.ts";
import { type DemoActions, type DemoRun, demoView, startDemo, tickDemo } from "./demo-run.ts";
import type { DemoView, Level } from "./shapes.ts";
import { loadSite, placeAt } from "./site.ts";
import { blockPlace, book, crowd, reset, routeOf, save, tools, watch } from "./store.ts";

const shelf = globalThis as { __syloDemo?: DemoRun | null };

/** Where the story happens on the real site; on another site the first stage and its nearest field stand in. */
const STAGE = "main-stage";
/** Just behind the packed front: the straight way from the stage crosses the dense crowd, the way round does not. */
const CALL_ZONE = "main-arena-mid-centre";
const CAMERA = "cam-main-front";
/** The zones that camera watches: the front of the main field. */
const FRONT = ["main-arena-front-west", "main-arena-front-centre", "main-arena-front-east"];
/** The headline is the stage's third set. */
const SETS_TO_HEADLINE = 3;
/** Invented, like every wristband code in this demo. */
const WRISTBAND = "BP-DEMO-26";
const ARRIVED_M = 12;
/** Where the later calls of the story come from, away from the first one. */
const ELSEWHERE = { danger: "market-east", lost: "food-court-north-east", report: "market-central" } as const;
const ELSEWHERE_BAND = { danger: "BP-DEMO-58", lost: "BP-DEMO-73", report: "BP-DEMO-90" } as const;

function quietly(work: () => void) {
  try {
    work();
  } catch {
    // A step that cannot happen on this site is skipped; the story goes on.
  }
}

const actions: DemoActions = {
  reset: () => reset(),
  setStarts: () => {
    const site = loadSite();
    const stage = site.places.some((p) => p.id === STAGE) ? STAGE : site.places.find((p) => p.type === "stage")?.id;
    if (!stage) return;
    quietly(() => {
      for (let i = 0; i < SETS_TO_HEADLINE; i++) setStarts(crowd(), stage, Math.random);
    });
    // The front fills at once, so the story does not wait three minutes for the walkers.
    for (const zone of FRONT) quietly(() => surge(crowd(), zone, Math.random));
  },
  cameraReads: () => {
    // The camera agrees with what stands in front of it, and never says less than "shoulder to shoulder".
    const levels = crowdLevels(crowd());
    const seen = Math.max(4, ...FRONT.map((zone) => levels[zone] ?? 1)) as Level;
    demoReading(watch(), CAMERA, seen, Date.now());
  },
  openCall: () => {
    const site = loadSite();
    const zone = site.places.find((p) => p.id === CALL_ZONE) ?? site.places.find((p) => p.type === "arena");
    if (!zone) return null;
    try {
      const c = openCase(
        book(),
        site,
        { kind: "collapsed", device: `demo-${Date.now().toString(36)}`, wristband: WRISTBAND, x: zone.x + zone.width * 0.5, y: zone.y + zone.height * 0.5 },
        tools(),
      );
      save();
      return c.id;
    } catch {
      return null;
    }
  },
  send: (id) => {
    const c = book().cases.find((one) => one.id === id);
    // The presenter may have pressed "Send" already.
    if (!c || c.status !== "open") return;
    const team = c.suggested_team ?? book().teams.find((t) => t.kind === c.team_kind && t.status === "free")?.id;
    if (!team) return;
    quietly(() => {
      assignCase(book(), id, { team }, tools());
      save();
    });
  },
  packTheWay: (id) => {
    const b = book();
    const c = b.cases.find((one) => one.id === id);
    const team = c ? b.teams.find((t) => t.id === c.team) : undefined;
    if (!c || !team || c.status !== "assigned") return;
    const site = loadSite();
    const points = routeOf(team, c).points;
    // A public place the team has still to cross, well ahead of it so the crowd has time to gather; never the person's own zone.
    // Spots at fixed shares of the way's length (its points are few and far apart after straightening).
    let total = 0;
    for (let k = 1; k < points.length; k++) total += Math.hypot(points[k].x - points[k - 1].x, points[k].y - points[k - 1].y);
    const spotAt = (share: number) => {
      let left = total * share;
      for (let k = 1; k < points.length; k++) {
        const len = Math.hypot(points[k].x - points[k - 1].x, points[k].y - points[k - 1].y);
        if (left <= len && len > 0) return { x: points[k - 1].x + ((points[k].x - points[k - 1].x) * left) / len, y: points[k - 1].y + ((points[k].y - points[k - 1].y) * left) / len };
        left -= len;
      }
      return points[points.length - 1];
    };
    // A public place the team has still to cross, ahead of it; never the person's own zone.
    const order = total > 0 ? [0.45, 0.55, 0.35, 0.65, 0.25, 0.75].map(spotAt) : [];
    // Two places, so the old way becomes clearly slower than a way round.
    let packed = 0;
    const done = new Set<string>();
    for (const p of order) {
      const place = p ? placeAt(site, p) : null;
      if (!place || place.id === c.place || done.has(place.id)) continue;
      if (!["arena", "junction", "food", "service"].includes(place.type)) continue;
      done.add(place.id);
      try {
        surge(crowd(), place.id, Math.random);
        blockPlace(place.id);
        packed += 1;
        if (packed >= 1) return;
      } catch {
        continue;
      }
    }
  },
  wayChanged: (id) => {
    const b = book();
    const c = b.cases.find((one) => one.id === id);
    const team = c ? b.teams.find((t) => t.id === c.team) : undefined;
    if (!c || !team || c.status !== "assigned") return false;
    return routeOf(team, c).changed_because !== null;
  },
  arrived: (id) => {
    const b = book();
    const c = b.cases.find((one) => one.id === id);
    const team = c ? b.teams.find((t) => t.id === c.team) : undefined;
    if (!c || !team) return false;
    if (c.status === "with_person" || c.status === "closed") return true;
    return c.status === "assigned" && Math.hypot(team.x - c.x, team.y - c.y) <= ARRIVED_M;
  },
  withPerson: (id) => {
    const c = book().cases.find((one) => one.id === id);
    if (!c || c.status !== "assigned") return;
    quietly(() => {
      stepCase(book(), id, { status: "with_person" }, tools());
      save();
    });
  },
  close: (id) => {
    const c = book().cases.find((one) => one.id === id);
    if (!c || c.status === "closed" || c.status === "open") return;
    quietly(() => {
      stepCase(book(), id, { status: "closed", note: "Demo: handed to the medical post." }, tools());
      save();
    });
  },
  another: (kind) => {
    const site = loadSite();
    const zone = site.places.find((p) => p.id === ELSEWHERE[kind]) ?? site.places.find((p) => p.type === "food" || p.type === "junction");
    if (!zone) return null;
    try {
      const c = openCase(
        book(),
        site,
        { kind, device: `demo-${kind}-${Date.now().toString(36)}`, wristband: ELSEWHERE_BAND[kind], x: zone.x + zone.width * 0.5, y: zone.y + zone.height * 0.5 },
        tools(),
      );
      const team = c.suggested_team ?? (c.team_kind ? book().teams.find((t) => t.kind === c.team_kind && t.status === "free")?.id : undefined);
      if (team) quietly(() => assignCase(book(), c.id, { team }, tools()));
      save();
      return c.id;
    } catch {
      return null;
    }
  },
};

/** Starts the story from the beginning; a story already running starts again. */
export function runDemo() {
  shelf.__syloDemo = startDemo(Date.now());
  demoNow();
}

/** Stops the story and leaves everything as it is. */
export function stopDemo() {
  shelf.__syloDemo = null;
}

/** Brings the story up to now and says which step is on, or null when no story is running. */
export function demoNow(): DemoView | null {
  const run = shelf.__syloDemo;
  if (!run) return null;
  if (!tickDemo(run, Date.now(), actions)) {
    shelf.__syloDemo = null;
    return null;
  }
  return demoView(run);
}
