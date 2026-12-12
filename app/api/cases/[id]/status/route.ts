import { exampleCase } from "@/lib/examples";
import { fail, readBody } from "@/lib/http";

// POST /api/cases/<id>/status: the team's step, or the hub closing a report.
// Skeleton: checks the body and answers with the example case at that status.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await readBody(request);
  if (!body || (body.status !== "with_person" && body.status !== "closed")) {
    return fail(400, `"status" must be "with_person" or "closed".`);
  }
  if (body.note !== undefined && typeof body.note !== "string") {
    return fail(400, `"note" must be text.`);
  }
  const now = new Date().toISOString();
  const example = exampleCase(id);
  return Response.json({
    ...example,
    status: body.status,
    note: body.note ?? example.note,
    with_person_at: now,
    closed_at: body.status === "closed" ? now : null,
  });
}
