import { refreshSuggestions, visibleCases } from "@/lib/cases";
import { cameraViews } from "@/lib/ai/cameras";
import { crowdState } from "@/lib/crowd";
import { demoNow } from "@/lib/demo-live";
import { screenMessages } from "@/lib/screens";
import type { Point, State } from "@/lib/shapes";
import { loadSite } from "@/lib/site";
import { book, crowd, levelsNow, moveTeams, routeOf, tools, warned, watch } from "@/lib/store";
import { warningsNow } from "@/lib/warnings";

// GET /api/state: cases, teams, the simulated crowd, the level of each place and the cameras.
export async function GET() {
  // The demo's story moves first, so this answer already shows its step.
  const demo = demoNow();
  const b = book();
  const c = crowd();
  const t = tools();
  moveTeams();
  refreshSuggestions(b, t);
  const level = levelsNow();
  const warnings = warningsNow(b, level, warned(), t.now());
  const site = loadSite();
  // The ways of the teams going to critical calls: the screens they pass ask people to make space.
  const ways: Point[][] = [];
  if (site.screens?.length) {
    for (const one of b.cases) {
      const team = one.status === "assigned" && one.urgency === 1 ? b.teams.find((x) => x.id === one.team) : undefined;
      if (team) ways.push(routeOf(team, one).points);
    }
  }

  const state: State = {
    now: t.now().toISOString(),
    cases: visibleCases(b, t),
    teams: b.teams,
    crowd: crowdState(c),
    level,
    warnings,
    cameras: cameraViews(watch(), Date.now()),
    demo,
    screens: screenMessages(site, level, warnings, ways),
  };
  return Response.json(state);
}
