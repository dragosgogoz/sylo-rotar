// The route as a few plain steps for a responder: how far, which way to turn,
// and which place the leg goes through, so they can check it against what
// they see around them.

import type { Place, Point, Route, Site } from "@/lib/shapes";

export type Step = { turn: "start" | "left" | "right" | "straight"; metres: number; through: string };

/** The smallest place that holds the point, as the backend does it. */
export function placeAt(site: Site, p: Point): Place | null {
  let best: Place | null = null;
  for (const place of site.places) {
    if (p.x < place.x || p.x > place.x + place.width || p.y < place.y || p.y > place.y + place.height) continue;
    if (!best || place.width * place.height < best.width * best.height) best = place;
  }
  return best;
}

export function routeSteps(route: Route, site: Site): Step[] {
  const steps: Step[] = [];
  const pts = route.points;
  let before: Point | null = null; // the direction of the leg before, as a vector
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const leg = { x: b.x - a.x, y: b.y - a.y };
    const metres = Math.hypot(leg.x, leg.y);
    if (metres < 8) continue;
    let turn: Step["turn"] = "start";
    if (before) {
      // On a screen y grows downwards, so a positive cross product is a turn to the right.
      const cross = before.x * leg.y - before.y * leg.x;
      const dot = before.x * leg.x + before.y * leg.y;
      const angle = Math.abs(Math.atan2(cross, dot)) * (180 / Math.PI);
      turn = angle < 25 ? "straight" : cross > 0 ? "right" : "left";
    }
    const through = placeAt(site, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })?.name ?? "open ground";
    const last = steps[steps.length - 1];
    if (last && turn === "straight" && last.through === through) last.metres += metres;
    else steps.push({ turn, metres, through });
    before = leg;
  }
  return steps;
}

export function stepWords(step: Step): string {
  const metres = `${Math.max(10, Math.round(step.metres / 10) * 10)} m`;
  if (step.turn === "start") return `Go ${metres} through ${step.through}`;
  if (step.turn === "straight") return `Keep straight, ${metres} through ${step.through}`;
  return `Turn ${step.turn}, ${metres} through ${step.through}`;
}
