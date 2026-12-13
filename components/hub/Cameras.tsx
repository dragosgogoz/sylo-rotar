"use client";

// The cameras of the control room. `CameraWatcher` sends a frame of each clip
// to the backend every few seconds while the AI is watching; `CameraTiles`
// shows the pictures and what the model last read. The readings are
// estimates from a vision model, never head counts.

import { useEffect, useRef } from "react";
import { ScanEye } from "lucide-react";
import type { CameraView, Level } from "@/lib/shapes";
import { ago } from "@/components/labels";

/** A new frame of each camera this often. One reading takes about five seconds. */
const EVERY_MS = 15_000;
/** The cameras do not all send at the same moment. */
const STAGGER_MS = 4_000;
const FRAME_WIDTH = 640;

export const LEVEL_NAME: { [L in Level]: string } = {
  1: "Open ground",
  2: "Easy walking",
  3: "Weaving between people",
  4: "Shoulder to shoulder",
  5: "Packed",
};
/** Calm to packed: readable on glass, in step with the map's own colours. */
const LEVEL_HEX: { [L in Level]: string } = { 1: "#3fb56b", 2: "#c9b037", 3: "#e08a3c", 4: "#ef5f2f", 5: "#f03a3a" };

/** One frame of a playing video as a small JPEG, or null if the video has no picture yet. */
function frameOf(video: HTMLVideoElement): Promise<Blob | null> {
  if (video.readyState < 2 || video.videoWidth === 0) return Promise.resolve(null);
  const canvas = document.createElement("canvas");
  canvas.width = FRAME_WIDTH;
  canvas.height = Math.round((FRAME_WIDTH * video.videoHeight) / video.videoWidth);
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.72));
}

/**
 * Plays the clips out of sight and sends their frames. It is only mounted
 * while the AI is watching, so nothing is sent unless someone asked for it.
 */
export function CameraWatcher({ cameras }: { cameras: { id: string; clip: string }[] }) {
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const key = cameras.map((c) => c.id).join(",");

  useEffect(() => {
    let alive = true;
    const flying = new Set<string>();
    const timers: number[] = [];

    const send = async (id: string) => {
      const video = videos.current.get(id);
      if (!alive || !video || flying.has(id)) return;
      const jpeg = await frameOf(video);
      if (!alive) return;
      if (!jpeg) {
        timers.push(window.setTimeout(() => send(id), 1000)); // the clip has not started yet
        return;
      }
      flying.add(id);
      try {
        await fetch(`/api/cameras/${id}/frame`, { method: "POST", headers: { "content-type": "image/jpeg" }, body: jpeg });
      } catch {
        // No connection: the next frame tries again.
      } finally {
        flying.delete(id);
      }
    };

    key.split(",").filter(Boolean).forEach((id, i) => {
      timers.push(
        window.setTimeout(() => {
          send(id);
          timers.push(window.setInterval(() => send(id), EVERY_MS));
        }, 600 + i * STAGGER_MS),
      );
    });
    return () => {
      alive = false;
      timers.forEach((t) => {
        window.clearTimeout(t);
        window.clearInterval(t);
      });
    };
  }, [key]);

  return (
    <div aria-hidden className="pointer-events-none fixed left-0 top-0 size-px overflow-hidden opacity-0">
      {cameras.map((c) => (
        <video key={c.id} src={c.clip} muted loop autoPlay playsInline preload="auto" width={320} height={180}
          ref={(el) => {
            if (el) videos.current.set(c.id, el);
            else videos.current.delete(c.id);
          }} />
      ))}
    </div>
  );
}

export function CameraTiles({ cameras: all, now, watching, placeName, only, onAll }: {
  /** Show this camera alone, large: the one picked on the map. */
  only?: string | null;
  onAll?: () => void;
  cameras: CameraView[];
  now: string;
  watching: boolean;
  placeName: (id: string) => string;
}) {
  const picked = only ? all.filter((c) => c.id === only) : [];
  const cameras = picked.length > 0 ? picked : all;
  return (
    <div className={picked.length > 0 ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
      {picked.length > 0 && onAll ? (
        <button onClick={onAll} className="justify-self-start rounded-lg border border-white/10 px-2.5 py-1 text-[13px] text-[#aab3c5] hover:bg-white/5 hover:text-white">← All {all.length} cameras</button>
      ) : null}
      {cameras.map((c) => {
        const r = c.reading;
        const reading = c.busy;
        return (
          <article key={c.id} className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
            <div className="relative aspect-video bg-black">
              <video src={c.clip} muted loop autoPlay playsInline className="h-full w-full object-cover" />
              <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent px-2.5 pb-5 pt-2">
                <span className="truncate text-[12px] font-medium text-white">{c.name}</span>
                {watching ? (
                  <span className="flex shrink-0 items-center gap-1.5 rounded-md bg-black/50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[#e8ebf2]">
                    <span className={`size-1.5 rounded-full ${reading ? "animate-pulse bg-[#ffb020]" : "bg-[#16c253]"}`} />
                    {reading ? "Reading" : "Sylo watching"}
                  </span>
                ) : null}
              </div>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-1.5 pt-5 text-[10px] uppercase tracking-[0.08em] text-[#c5ccda]">{c.source}</div>
              {reading ? <div className="sylo-scan pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-transparent via-white/15 to-transparent" /> : null}
            </div>

            <div className="space-y-2 px-3 pb-3 pt-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#7b869c]">
                <span className="flex items-center gap-1.5"><ScanEye className="size-3.5" /> Sylo estimate</span>
                {r ? <span className="normal-case tracking-normal text-[#aab3c5]">Confidence: {r.confidence}</span> : null}
              </div>

              {r ? (
                <>
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg text-base font-semibold tabular-nums text-[#0b0e14] transition-colors duration-500" style={{ background: LEVEL_HEX[r.level] }}>{r.level}</span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[#e8ebf2]">{LEVEL_NAME[r.level]}</div>
                      <div className="flex gap-1 pt-1" aria-hidden>
                        {([1, 2, 3, 4, 5] as Level[]).map((l) => (
                          <span key={l} className="h-1 w-6 rounded-full transition-colors duration-500" style={{ background: l <= r.level ? LEVEL_HEX[r.level] : "rgba(255,255,255,0.12)" }} />
                        ))}
                      </div>
                    </div>
                  </div>
                  {r.reason ? <p className="text-[13px] leading-snug text-[#aab3c5]">{r.reason}</p> : null}
                  <div className="text-[12px] tabular-nums text-[#7b869c]">
                    {reading ? "Reading the next frame…" : `Read ${ago(r.at, now)}`} · took {(r.took_ms / 1000).toFixed(1)} s
                  </div>
                  <div className={`rounded-lg border px-2 py-1.5 text-[12px] leading-snug ${r.in_use ? "border-[#16c253]/25 bg-[#16c253]/10 text-[#b9ebcb]" : "border-white/10 bg-white/[0.03] text-[#7b869c]"}`}>
                    {r.in_use ? "Sets the crowd level of " : "Too old to use. The simulated crowd answers for "}
                    {c.places.map(placeName).join(", ")}.
                  </div>
                </>
              ) : (
                <p className="py-2 text-[13px] text-[#aab3c5]">{reading ? "Reading the first frame…" : watching ? "Waiting for the first frame." : "No reading yet."}</p>
              )}
              {c.error ? <p className="text-[12px] text-[#ffb4b4]">Last frame not read: {c.error}</p> : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}
