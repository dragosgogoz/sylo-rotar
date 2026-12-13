// Reading a camera frame: how dense is the crowd in it, as a level from 1 to 5.
//
// The answer is an estimate from a general vision model, not a head count.
// The model is asked through the Claude Code command line tool that is signed
// in on this machine, so no key is kept in the project. Tests use their own
// grader and never start the tool.

import { execFile } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Level } from "../shapes.ts";

export type Confidence = "low" | "medium" | "high";

/** What the model says about one frame. */
export type Reading = {
  level: Level;
  /** The range the model gave, as words: "2-4". */
  people_per_m2: string;
  confidence: Confidence;
  /** One short sentence. */
  reason: string;
};

/** Anything that can turn a JPEG frame into a reading. */
export type Grader = (jpeg: Buffer) => Promise<Reading>;

const CONFIDENCES: Confidence[] = ["low", "medium", "high"];

/**
 * The reading inside the model's answer, or null if there is none to trust.
 * It takes the first JSON object in the text, with or without a code fence
 * round it, and refuses a level outside 1 to 5.
 */
export function parseReading(text: unknown): Reading | null {
  if (typeof text !== "string") return null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const level = typeof r.level === "string" ? Number(r.level) : r.level;
  if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > 5) return null;
  const confidence = typeof r.confidence === "string" ? r.confidence.toLowerCase() : "";
  return {
    level: level as Level,
    people_per_m2: typeof r.people_per_m2 === "string" ? r.people_per_m2.slice(0, 24) : String(r.people_per_m2 ?? "").slice(0, 24),
    confidence: (CONFIDENCES as string[]).includes(confidence) ? (confidence as Confidence) : "low",
    reason: typeof r.reason === "string" ? r.reason.trim().slice(0, 240) : "",
  };
}

/** The question, with the project's own level table. */
export function question(file: string): string {
  return [
    `Read the image file at ${file}. It is one frame from a fixed safety camera looking down on a public ground.`,
    "Estimate how dense the crowd is on the ground people can stand on: ignore stages, roofs, seats, water and empty sky.",
    "Count the people you can see in a patch of ground, judge that patch's size from the people (a standing adult takes about 0.5 m across), and divide.",
    "If the ground is partly empty and partly crowded, answer for the crowded part.",
    "Levels: 1 = under 0.5 people per m2 (open ground), 2 = 0.5 to 1 (easy walking),",
    "3 = 1 to 2 (weaving between people), 4 = 2 to 4 (shoulder to shoulder), 5 = over 4 (packed).",
    "Answer with ONLY one JSON object and nothing else:",
    '{"level": 1-5, "people_per_m2": "<range>", "confidence": "low|medium|high", "reason": "<one short sentence>"}',
    "Confidence: high when single people can be told apart in daylight, medium when the crowd is clear but people merge or the light is poor, low when you are guessing.",
  ].join(" ");
}

const CLI = process.env.SYLO_CLAUDE_CLI ?? path.join(os.homedir(), ".local", "bin", "claude");
const MODEL = process.env.SYLO_VISION_MODEL ?? "haiku";
const TIMEOUT_MS = 60_000;

/**
 * Asks the model on this machine. The frame is written to the system's temp
 * folder, read by the tool, and deleted. The tool is started with a short,
 * fixed list of arguments and an almost empty environment, so it signs in as
 * the person who owns this machine and nothing from the app leaks into it.
 */
export const claudeGrader: Grader = (jpeg) =>
  new Promise((resolve, reject) => {
    const folder = path.join(os.tmpdir(), "sylo-frames");
    mkdirSync(folder, { recursive: true });
    const file = path.join(folder, `frame-${Date.now()}-${Math.round(Math.random() * 1e6)}.jpg`);
    writeFileSync(file, jpeg);
    const user = os.userInfo().username;
    execFile(
      /* turbopackIgnore: true */ CLI,
      ["-p", question(file), "--model", MODEL, "--allowedTools", "Read", "--output-format", "json"],
      {
        cwd: folder,
        timeout: TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
        encoding: "utf8",
        env: { HOME: os.homedir(), USER: user, LOGNAME: user, PATH: "/usr/bin:/bin" } as unknown as NodeJS.ProcessEnv,
      },
      (error, stdout) => {
        rmSync(file, { force: true });
        let said: unknown = stdout;
        try {
          const outer = JSON.parse(stdout) as { result?: unknown; is_error?: boolean };
          if (outer.is_error) return reject(new Error(`The model did not answer: ${String(outer.result).slice(0, 200)}`));
          said = outer.result;
        } catch {
          // Not the tool's usual wrapping; try the text as it is.
        }
        const reading = parseReading(said);
        if (reading) return resolve(reading);
        reject(new Error(error ? `The model could not be asked: ${error.message.slice(0, 200)}` : "The model's answer had no reading in it."));
      },
    );
  });
