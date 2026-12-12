import { Refusal, setCallerZone } from "@/lib/cases";
import { answer, readBody } from "@/lib/http";
import { loadSite } from "@/lib/site";
import { book, reset, save, tools } from "@/lib/store";

const ACTIONS: { [action: string]: "stage" | "place" | null } = {
  set_starts: "stage",
  set_ends: "stage",
  surge: "place",
  caller_zone: "place",
  reset: null,
};

// POST /api/sim: the control page.
// "caller_zone" and "reset" work. The crowd actions are checked and do
// nothing until step 4.
export async function POST(request: Request) {
  const input = await readBody(request);
  return answer(() => {
    const body = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const action = body.action;
    if (typeof action !== "string" || !(action in ACTIONS)) {
      throw new Refusal(400, `"action" must be one of: ${Object.keys(ACTIONS).join(", ")}.`);
    }
    const needs = ACTIONS[action];
    const placeId = needs ? body[needs] : undefined;
    if (needs) {
      if (typeof placeId !== "string" || placeId === "") {
        throw new Refusal(400, `"${action}" needs "${needs}", a place id.`);
      }
      if (!loadSite().places.some((p) => p.id === placeId)) {
        throw new Refusal(400, `"${placeId}" is not a place on this site.`);
      }
    }
    if (action === "reset") reset();
    if (action === "caller_zone") {
      setCallerZone(book(), loadSite(), placeId as string, tools());
      save();
    }
    return { ok: true };
  });
}
