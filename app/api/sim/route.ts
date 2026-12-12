import { fail, readBody } from "@/lib/http";

const ACTIONS: { [action: string]: "stage" | "place" | null } = {
  set_starts: "stage",
  set_ends: "stage",
  surge: "place",
  caller_zone: "place",
  reset: null,
};

// POST /api/sim: the control page drives the simulated crowd.
// Skeleton: checks the body and does nothing.
export async function POST(request: Request) {
  const body = await readBody(request);
  const action = body?.action;
  if (!body || typeof action !== "string" || !(action in ACTIONS)) {
    return fail(400, `"action" must be one of: ${Object.keys(ACTIONS).join(", ")}.`);
  }
  const needs = ACTIONS[action];
  if (needs && (typeof body[needs] !== "string" || body[needs] === "")) {
    return fail(400, `"${action}" needs "${needs}", a place id.`);
  }
  return Response.json({ ok: true });
}
