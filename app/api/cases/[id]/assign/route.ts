import { assignCase } from "@/lib/cases";
import { answer, readBody } from "@/lib/http";
import { book, save, tools } from "@/lib/store";

// POST /api/cases/<id>/assign: the hub's choice of team.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await readBody(request);
  return answer(() => {
    const c = assignCase(book(), id, body, tools());
    save();
    return c;
  });
}
