import { refreshSuggestions, visibleCases } from "@/lib/cases";
import { exampleDots, exampleLevels } from "@/lib/examples";
import type { Level, State } from "@/lib/shapes";
import { loadSite, usingPlaceholder } from "@/lib/site";
import { book, tools } from "@/lib/store";

// GET /api/state: cases, teams, the crowd and the level of each place.
// Cases and teams are real. The crowd comes in step 4: until then the
// placeholder site shows a fixed example crowd, and a real site shows none.
export async function GET() {
  const site = loadSite();
  const b = book();
  const t = tools();
  refreshSuggestions(b, t);

  const level: { [placeId: string]: Level } = {};
  for (const place of site.places) level[place.id] = 1;
  const example = usingPlaceholder();

  const state: State = {
    now: t.now().toISOString(),
    cases: visibleCases(b, t),
    teams: b.teams,
    dots: example ? exampleDots() : [],
    people_per_dot: 100,
    level: example ? { ...level, ...exampleLevels() } : level,
    warnings: [],
  };
  return Response.json(state);
}
