import { fanView } from "@/lib/cases";
import { answer } from "@/lib/http";
import { book, tools } from "@/lib/store";

// GET /api/cases/<id>: what the fan's page shows.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return answer(() => fanView(book(), id, tools()));
}
