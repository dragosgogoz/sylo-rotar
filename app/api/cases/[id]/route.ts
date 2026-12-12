import { exampleFanView } from "@/lib/examples";

// GET /api/cases/<id>: what the fan's page shows.
// Skeleton: a fixed example.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return Response.json(exampleFanView(id));
}
