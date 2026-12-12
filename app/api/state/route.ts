import { refreshSuggestions, visibleCases } from "@/lib/cases";
import { cameraViews } from "@/lib/ai/cameras";
import { visibleDots } from "@/lib/crowd";
import type { State } from "@/lib/shapes";
import { book, crowd, levelsNow, moveTeams, tools, warned, watch } from "@/lib/store";
import { warningsNow } from "@/lib/warnings";

// GET /api/state: cases, teams, the simulated crowd, the level of each place and the cameras.
export async function GET() {
  const b = book();
  const c = crowd();
  const t = tools();
  moveTeams();
  refreshSuggestions(b, t);
  const level = levelsNow();

  const state: State = {
    now: t.now().toISOString(),
    cases: visibleCases(b, t),
    teams: b.teams,
    dots: visibleDots(c),
    people_per_dot: c.people_per_dot,
    level,
    warnings: warningsNow(b, level, warned(), t.now()),
    cameras: cameraViews(watch(), Date.now()),
  };
  return Response.json(state);
}
