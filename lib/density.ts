// How full a place is: a level from 1 to 5, from people per square metre.

import type { Level, Place, Point, Site } from "./shapes.ts";
import { area, contains } from "./site.ts";

/** Under 0.5 is 1; 0.5 to 1 is 2; 1 to 2 is 3; 2 to 4 is 4; over 4 is 5. */
export function levelOf(peoplePerM2: number): Level {
  if (peoplePerM2 < 0.5) return 1;
  if (peoplePerM2 < 1) return 2;
  if (peoplePerM2 < 2) return 3;
  if (peoplePerM2 <= 4) return 4;
  return 5;
}

/** How many points stand in each place. A point in two overlapping places counts for the smaller one. */
export function countByPlace(site: Site, points: Point[]): { [placeId: string]: number } {
  const counts: { [placeId: string]: number } = {};
  for (const place of site.places) counts[place.id] = 0;
  // Smallest first, so the first place that holds a point is the right one.
  const bySize: Place[] = [...site.places].sort((a, b) => area(a) - area(b));
  for (const p of points) {
    for (const place of bySize) {
      if (contains(place, p)) {
        counts[place.id] += 1;
        break;
      }
    }
  }
  return counts;
}

export function levelsFrom(
  site: Site,
  counts: { [placeId: string]: number },
  peoplePerDot: number,
): { [placeId: string]: Level } {
  const levels: { [placeId: string]: Level } = {};
  for (const place of site.places) {
    levels[place.id] = levelOf(((counts[place.id] ?? 0) * peoplePerDot) / area(place));
  }
  return levels;
}
