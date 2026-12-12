// What each public screen on the site shows now. Plain code: the same
// warnings and routes always give the same messages.
//
// A screen near a team on its way to a critical call asks people to make
// space; a screen near a place that is too full sends people toward the
// nearest calm place. Every other screen keeps its usual festival content.

import type { Level, Place, Point, ScreenView, Site, Warning } from "./shapes.ts";

/** A screen speaks for a full place this close to it, in metres. */
export const CROWD_REACH_M = 120;
/** A screen speaks for a team whose way passes this close to it, in metres. */
export const TEAM_REACH_M = 80;

const CALM: Level = 2;
/** Places people can be sent toward. */
const OPEN_TYPES = ["arena", "junction", "food"];

function centreOf(p: Place): Point {
  return { x: p.x + p.width / 2, y: p.y + p.height / 2 };
}

/** Metres from a point to the nearest part of a place. */
function toPlace(p: Point, place: Place): number {
  const dx = Math.max(place.x - p.x, 0, p.x - (place.x + place.width));
  const dy = Math.max(place.y - p.y, 0, p.y - (place.y + place.height));
  return Math.hypot(dx, dy);
}

function toStretch(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Metres from a point to a way. */
function toWay(p: Point, way: Point[]): number {
  if (way.length === 1) return Math.hypot(p.x - way[0].x, p.y - way[0].y);
  let best = Infinity;
  for (let i = 0; i + 1 < way.length; i++) best = Math.min(best, toStretch(p, way[i], way[i + 1]));
  return best;
}

/**
 * The message of every screen. `ways` are the lines of the teams now going
 * to critical calls, from the team to the person.
 */
export function screenMessages(site: Site, level: { [placeId: string]: Level }, warnings: Warning[], ways: Point[][]): ScreenView[] {
  const full = warnings.map((w) => site.places.find((p) => p.id === w.place)).filter((p): p is Place => Boolean(p));
  const calm = site.places.filter((p) => OPEN_TYPES.includes(p.type) && (level[p.id] ?? 1) <= CALM && !full.includes(p));

  return (site.screens ?? []).map((screen) => {
    if (ways.some((way) => way.length > 0 && toWay(screen, way) <= TEAM_REACH_M)) {
      return { id: screen.id, message: "MEDICAL TEAM COMING THROUGH · PLEASE MAKE SPACE", tone: "medical" as const };
    }
    let near: Place | null = null;
    let nearM = CROWD_REACH_M;
    for (const place of full) {
      const m = toPlace(screen, place);
      if (m <= nearM) {
        near = place;
        nearM = m;
      }
    }
    if (!near) return { id: screen.id, message: "", tone: "none" as const };

    // The nearest calm place on the screen's own side: one nearer to the full place than to the screen would lead back into it.
    const heart = centreOf(near);
    let toward: Place | null = null;
    let towardM = Infinity;
    for (const place of calm) {
      const c = centreOf(place);
      const m = Math.hypot(c.x - screen.x, c.y - screen.y);
      if (Math.hypot(c.x - heart.x, c.y - heart.y) <= m) continue;
      if (m < towardM) {
        toward = place;
        towardM = m;
      }
    }
    const message = toward ? `THIS AREA IS FULL · PLEASE MOVE TOWARD ${toward.name.toUpperCase()}` : "THIS AREA IS FULL · PLEASE DO NOT COME CLOSER";
    return { id: screen.id, message, tone: "crowd" as const };
  });
}
