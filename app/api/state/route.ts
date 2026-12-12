import { refreshSuggestions, visibleCases } from "@/lib/cases";
import { crowdLevels, visibleDots } from "@/lib/crowd";
import type { State } from "@/lib/shapes";
import { book, crowd, moveTeams, tools, warned } from "@/lib/store";
import { warningsNow } from "@/lib/warnings";

// GET /api/state: cases, teams, the simulated crowd and the level of each place.
export async function GET() {
  const b = book();
  const c = crowd();
  const t = tools();
  moveTeams();
  refreshSuggestions(b, t);
  const level = crowdLevels(c);

  const state: State = {
    now: t.now().toISOString(),
    cases: visibleCases(b, t),
    teams: b.teams,
    dots: visibleDots(c),
    people_per_dot: c.people_per_dot,
    level,
    warnings: warningsNow(b, level, warned(), t.now()),
  };
  return Response.json(state);
}
