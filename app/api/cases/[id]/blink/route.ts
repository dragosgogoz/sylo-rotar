import { blinkCase } from "@/lib/cases";
import { answer, readBody } from "@/lib/http";
import { book, save, tools } from "@/lib/store";

// POST /api/cases/<id>/blink: the fan allows or stops the blinking.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await readBody(request);
  return answer(() => {
    const c = blinkCase(book(), id, body, tools());
    save();
    return c;
  });
}
