// The AI draft of an event map: the organiser says what the event is (and may
// give a picture of the plan), and the model answers with a first set of
// boxes. Asked through the Claude Code tool on this computer, like the
// cameras. The answer is only a draft: the organiser moves the boxes after.

import { execFile } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { BUILDER_TYPES, type Draft, type DraftPlace, tidy } from "../builder.ts";

const CLI = process.env.SYLO_CLAUDE_CLI ?? path.join(os.homedir(), ".local", "bin", "claude");
const MODEL = process.env.SYLO_DRAFT_MODEL ?? "sonnet";
const TIMEOUT_MS = 120_000;

export type Ask = { name: string; width: number; height: number; people: number; notes: string; image?: Buffer | null; imageType?: string; photos?: Buffer[] };

function question(ask: Ask, file: string | null, photos: string[] = []): string {
  return [
    file ? `Read the image file ${file}. It is the plan or an aerial picture of an event site.` : "",
    `Draft the site plan of an event called "${ask.name}", for about ${ask.people} people, on a plot ${ask.width} m wide (x, left to right) and ${ask.height} m tall (y, top to bottom).`,
    ask.notes ? `The organiser says: ${ask.notes}` : "",
    file ? "Follow the plan closely: one box for each thing drawn on it, where it is drawn, scaled to the plot, with the names written on the plan." : "",
    photos.length > 0 ? `Also read these aerial photos of the same site: ${photos.join(", ")}. Use them only to check where things are; the plan decides.` : "",
    `Answer with JSON only, no other words: {"places":[{"name":"...","type":"...","x":0,"y":0,"width":0,"height":0}]}.`,
    `Allowed types: ${BUILDER_TYPES.join(", ")}. "arena" is a field where the crowd stands in front of a stage. "junction" is a crossing or open plaza. "hub" is the control room.`,
    "Rules: x, y are the top-left corner in metres, multiples of 10, every box inside the plot with 10 m to spare. 10 to 24 places.",
    "Each stage has one or two arenas right in front of it. Arenas must not overlap each other. Big fields are split into a front and a back arena.",
    "Include at least two medical posts, two security posts, two entrances, food areas and junctions between the big areas. Size the fields for the number of people (about 2 people per square metre when full).",
    "Names are short and in English, each one different.",
    '"service" is an emergency lane kept clear for the teams (a long thin box); "gate" is an emergency exit. Use them only where the plan shows them.',
    'Anything inside the plot that people cannot walk on (a lake, a building, a fenced zone) is a box of type "backstage" named "No-go area" plus what it is.',
  ].filter(Boolean).join("\n");
}

function parse(text: unknown): DraftPlace[] | null {
  if (typeof text !== "string") return null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const got = JSON.parse(text.slice(start, end + 1)) as { places?: DraftPlace[] };
    return Array.isArray(got.places) && got.places.length >= 3 ? got.places : null;
  } catch {
    return null;
  }
}

export function draftWithAI(ask: Ask): Promise<Draft> {
  return new Promise((resolve, reject) => {
    const folder = path.join(os.tmpdir(), "sylo-drafts");
    mkdirSync(folder, { recursive: true });
    let file: string | null = null;
    if (ask.image) {
      file = path.join(folder, `plan-${Date.now()}.${ask.imageType === "image/png" ? "png" : "jpg"}`);
      writeFileSync(file, ask.image);
    }
    const photos = (ask.photos ?? []).slice(0, 2).map((photo, n) => {
      const name = path.join(folder, `photo-${Date.now()}-${n}.jpg`);
      writeFileSync(name, photo);
      return name;
    });
    const user = os.userInfo().username;
    execFile(
      /* turbopackIgnore: true */ CLI,
      ["-p", question(ask, file, photos), "--model", MODEL, ...(file ? ["--allowedTools", "Read"] : []), "--output-format", "json"],
      { cwd: folder, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", env: { HOME: os.homedir(), USER: user, LOGNAME: user, PATH: "/usr/bin:/bin" } as unknown as NodeJS.ProcessEnv },
      (error, stdout) => {
        if (file) rmSync(file, { force: true });
        for (const photo of photos) rmSync(photo, { force: true });
        let said: unknown = stdout;
        try {
          const outer = JSON.parse(stdout) as { result?: unknown; is_error?: boolean };
          if (outer.is_error) return reject(new Error("The model did not answer."));
          said = outer.result;
        } catch {
          // Not the tool's usual wrapping; try the text as it is.
        }
        const places = parse(said);
        if (!places) return reject(new Error(error ? "The model could not be asked." : "The model's answer had no plan in it."));
        resolve(tidy({ name: ask.name, width: ask.width, height: ask.height, people: ask.people, places }));
      },
    );
  });
}
