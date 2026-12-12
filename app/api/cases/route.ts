import { exampleNewCase } from "@/lib/examples";
import { fail, readBody } from "@/lib/http";
import { CASE_KINDS, type CaseKind } from "@/lib/shapes";

// POST /api/cases: a fan's tap.
// Skeleton: checks the body and answers with a fixed example of that kind.
export async function POST(request: Request) {
  const body = await readBody(request);
  if (!body) return fail(400, "The body must be JSON.");
  if (!CASE_KINDS.includes(body.kind as CaseKind)) {
    return fail(400, `"kind" must be one of: ${CASE_KINDS.join(", ")}.`);
  }
  if (typeof body.device !== "string" || body.device === "") {
    return fail(400, `"device" must be the random id the page keeps.`);
  }
  return Response.json(exampleNewCase(body.kind as CaseKind));
}
