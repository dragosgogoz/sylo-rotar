// The fixed example crowd for the placeholder site. Cases, teams and routes
// are real now; the crowd stays an example until step 4 replaces it.

import type { Level, Point } from "./shapes.ts";

// The same dots on every call, so the map does not jump between polls.
function makeDots(): Point[] {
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

const DOTS = makeDots();

export function exampleDots(): Point[] {
  return DOTS;
}

export function exampleLevels(): { [placeId: string]: Level } {
  return {
    "main-arena-front-left": 4,
    "main-arena-front-right": 5,
    "main-arena-back": 3,
    "central-plaza": 2,
  };
}
