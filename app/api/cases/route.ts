import { openCase } from "@/lib/cases";
import { answer, readBody } from "@/lib/http";
import { loadSite } from "@/lib/site";
import { book, save, tools } from "@/lib/store";

// POST /api/cases: a fan's tap.
export async function POST(request: Request) {
  const body = await readBody(request);
  return answer(() => {
    const c = openCase(book(), loadSite(), body, tools());
    save();
    return c;
  });
}
