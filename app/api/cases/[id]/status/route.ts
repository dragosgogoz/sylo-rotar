import { stepCase } from "@/lib/cases";
import { answer, readBody } from "@/lib/http";
import { book, save, tools } from "@/lib/store";

// POST /api/cases/<id>/status: the team's step, or the hub closing a case.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await readBody(request);
  return answer(() => {
    const c = stepCase(book(), id, body, tools());
    save();
    return c;
  });
}
