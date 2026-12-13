import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { draftWithAI } from "@/lib/ai/draft";
import { type Draft, buildSite, templateDraft, tidy } from "@/lib/builder";
import { checkSite, customFiles, usingCustom } from "@/lib/site";
import { switchSite } from "@/lib/store";

// The event builder.
//   GET  /api/builder                      which site the app runs on, and the builder's last draft
//   POST /api/builder {action:"draft"}     a first layout: from the AI on this computer, or a template
//   POST /api/builder {action:"create"}    makes the whole site from the boxes and switches the app to it
//   POST /api/builder {action:"use"}       switches between the festival ("main") and the built event ("custom")

function lastDraft(): Draft | null {
  try {
    return JSON.parse(readFileSync(customFiles().meta, "utf8")).draft ?? null;
  } catch {
    return null;
  }
}

export async function GET() {
  return Response.json({ using: usingCustom() ? "custom" : "main", draft: lastDraft() });
}

/** The AI runs on the presenter's own Claude account, so only this computer may ask it. */
function onThisComputer(request: Request): boolean {
  const host = (request.headers.get("host") ?? "").split(":")[0];
  return (host === "localhost" || host === "127.0.0.1") && !request.headers.get("cf-connecting-ip");
}

export async function POST(request: Request) {
  let body: { action?: string; draft?: Draft; which?: string; name?: string; width?: number; height?: number; people?: number; notes?: string; image?: string; photos?: string[] };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "The request must be JSON." }, { status: 400 });
  }

  if (body.action === "draft") {
    const base = tidy({ name: body.name ?? "", width: body.width ?? 800, height: body.height ?? 600, people: body.people ?? 20_000, places: [] });
    const template = () => templateDraft(base.name, base.width, base.height, base.people);
    if (!onThisComputer(request)) {
      return Response.json({ draft: template(), from: "template", note: "The AI draft runs only on the presenter's computer. This is the standard layout to start from." });
    }
    let image: Buffer | null = null;
    let imageType = "image/jpeg";
    const match = typeof body.image === "string" ? /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(body.image) : null;
    if (match && match[2].length < 8_000_000) {
      imageType = match[1];
      image = Buffer.from(match[2], "base64");
    }
    if (!image) return Response.json({ error: "Add the site plan first. The AI drafts the map from it." }, { status: 400 });
    const photos = (Array.isArray(body.photos) ? body.photos : []).slice(0, 2).flatMap((one) => {
      const got = typeof one === "string" ? /^data:image\/jpeg;base64,(.+)$/.exec(one) : null;
      return got && got[1].length < 4_000_000 ? [Buffer.from(got[1], "base64")] : [];
    });
    try {
      const draft = await draftWithAI({ name: base.name, width: base.width, height: base.height, people: base.people, notes: String(body.notes ?? "").slice(0, 600), image, imageType, photos });
      return Response.json({ draft, from: "ai", note: `Drafted by the AI from your plan${photos.length > 0 ? " and photos" : ""}. Check it and move what is wrong.` });
    } catch (e) {
      return Response.json({ draft: template(), from: "template", note: `${(e as Error).message} This is the standard layout to start from.` });
    }
  }

  if (body.action === "create") {
    if (!body.draft) return Response.json({ error: "There is no draft to build from." }, { status: 400 });
    const built = buildSite(body.draft);
    const problems = [...built.problems, ...(built.problems.length === 0 ? checkSite(built.site) : [])];
    if (problems.length > 0) return Response.json({ error: "The plan is not ready.", problems }, { status: 400 });
    const files = customFiles();
    mkdirSync(files.folder, { recursive: true });
    writeFileSync(files.site, JSON.stringify(built.site));
    writeFileSync(files.teams, JSON.stringify(built.teams));
    writeFileSync(files.schedule, JSON.stringify(built.schedule));
    writeFileSync(files.meta, JSON.stringify({ people: built.people, draft: tidy(body.draft) }));
    try {
      switchSite("custom");
    } catch (e) {
      switchSite("main");
      return Response.json({ error: "The app could not start on this plan.", problems: [(e as Error).message.slice(0, 300)] }, { status: 400 });
    }
    return Response.json({ ok: true, places: built.site.places.length, paths: built.site.paths.length, poles: built.site.poles.length, teams: built.teams.length, people: built.people });
  }

  if (body.action === "use") {
    if (body.which !== "main" && body.which !== "custom") return Response.json({ error: 'Say which: "main" or "custom".' }, { status: 400 });
    if (body.which === "custom" && !lastDraft()) return Response.json({ error: "No event has been built yet." }, { status: 400 });
    switchSite(body.which);
    return Response.json({ ok: true, using: body.which });
  }

  return Response.json({ error: "Unknown action." }, { status: 400 });
}
