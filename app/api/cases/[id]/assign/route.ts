import { exampleCase } from "@/lib/examples";
import { fail, readBody } from "@/lib/http";

// POST /api/cases/<id>/assign: the hub's choice of team.
// Skeleton: checks the body and answers with the example case, assigned.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await readBody(request);
  if (!body || typeof body.team !== "string" || body.team === "") {
    return fail(400, `"team" must be a team id.`);
  }
  return Response.json({
    ...exampleCase(id),
    status: "assigned",
    team: body.team,
    minutes: 3.2,
    assigned_at: new Date().toISOString(),
  });
}
