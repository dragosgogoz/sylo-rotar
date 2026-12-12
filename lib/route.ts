// The way from a team to a person.
//
// On a site with walkable ground, the way is searched square by square for the
// lowest time, and the crowd slows each square: by the people standing on that
// square where the crowd is known square by square, and by the level of the
// place that holds it otherwise. On a site without walkable ground
// (the placeholder, the tests' small sites) the way is a straight line at
// open-ground speed.
//
// Nothing here reads the clock, the crowd or a file: the store hands in the
// levels and the time.

import { levelOf } from "./density.ts";
import type { Case, Level, Place, Point, Route, Site, Team, Walkable } from "./shapes.ts";
import { area, contains } from "./site.ts";

/** Metres a minute on open ground (level 1). */
export const OPEN_GROUND_SPEED = 80;
/** Metres a minute on public ground at each level. Starting values, ours and not measured. */
export const SPEED: { [level: number]: number } = { 1: 80, 2: 60, 3: 35, 4: 15, 5: 6 };
/** Staff-only ground (service roads, the pit, backstage) is never crowded. */
export const STAFF_SPEED = 80;
/** A new way replaces the old one only when it takes under this share of the old way's time. */
export const CLEARLY_FASTER = 0.8;
/** How long `changed_because` stays set after a change. */
export const SAY_WHY_MS = 10_000;

export type Levels = { [placeId: string]: Level };
/** People per square metre on each square of the ground, when the crowd is known that finely. */
export type Density = ArrayLike<number>;

/** The walkable ground, made ready for searching. A square is numbered row * cols + col. */
export type Ground = {
  cell: number;
  cols: number;
  rows: number;
  /** One character per square, row after row: "#" blocked, "." public, "e" emergency lane, "s" staff only. */
  kind: string;
  /** For each square, the index in `places` of the place that holds its centre, or -1. */
  holder: Int16Array;
  places: Place[];
  /** For a blocked square, the nearest open one. Filled as it is asked for. */
  nearest: Map<number, number>;
};

/** The times from every square to one goal square. */
export type Field = {
  goal: number;
  /** Minutes from each square to the goal. Infinity where there is no way. */
  minutes: Float64Array;
  /** The next square on the way to the goal, or -1. */
  next: Int32Array;
};

/** A way that is in use for a case, with what was true when it was chosen. */
export type Kept = {
  squares: number[];
  /** The levels when this way was chosen. */
  levels: Levels;
  route: Route;
  /** `changed_because` is shown until this time, in milliseconds. */
  why_until: number;
};

const grounds = new WeakMap<Site, Ground | null>();

/** The site's walkable ground, or null if it has none or it cannot be read. */
export function groundOf(site: Site): Ground | null {
  const known = grounds.get(site);
  if (known !== undefined) return known;
  const made = makeGround(site);
  grounds.set(site, made);
  return made;
}

function makeGround(site: Site): Ground | null {
  const w = site.walkable;
  return w ? groundFrom(site, w) : null;
}

/** A walkable layer made ready for searching, or null if it cannot be read. */
export function groundFrom(site: Site, w: Walkable): Ground | null {
  if (!(w.cell > 0) || !Number.isInteger(w.cols) || !Number.isInteger(w.rows)) return null;
  if (w.cols < 1 || w.rows < 1 || !Array.isArray(w.grid) || w.grid.length !== w.rows) return null;
  if (w.grid.some((row) => typeof row !== "string" || row.length !== w.cols)) return null;

  // Smallest first, so the first place that holds a square's centre is the right one.
  const bySize = [...site.places].sort((a, b) => area(a) - area(b));
  const holder = new Int16Array(w.cols * w.rows).fill(-1);
  for (let row = 0; row < w.rows; row++) {
    for (let col = 0; col < w.cols; col++) {
      const centre = { x: (col + 0.5) * w.cell, y: (row + 0.5) * w.cell };
      const found = bySize.find((place) => contains(place, centre));
      if (found) holder[row * w.cols + col] = site.places.indexOf(found);
    }
  }
  return { cell: w.cell, cols: w.cols, rows: w.rows, kind: w.grid.join(""), holder, places: site.places, nearest: new Map() };
}

function open(ground: Ground, square: number): boolean {
  return ground.kind[square] !== "#";
}

function centreOf(ground: Ground, square: number): Point {
  const col = square % ground.cols;
  const row = (square - col) / ground.cols;
  return { x: (col + 0.5) * ground.cell, y: (row + 0.5) * ground.cell };
}

/** The square a point stands on. A point on blocked ground is moved to the nearest open square. */
export function squareOf(ground: Ground, p: Point): number {
  const col = Math.min(ground.cols - 1, Math.max(0, Math.floor(p.x / ground.cell)));
  const row = Math.min(ground.rows - 1, Math.max(0, Math.floor(p.y / ground.cell)));
  const square = row * ground.cols + col;
  if (open(ground, square)) return square;
  const known = ground.nearest.get(square);
  if (known !== undefined) return known;
  let best = square;
  let bestGap = Infinity;
  for (let other = 0; other < ground.kind.length; other++) {
    if (!open(ground, other)) continue;
    const c = other % ground.cols;
    const gap = Math.hypot(c - col, (other - c) / ground.cols - row);
    if (gap < bestGap) {
      best = other;
      bestGap = gap;
    }
  }
  ground.nearest.set(square, best);
  return best;
}

/** Metres a minute on every square. 0 on blocked ground. */
export function speeds(ground: Ground, levels: Levels, density?: Density | null): Float64Array {
  const out = new Float64Array(ground.kind.length);
  for (let square = 0; square < out.length; square++) {
    const kind = ground.kind[square];
    if (kind === "#") continue;
    if (kind === "s") {
      out[square] = STAFF_SPEED;
      continue;
    }
    const held = ground.holder[square];
    // The people on the square itself, if they are known; the level of its place if not.
    const level = density ? levelOf(density[square] ?? 0) : held >= 0 ? (levels[ground.places[held].id] ?? 1) : 1;
    // An emergency lane is one level better than its surroundings.
    out[square] = SPEED[kind === "e" ? Math.max(1, level - 1) : level] ?? OPEN_GROUND_SPEED;
  }
  return out;
}

// The eight neighbours: column step, row step.
const STEPS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Half the step at the speed of each of its two squares. */
function stepMinutes(metres: number, speedA: number, speedB: number): number {
  return metres / 2 / speedA + metres / 2 / speedB;
}

/**
 * The lowest time from every square to the goal (Dijkstra). A step costs the
 * same in both directions, so one search from the person serves every team.
 * A diagonal step is not allowed past the corner of blocked ground.
 */
export function fieldTo(ground: Ground, levels: Levels, goal: Point, density?: Density | null): Field {
  const { cols, rows, cell } = ground;
  const size = cols * rows;
  const speed = speeds(ground, levels, density);
  const minutes = new Float64Array(size).fill(Infinity);
  const next = new Int32Array(size).fill(-1);
  const done = new Uint8Array(size);
  const goalSquare = squareOf(ground, goal);

  // A heap of [minutes, square] pairs, lowest first.
  const heapTime: number[] = [];
  const heapSquare: number[] = [];
  const push = (time: number, square: number) => {
    let i = heapTime.length;
    heapTime.push(time);
    heapSquare.push(square);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heapTime[up] <= time) break;
      heapTime[i] = heapTime[up];
      heapSquare[i] = heapSquare[up];
      i = up;
    }
    heapTime[i] = time;
    heapSquare[i] = square;
  };
  const pop = (): number => {
    const top = heapSquare[0];
    const time = heapTime.pop()!;
    const square = heapSquare.pop()!;
    const length = heapTime.length;
    if (length > 0) {
      let i = 0;
      for (;;) {
        let down = 2 * i + 1;
        if (down >= length) break;
        if (down + 1 < length && heapTime[down + 1] < heapTime[down]) down += 1;
        if (heapTime[down] >= time) break;
        heapTime[i] = heapTime[down];
        heapSquare[i] = heapSquare[down];
        i = down;
      }
      heapTime[i] = time;
      heapSquare[i] = square;
    }
    return top;
  };

  if (speed[goalSquare] > 0) {
    minutes[goalSquare] = 0;
    push(0, goalSquare);
  }
  while (heapTime.length > 0) {
    const at = pop();
    if (done[at]) continue;
    done[at] = 1;
    const col = at % cols;
    const row = (at - col) / cols;
    for (const [dc, dr] of STEPS) {
      const c = col + dc;
      const r = row + dr;
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
      const to = r * cols + c;
      if (done[to] || speed[to] === 0) continue;
      const diagonal = dc !== 0 && dr !== 0;
      if (diagonal && (speed[row * cols + c] === 0 || speed[r * cols + col] === 0)) continue;
      const time = minutes[at] + stepMinutes(diagonal ? cell * Math.SQRT2 : cell, speed[at], speed[to]);
      if (time < minutes[to]) {
        minutes[to] = time;
        next[to] = at;
        push(time, to);
      }
    }
  }
  return { goal: goalSquare, minutes, next };
}

/** The squares from a point to the field's goal, or null if there is no way. */
export function wayFrom(ground: Ground, field: Field, from: Point): number[] | null {
  let at = squareOf(ground, from);
  if (!Number.isFinite(field.minutes[at])) return null;
  const squares = [at];
  while (at !== field.goal) {
    at = field.next[at];
    if (at < 0) return null;
    squares.push(at);
  }
  return squares;
}

/** Minutes from a point to the field's goal. Infinity if there is no way. */
export function minutesFrom(ground: Ground, field: Field, from: Point): number {
  return field.minutes[squareOf(ground, from)];
}

function stepMetres(ground: Ground, a: number, b: number): number {
  return a % ground.cols !== b % ground.cols && Math.abs(a - b) !== 1 ? ground.cell * Math.SQRT2 : ground.cell;
}

/** What a known way costs at the levels given. */
export function minutesAlong(ground: Ground, levels: Levels, squares: number[], density?: Density | null): number {
  const speed = speeds(ground, levels, density);
  let total = 0;
  for (let i = 1; i < squares.length; i++) {
    total += stepMinutes(stepMetres(ground, squares[i - 1], squares[i]), speed[squares[i - 1]], speed[squares[i]]);
  }
  return total;
}

/**
 * A team walks along its way for some minutes. It walks from the middle of one
 * square to the middle of the next, the first half of the step at the first
 * square's speed and the second half at the second's, as the search counts it.
 * The answer is where it stands then and the squares still ahead, starting
 * with the one whose middle it last passed. From the last square it walks to
 * the person.
 */
export function walkAlong(
  ground: Ground,
  levels: Levels,
  squares: number[],
  from: Point,
  minutes: number,
  person: Point,
  density?: Density | null,
): { at: Point; squares: number[]; arrived: boolean } {
  const speed = speeds(ground, levels, density);
  const ahead = [...squares];
  let at = { x: from.x, y: from.y };
  let left = minutes;
  while (left > 1e-12 && ahead.length > 0) {
    const last = ahead.length === 1;
    const target = last ? person : centreOf(ground, ahead[1]);
    const gap = Math.hypot(target.x - at.x, target.y - at.y);
    const half = last ? 0 : stepMetres(ground, ahead[0], ahead[1]) / 2;
    // Still on the first square's half of the step, or already on the second's.
    const firstHalf = last || gap > half + 1e-9;
    const pace = speed[firstHalf ? ahead[0] : ahead[1]];
    const stretch = firstHalf ? gap - half : gap;
    const reach = pace * left;
    if (reach < stretch) {
      at = { x: at.x + ((target.x - at.x) * reach) / gap, y: at.y + ((target.y - at.y) * reach) / gap };
      break;
    }
    left -= stretch / pace;
    if (firstHalf && !last) {
      const share = gap > 0 ? stretch / gap : 0;
      at = { x: at.x + (target.x - at.x) * share, y: at.y + (target.y - at.y) * share };
      continue;
    }
    at = { x: target.x, y: target.y };
    if (last) return { at, squares: ahead, arrived: true };
    ahead.shift();
  }
  return { at, squares: ahead, arrived: false };
}

/** True when the straight line from a to b stays on ground at least as fast as `floor`, and never clips blocked ground. */
function clearLine(ground: Ground, speed: Float64Array, a: Point, b: Point, floor: number): boolean {
  const gap = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(gap / (ground.cell / 4)));
  // Three lines side by side, so the way keeps a little room from a wall's corner.
  const side = ground.cell * 0.2;
  const nx = gap > 0 ? (-(b.y - a.y) / gap) * side : 0;
  const ny = gap > 0 ? ((b.x - a.x) / gap) * side : 0;
  for (let k = 0; k <= n; k++) {
    const x = a.x + ((b.x - a.x) * k) / n;
    const y = a.y + ((b.y - a.y) * k) / n;
    for (const shift of [0, 1, -1]) {
      const col = Math.floor((x + nx * shift) / ground.cell);
      const row = Math.floor((y + ny * shift) / ground.cell);
      if (col < 0 || row < 0 || col >= ground.cols || row >= ground.rows) return false;
      const here = speed[row * ground.cols + col];
      if (here === 0 || here < floor - 1e-9) return false;
    }
  }
  return true;
}

/**
 * The line a person would walk for a way found square by square: from where
 * the team stands, straight to the farthest square of the way it can reach
 * without leaving ground as fast as the way's own, and so on to the person.
 * The search only knows eight directions; this takes its zigzags out. A
 * straight piece never crosses blocked ground, and never leaves a quiet lane
 * for a denser crowd than the squares it replaces.
 */
export function pullLine(ground: Ground, speed: Float64Array, squares: number[], from: Point, person: Point): Point[] {
  if (squares.length === 0) return [from, person];
  const stops: Point[] = [{ x: from.x, y: from.y }];
  for (let i = 1; i < squares.length; i++) stops.push(centreOf(ground, squares[i]));
  // The slowest square met up to each stop, so a stretch's floor is quick to find.
  const line: Point[] = [stops[0]];
  let at = 0;
  while (at < stops.length - 1) {
    let reach = at + 1;
    let floor = Math.min(speed[squares[at]] || Infinity, speed[squares[at + 1]] || Infinity);
    let slowest = floor;
    // Look no further than 40 squares ahead: enough for any straight run, and cheap.
    for (let to = at + 2; to < Math.min(stops.length, at + 40); to++) {
      slowest = Math.min(slowest, speed[squares[to]] || Infinity);
      if (clearLine(ground, speed, stops[at], stops[to], slowest)) {
        reach = to;
        floor = slowest;
      }
    }
    line.push(stops[reach]);
    at = reach;
  }
  const last = line[line.length - 1];
  if (Math.hypot(last.x - person.x, last.y - person.y) > 0.5) line.push({ x: person.x, y: person.y });
  else line[line.length - 1] = { x: person.x, y: person.y };
  return line;
}

/**
 * A team walks along its line for some minutes, at the speed of the square
 * under its feet. `line[0]` is where it stands. The answer is where it stands
 * then and the line still ahead, starting with that spot.
 */
export function walkLine(ground: Ground, speed: Float64Array, line: Point[], minutes: number): { at: Point; line: Point[]; arrived: boolean } {
  const ahead = line.map((p) => ({ x: p.x, y: p.y }));
  let left = minutes;
  while (ahead.length > 1) {
    const at = ahead[0];
    const target = ahead[1];
    const gap = Math.hypot(target.x - at.x, target.y - at.y);
    if (gap < 1e-6) {
      ahead.shift();
      continue;
    }
    if (left <= 1e-12) break;
    const pace = speed[squareOf(ground, at)] || OPEN_GROUND_SPEED;
    // A few metres at a time, so the pace follows the ground under the team.
    const stretch = Math.min(gap, ground.cell / 2);
    const reach = pace * left;
    const go = Math.min(stretch, reach);
    ahead[0] = { x: at.x + ((target.x - at.x) * go) / gap, y: at.y + ((target.y - at.y) * go) / gap };
    left -= go / pace;
    if (go >= gap - 1e-9) ahead.shift();
    if (reach < stretch) break;
  }
  return { at: ahead[0], line: ahead, arrived: ahead.length <= 1 };
}

/** The squares of a way still ahead of a team that stands at `at`: from the square of the way nearest to it. */
export function squaresAhead(ground: Ground, squares: number[], at: Point): number[] {
  let best = 0;
  let bestGap = Infinity;
  // The team only ever moves forward, so the nearest square is among the first ones.
  for (let i = 0; i < Math.min(squares.length, 60); i++) {
    const c = centreOf(ground, squares[i]);
    const gap = Math.hypot(c.x - at.x, c.y - at.y);
    if (gap < bestGap) {
      best = i;
      bestGap = gap;
    }
  }
  return best === 0 ? squares : squares.slice(best);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** The answer for the screens, from the squares of a way. */
export function describeWay(ground: Ground, squares: number[], minutes: number, team: Team, c: Case): Route {
  // The places the way passes through, in order, each one once.
  const stops: string[] = [];
  let metresIn = 0;
  for (let i = 0; i < squares.length; i++) {
    const held = ground.holder[squares[i]];
    const id = held >= 0 ? ground.places[held].id : null;
    if (id !== null && !stops.includes(id)) stops.push(id);
    if (i > 0 && id === c.place) metresIn += stepMetres(ground, squares[i - 1], squares[i]);
  }
  if (!stops.includes(c.place)) stops.push(c.place);
  const before = stops.filter((id) => id !== c.place);

  // The line to draw: the team, each corner of the way, the person.
  const points: Point[] = [{ x: team.x, y: team.y }];
  for (let i = 1; i < squares.length - 1; i++) {
    const turnBefore = squares[i] - squares[i - 1];
    const turnAfter = squares[i + 1] - squares[i];
    if (turnBefore !== turnAfter) points.push(centreOf(ground, squares[i]));
  }
  points.push({ x: c.x, y: c.y });

  return {
    case: c.id,
    team: team.id,
    stops,
    entry: before.length > 0 ? before[before.length - 1] : c.place,
    zone: c.place,
    metres_in: Math.round(metresIn),
    minutes: round1(minutes),
    points,
    changed_because: null,
  };
}

function nameOf(ground: Ground, id: string): string {
  return ground.places.find((p) => p.id === id)?.name ?? id;
}

/** One sentence for the team: what got worse on the old way, and what the new way uses. */
function reason(ground: Ground, kept: Kept, levels: Levels, fresh: Route, density?: Density | null): string {
  const via = fresh.stops.find((id) => !kept.route.stops.includes(id) && id !== fresh.zone);
  const uses = via ? `The new way goes through ${nameOf(ground, via)}.` : "The new way goes round it.";
  if (density) {
    // The densest square of the old way, and the place that holds it.
    let most = 0;
    let where = -1;
    for (const square of kept.squares) {
      if (ground.kind[square] === "s" || ground.holder[square] < 0) continue;
      const here = density[square] ?? 0;
      if (here > most) {
        most = here;
        where = ground.holder[square];
      }
    }
    if (where >= 0 && levelOf(most) >= 3) return `${ground.places[where].name} is now at level ${levelOf(most)}. ${uses}`;
    return via ? `A faster way opened through ${nameOf(ground, via)}.` : "A faster way opened.";
  }
  let worse: string | null = null;
  let rise = 0;
  for (const id of kept.route.stops) {
    const up = (levels[id] ?? 1) - (kept.levels[id] ?? 1);
    if (up > rise) {
      worse = id;
      rise = up;
    }
  }
  if (worse) return `${nameOf(ground, worse)} is now at level ${levels[worse]}. ${uses}`;
  return via ? `A faster way opened through ${nameOf(ground, via)}.` : "A faster way opened.";
}

/**
 * The way to use now. The way in use is kept, with its minutes brought up to
 * date, unless the best way now is clearly faster; two ways of almost equal
 * time would otherwise swap again and again.
 */
export function keepOrChange(
  ground: Ground,
  levels: Levels,
  kept: Kept | null,
  best: number[],
  team: Team,
  c: Case,
  nowMs: number,
  density?: Density | null,
): Kept {
  const bestMinutes = minutesAlong(ground, levels, best, density);
  const sameEnds =
    kept !== null &&
    kept.route.team === team.id &&
    kept.squares[kept.squares.length - 1] === best[best.length - 1];
  if (!kept || !sameEnds) {
    return { squares: best, levels: { ...levels }, route: describeWay(ground, best, bestMinutes, team, c), why_until: 0 };
  }

  const keptMinutes = minutesAlong(ground, levels, kept.squares, density);
  if (bestMinutes < keptMinutes * CLEARLY_FASTER) {
    const route = describeWay(ground, best, bestMinutes, team, c);
    route.changed_because = reason(ground, kept, levels, route, density);
    return { squares: best, levels: { ...levels }, route, why_until: nowMs + SAY_WHY_MS };
  }

  const route = describeWay(ground, kept.squares, keptMinutes, team, c);
  route.changed_because = nowMs < kept.why_until ? kept.route.changed_because : null;
  return { squares: kept.squares, levels: kept.levels, route, why_until: kept.why_until };
}

function metres(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Without walkable ground, or with no way over it: straight there at open-ground speed. */
export function straightMinutes(team: Team, c: Case): number {
  return metres(team, c) / OPEN_GROUND_SPEED;
}

export function straightRoute(team: Team, c: Case): Route {
  const distance = metres(team, c);
  return {
    case: c.id,
    team: team.id,
    stops: [team.place],
    entry: team.place,
    zone: c.place,
    metres_in: Math.round(distance),
    minutes: round1(distance / OPEN_GROUND_SPEED),
    points: [{ x: team.x, y: team.y }, { x: c.x, y: c.y }],
    changed_because: null,
  };
}

/** Minutes for a team to reach a case at the levels given. */
export function travelMinutes(site: Site, levels: Levels, team: Team, c: Case, density?: Density | null): number {
  const ground = groundOf(site);
  if (!ground) return straightMinutes(team, c);
  const minutes = minutesFrom(ground, fieldTo(ground, levels, c, density), team);
  return Number.isFinite(minutes) ? minutes : straightMinutes(team, c);
}

/** The way for a team to a case at the levels given, with no memory of an earlier way. */
export function routeFor(site: Site, levels: Levels, team: Team, c: Case, density?: Density | null): Route {
  const ground = groundOf(site);
  if (!ground) return straightRoute(team, c);
  const way = wayFrom(ground, fieldTo(ground, levels, c, density), team);
  return way ? describeWay(ground, way, minutesAlong(ground, levels, way, density), team, c) : straightRoute(team, c);
}
