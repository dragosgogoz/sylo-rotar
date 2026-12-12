import { Refusal } from "@/lib/cases";
import { demoNow, runDemo, stopDemo } from "@/lib/demo-live";
import { answer, readBody } from "@/lib/http";

// POST /api/demo: { "action": "start" | "stop" }. Starts the control room's fixed story, or stops it.
export async function POST(request: Request) {
  const input = await readBody(request);
  return answer(() => {
    const action = (input && typeof input === "object" ? (input as Record<string, unknown>).action : undefined) as unknown;
    if (action !== "start" && action !== "stop") throw new Refusal(400, `"action" must be "start" or "stop".`);
    if (action === "start") runDemo();
    else stopDemo();
    return { ok: true, demo: demoNow() };
  });
}
