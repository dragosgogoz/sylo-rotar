import { Refusal } from "@/lib/cases";
import { answer } from "@/lib/http";
import { routeFor } from "@/lib/route";
import { book } from "@/lib/store";

// GET /api/cases/<id>/route: the way from the team to the person.
// Interim until step 5: a straight line. See lib/route.ts.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return answer(() => {
    const b = book();
    const c = b.cases.find((one) => one.id === id);
    if (!c) throw new Refusal(404, `There is no case "${id}".`);
    const team = b.teams.find((t) => t.id === c.team);
    if (!team) throw new Refusal(404, `Case ${c.id} has no team yet.`);
    return routeFor(team, c);
  });
}
