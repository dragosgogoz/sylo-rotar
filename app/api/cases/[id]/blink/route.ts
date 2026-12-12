import { exampleCase } from "@/lib/examples";
import { fail, readBody } from "@/lib/http";

// POST /api/cases/<id>/blink: the fan allows or stops the blinking.
// Skeleton: checks the body and answers with the example case.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await readBody(request);
  if (!body || typeof body.on !== "boolean") return fail(400, `"on" must be true or false.`);
  return Response.json({ ...exampleCase(id), blink: body.on });
}
