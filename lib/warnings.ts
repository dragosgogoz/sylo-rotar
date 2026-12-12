// Crowd warnings for the hub: a place at level 5, or three "it's too tight
// here" reports from one place within five minutes.

import type { Book } from "./cases.ts";
import type { Level, Warning } from "./shapes.ts";

const REPORT_WINDOW_MINUTES = 5;
const REPORTS_FOR_A_WARNING = 3;

/**
 * The warnings now. `since` remembers when each warned place was first
 * warned about, and forgets a place once its warning is over.
 */
export function warningsNow(
  book: Book,
  levels: { [placeId: string]: Level },
  since: { [placeId: string]: string },
  now: Date,
): Warning[] {
  const cutoff = now.getTime() - REPORT_WINDOW_MINUTES * 60 * 1000;
  const reports: { [placeId: string]: number } = {};
  for (const c of book.cases) {
    if (c.kind === "tight" && new Date(c.opened_at).getTime() >= cutoff) {
      reports[c.place] = (reports[c.place] ?? 0) + 1;
    }
  }

  const warnings: Warning[] = [];
  for (const place of Object.keys(levels)) {
    const count = reports[place] ?? 0;
    if (levels[place] === 5 || count >= REPORTS_FOR_A_WARNING) {
      since[place] ??= now.toISOString();
      warnings.push({ place, level: levels[place], reports: count, since: since[place] });
    } else {
      delete since[place];
    }
  }
  return warnings;
}
