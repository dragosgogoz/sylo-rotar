import { loadSite } from "@/lib/site";

// GET /api/site: the festival schematic.
export async function GET() {
  return Response.json(loadSite());
}
