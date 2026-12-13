// Small helpers shared by the addresses in app/api.

import { Refusal } from "./cases.ts";

export function fail(status: 400 | 403 | 404 | 409, words: string): Response {
  return Response.json({ error: words }, { status });
}

/** The request body as JSON, or null if it is not JSON. */
export async function readBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** Runs the work and answers with its result, or with the refusal it raised. */
export async function answer(work: () => unknown): Promise<Response> {
  try {
    return Response.json(await work());
  } catch (e) {
    if (e instanceof Refusal) return fail(e.status, e.message);
    throw e;
  }
}
