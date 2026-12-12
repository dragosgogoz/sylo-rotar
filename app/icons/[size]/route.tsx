import { markImage } from "@/components/brand/mark";

// GET /icons/192, /icons/512, /icons/512-maskable: the Home Screen icons named in the manifest.
const SIZES: { [name: string]: [number, boolean] } = { "192": [192, false], "512": [512, false], "512-maskable": [512, true] };

export async function GET(_request: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params;
  const known = SIZES[size];
  if (!known) return new Response("Not found", { status: 404 });
  return markImage(known[0], known[1]);
}
