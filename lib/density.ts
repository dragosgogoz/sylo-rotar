// How full a place is: a level from 1 to 5, from people per square metre.

import type { Level } from "./shapes.ts";

/** Under 0.5 is 1; 0.5 to 1 is 2; 1 to 2 is 3; 2 to 4 is 4; over 4 is 5. */
export function levelOf(peoplePerM2: number): Level {
  if (peoplePerM2 < 0.5) return 1;
  if (peoplePerM2 < 1) return 2;
  if (peoplePerM2 < 2) return 3;
  if (peoplePerM2 <= 4) return 4;
  return 5;
}
