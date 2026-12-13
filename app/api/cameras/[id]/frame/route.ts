import { CAMERAS, CameraBusy, cameraViews, readFrame } from "@/lib/ai/cameras";
import { claudeGrader } from "@/lib/ai/vision";
import { fail } from "@/lib/http";
import { watch } from "@/lib/store";

/** A frame is a small JPEG; anything much larger is not one of ours. */
const MOST_BYTES = 1_500_000;

// POST /api/cameras/<id>/frame: one JPEG frame from a camera. The model reads
// it and the answer is the camera with its new reading. 409 while the last
// frame of that camera is still being read.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const camera = CAMERAS.find((c) => c.id === id);
  if (!camera) return fail(404, `There is no camera "${id}".`);

  // The reading runs on the presenter's own Claude account, so only this computer may ask for one.
  const host = (request.headers.get("host") ?? "").split(":")[0];
  if (!(host === "localhost" || host === "127.0.0.1") || request.headers.get("cf-connecting-ip")) {
    return fail(403, "The camera AI runs only on the presenter's computer.");
  }

  const jpeg = Buffer.from(await request.arrayBuffer());
  if (jpeg.length < 3 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[2] !== 0xff) return fail(400, "The body must be one JPEG picture.");
  if (jpeg.length > MOST_BYTES) return fail(400, "The picture is too large.");

  try {
    await readFrame(watch(), camera, jpeg, claudeGrader);
  } catch (e) {
    if (e instanceof CameraBusy) return fail(409, e.message);
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
  return Response.json(cameraViews(watch(), Date.now()).find((c) => c.id === id));
}
