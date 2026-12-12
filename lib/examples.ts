// Fixed example answers for the skeleton. Every address answers from here
// until the real backend replaces it, one address at a time. The place ids
// are those of data/site.placeholder.json.

import type { Case, CaseKind, FanView, Level, Point, Route, State, Team } from "./shapes.ts";
import { KIND_RULES } from "./shapes.ts";

function ago(seconds: number): string {
  return new Date(Date.now() - seconds * 1000).toISOString();
}

export function exampleCases(): Case[] {
  return [
    {
      id: "c-007", kind: "collapsed", team_kind: "medic", urgency: 1,
      x: 250, y: 55, place: "main-arena-front-right", note: "",
      colour: "green", blink: true, status: "assigned",
      suggested_team: "medic-3", team: "medic-3", minutes: 3.2,
      opened_at: ago(42), assigned_at: ago(31), with_person_at: null, closed_at: null,
    },
    {
      id: "c-008", kind: "unsafe", team_kind: "security", urgency: 2,
      x: 200, y: 110, place: "main-arena-back", note: "",
      colour: "blue", blink: false, status: "open",
      suggested_team: "security-1", team: null, minutes: null,
      opened_at: ago(15), assigned_at: null, with_person_at: null, closed_at: null,
    },
    {
      id: "c-009", kind: "tight", team_kind: null, urgency: 3,
      x: 150, y: 60, place: "main-arena-front-left", note: "",
      colour: "magenta", blink: false, status: "open",
      suggested_team: null, team: null, minutes: null,
      opened_at: ago(8), assigned_at: null, with_person_at: null, closed_at: null,
    },
  ];
}

/** Any case id gets an answer: a known one as it is, an unknown one as a copy of the first. */
export function exampleCase(id: string): Case {
  const cases = exampleCases();
  return cases.find((c) => c.id === id) ?? { ...cases[0], id };
}

/** The case a fan's tap would open. */
export function exampleNewCase(kind: CaseKind): Case {
  const rule = KIND_RULES[kind];
  return {
    id: "c-010", kind, team_kind: rule.team_kind, urgency: rule.urgency,
    x: 250, y: 55, place: "main-arena-front-right", note: "",
    colour: "orange", blink: rule.blink, status: "open",
    suggested_team: rule.team_kind === "medic" ? "medic-1" : rule.team_kind === "security" ? "security-1" : null,
    team: null, minutes: null,
    opened_at: ago(0), assigned_at: null, with_person_at: null, closed_at: null,
  };
}

export function exampleTeams(): Team[] {
  return [
    { id: "medic-1", name: "Medic 1", kind: "medic", x: 305, y: 55, place: "medical-post-arena-right", status: "free", case: null },
    { id: "medic-3", name: "Medic 3", kind: "medic", x: 345, y: 175, place: "medical-post-east", status: "busy", case: "c-007" },
    { id: "security-1", name: "Security 1", kind: "security", x: 55, y: 175, place: "security-post-west", status: "free", case: null },
  ];
}

// The same dots on every call, so the map does not jump between polls.
function exampleDots(): Point[] {
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const boxes: [number, number, number, number, number][] = [
    [200, 30, 80, 50, 200], // front right, packed
    [120, 30, 80, 50, 120], // front left
    [120, 80, 160, 60, 140], // back
    [170, 160, 60, 50, 20], // the plaza
  ];
  const dots: Point[] = [];
  for (const [x, y, w, h, count] of boxes) {
    for (let i = 0; i < count; i++) {
      dots.push({ x: Math.round((x + random() * w) * 10) / 10, y: Math.round((y + random() * h) * 10) / 10 });
    }
  }
  return dots;
}

const DOTS = exampleDots();

const LEVELS: { [placeId: string]: Level } = {
  "control-room": 1,
  "main-stage": 1,
  "backstage-main": 1,
  "gate-b": 1,
  "main-arena-front-left": 4,
  "main-arena-front-right": 5,
  "main-arena-back": 3,
  "medical-post-arena-right": 1,
  "central-plaza": 2,
  "medical-post-east": 1,
  "security-post-west": 1,
  "main-entrance": 1,
};

export function exampleState(): State {
  return {
    now: new Date().toISOString(),
    cases: exampleCases(),
    teams: exampleTeams(),
    dots: DOTS,
    people_per_dot: 100,
    level: LEVELS,
    warnings: [{ place: "main-arena-front-right", level: 5, reports: 3, since: ago(120) }],
  };
}

export function exampleFanView(id: string): FanView {
  return {
    case: exampleCase(id),
    team_name: "Medic 3",
    message: "A medic team is 3 minutes away. Stay where you are. Hold your phone up.",
  };
}

export function exampleRoute(id: string): Route {
  return {
    case: id,
    team: "medic-3",
    stops: ["medical-post-east", "gate-b", "backstage-main", "medical-post-arena-right"],
    entry: "medical-post-arena-right",
    zone: "main-arena-front-right",
    metres_in: 55,
    minutes: 3.2,
    points: [
      { x: 345, y: 175 },
      { x: 375, y: 10 },
      { x: 315, y: 15 },
      { x: 305, y: 55 },
      { x: 250, y: 55 },
    ],
    changed_because: "Central Plaza is now packed. New way by the service road.",
  };
}
