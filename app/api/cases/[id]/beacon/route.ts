import { beaconView } from "@/lib/cases";
import { answer } from "@/lib/http";
import { book, tools } from "@/lib/store";

// GET /api/cases/<id>/beacon?k=<key>&v=<phone>: what a friend's phone needs to blink for a case.
// It tells the colour, the match code, the status and the kind of team. Nothing about the person.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  return answer(() => beaconView(book(), id, query.get("k"), query.get("v"), tools()));
}
