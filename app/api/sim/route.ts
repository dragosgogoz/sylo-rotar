import { Refusal, setCallerZone } from "@/lib/cases";
import { setEnds, setStarts, surge } from "@/lib/crowd";
import { stopDemo } from "@/lib/demo-live";
import { answer, readBody } from "@/lib/http";
import { loadSite } from "@/lib/site";
import { book, crowd, reset, save, tools } from "@/lib/store";

const ACTIONS: { [action: string]: "stage" | "place" | null } = {
  set_starts: "stage",
  set_ends: "stage",
  surge: "place",
  caller_zone: "place",
  reset: null,
};

// POST /api/sim: the control page drives the simulated crowd.
export async function POST(request: Request) {
  const input = await readBody(request);
  return answer(() => {
    const body = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const action = body.action;
    if (typeof action !== "string" || !(action in ACTIONS)) {
      throw new Refusal(400, `"action" must be one of: ${Object.keys(ACTIONS).join(", ")}.`);
    }
    const needs = ACTIONS[action];
    const placeId = (needs ? body[needs] : "") as string;
    if (needs && (typeof placeId !== "string" || placeId === "")) {
      throw new Refusal(400, `"${action}" needs "${needs}", a place id.`);
    }

    if (action === "set_starts") setStarts(crowd(), placeId, Math.random);
    if (action === "set_ends") setEnds(crowd(), placeId, Math.random);
    if (action === "surge") surge(crowd(), placeId, Math.random);
    if (action === "reset") {
      stopDemo(); // a reset by hand ends the story too
      reset();
    }
    if (action === "caller_zone") {
      setCallerZone(book(), loadSite(), placeId, tools());
      save();
    }
    return { ok: true };
  });
}
