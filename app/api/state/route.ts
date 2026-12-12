import { exampleState } from "@/lib/examples";

// GET /api/state: cases, teams, the crowd and the level of each place.
// Skeleton: a fixed example.
export async function GET() {
  return Response.json(exampleState());
}
