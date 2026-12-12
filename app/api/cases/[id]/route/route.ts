import { exampleRoute } from "@/lib/examples";

// GET /api/cases/<id>/route: the fastest way from the team to the person.
// Skeleton: a fixed example.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return Response.json(exampleRoute(id));
}
