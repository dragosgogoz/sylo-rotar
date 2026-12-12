// The way from a team to a person.
//
// INTERIM, until step 5: a straight line at open-ground speed. It ignores the
// paths and the crowd. The real route (minutes per path by crowd level, the
// search, the last leg) replaces these two functions and keeps their answers'
// shape.

import type { Case, Point, Route, Team } from "./shapes.ts";

/** Metres a minute on open ground (level 1). */
export const OPEN_GROUND_SPEED = 80;

function metres(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function travelMinutes(team: Team, c: Case): number {
  return metres(team, c) / OPEN_GROUND_SPEED;
}

export function routeFor(team: Team, c: Case): Route {
  const distance = metres(team, c);
  return {
    case: c.id,
    team: team.id,
    stops: [team.place],
    entry: team.place,
    zone: c.place,
    metres_in: Math.round(distance),
    minutes: Math.round((distance / OPEN_GROUND_SPEED) * 10) / 10,
    points: [{ x: team.x, y: team.y }, { x: c.x, y: c.y }],
    changed_because: null,
  };
}
