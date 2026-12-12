// Small helpers shared by the addresses in app/api.

export function fail(status: 400 | 404 | 409, words: string): Response {
  return Response.json({ error: words }, { status });
}

/** The request body as an object, or null if it is not JSON or not an object. */
export async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}
