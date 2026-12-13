"use client";

// The event builder: a new event's map in a few minutes. The organiser gives
// the size, the number of people and, if they have one, a picture of the plan;
// the AI drafts the places; the organiser moves the boxes; Sylo adds the
// paths, the poles and the teams, and the whole app runs on the new site.

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ImagePlus, Loader2, Plus, Sparkles, Trash2, TriangleAlert, Users } from "lucide-react";
import type { PlaceType } from "@/lib/shapes";
import { BUILDER_TYPES, type Draft, type DraftPlace, buildSite, templateDraft } from "@/lib/builder";
import { Logo } from "@/components/brand/logo";

const GLASS = "border border-white/[0.09] bg-[#10141d]/80 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl";
const FIELD = "w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-[#e8ebf2] outline-none transition focus:border-[#ff5a1f]/70";
const LABEL = "mb-1.5 block text-[11px] font-medium uppercase tracking-[0.14em] text-[#7b869c]";

const LOOK: Record<string, { name: string; fill: string; line: string }> = {
  stage: { name: "Stage", fill: "#ff5a1f", line: "#ff8a5c" },
  arena: { name: "Field", fill: "#2b6cff", line: "#6f9bff" },
  food: { name: "Food", fill: "#d9962f", line: "#f0b862" },
  entrance: { name: "Entrance", fill: "#16a34a", line: "#4ade80" },
  junction: { name: "Crossing", fill: "#64748b", line: "#94a3b8" },
  medical: { name: "Medical post", fill: "#d92d20", line: "#f97066" },
  security: { name: "Security post", fill: "#1d4ed8", line: "#60a5fa" },
  hub: { name: "Control room", fill: "#7c3aed", line: "#a78bfa" },
  backstage: { name: "Backstage", fill: "#334155", line: "#64748b" },
};

type Drag = { i: number; mode: "move" | "size"; x: number; y: number; from: DraftPlace };

export default function Builder() {
  const [draft, setDraft] = useState<Draft>(() => templateDraft("New event", 800, 600, 25_000));
  const [picked, setPicked] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState<"draft" | "create" | null>(null);
  const [note, setNote] = useState<string | null>("This is the standard layout. Ask the AI for a draft, or move the boxes yourself.");
  const [refused, setRefused] = useState<string[]>([]);
  const [using, setUsing] = useState<"main" | "custom">("main");
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);

  useEffect(() => {
    fetch("/api/builder").then((r) => r.json()).then((got: { using: "main" | "custom"; draft: Draft | null }) => {
      setUsing(got.using);
      if (got.draft) {
        setDraft(got.draft);
        setNote("This is the event you built last time.");
      }
    }).catch(() => {});
  }, []);

  // What Sylo adds by itself, worked out again after every change.
  const built = useMemo(() => buildSite(draft), [draft]);
  const fieldArea = draft.places.filter((p) => p.type === "arena").reduce((sum, p) => sum + p.width * p.height, 0);
  const holds = Math.round((fieldArea * 2) / 100) * 100;
  const selected = picked !== null ? draft.places[picked] : null;

  const change = (i: number, next: Partial<DraftPlace>) => setDraft((d) => ({ ...d, places: d.places.map((p, n) => (n === i ? { ...p, ...next } : p)) }));
  const snap = (n: number) => Math.round(n / 10) * 10;

  function metres(e: { clientX: number; clientY: number }) {
    const box = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * draft.width, y: ((e.clientY - box.top) / box.height) * draft.height };
  }
  function down(e: React.PointerEvent, i: number, mode: "move" | "size") {
    e.stopPropagation();
    svg.current?.setPointerCapture(e.pointerId);
    const at = metres(e);
    drag.current = { i, mode, x: at.x, y: at.y, from: draft.places[i] };
    setPicked(i);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const at = metres(e);
    const dx = at.x - d.x;
    const dy = at.y - d.y;
    if (d.mode === "move") {
      change(d.i, {
        x: Math.min(draft.width - 10 - d.from.width, Math.max(10, snap(d.from.x + dx))),
        y: Math.min(draft.height - 10 - d.from.height, Math.max(10, snap(d.from.y + dy))),
      });
    } else {
      change(d.i, {
        width: Math.min(draft.width - 10 - d.from.x, Math.max(20, snap(d.from.width + dx))),
        height: Math.min(draft.height - 10 - d.from.y, Math.max(20, snap(d.from.height + dy))),
      });
    }
  }
  function up(e: React.PointerEvent) {
    drag.current = null;
    svg.current?.releasePointerCapture(e.pointerId);
  }

  function add(type: PlaceType) {
    const size = type === "arena" ? [200, 120] : type === "stage" ? [160, 50] : type === "food" ? [120, 80] : [50, 50];
    const place: DraftPlace = { name: `${LOOK[type].name} ${draft.places.filter((p) => p.type === type).length + 1}`, type, x: snap(draft.width / 2 - size[0] / 2), y: snap(draft.height / 2 - size[1] / 2), width: size[0], height: size[1] };
    setDraft((d) => ({ ...d, places: [...d.places, place] }));
    setPicked(draft.places.length);
  }
  function remove(i: number) {
    setDraft((d) => ({ ...d, places: d.places.filter((_, n) => n !== i) }));
    setPicked(null);
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName);
      if (!typing && picked !== null && (e.key === "Delete" || e.key === "Backspace")) remove(picked);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  function readImage(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImage(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
  }

  async function askAI() {
    setBusy("draft");
    setRefused([]);
    setNote(image ? "The AI is reading your picture and drafting the plan. This takes up to a minute." : "The AI is drafting the plan. This takes up to a minute.");
    try {
      const r = await fetch("/api/builder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "draft", name: draft.name, width: draft.width, height: draft.height, people: draft.people, notes, image }) });
      const got = (await r.json()) as { draft?: Draft; note?: string; error?: string };
      if (got.draft) {
        setDraft(got.draft);
        setPicked(null);
      }
      setNote(got.note ?? got.error ?? null);
    } catch {
      setNote("No connection to the server.");
    }
    setBusy(null);
  }

  async function create() {
    setBusy("create");
    setRefused([]);
    try {
      const r = await fetch("/api/builder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "create", draft }) });
      const got = (await r.json()) as { ok?: boolean; problems?: string[]; error?: string };
      if (got.ok) {
        window.location.assign("/hub");
        return;
      }
      setRefused(got.problems ?? [got.error ?? "The plan could not be built."]);
    } catch {
      setRefused(["No connection to the server."]);
    }
    setBusy(null);
  }

  async function backToFestival() {
    await fetch("/api/builder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "use", which: "main" }) }).catch(() => {});
    window.location.assign("/hub");
  }

  const problems = refused.length > 0 ? refused : built.problems;
  const centre = (id: string) => {
    const p = built.site.places.find((one) => one.id === id);
    return p ? { x: p.x + p.width / 2, y: p.y + p.height / 2 } : { x: 0, y: 0 };
  };

  return (
    <div className="fixed inset-0 flex select-none bg-[#05070b] text-[#e8ebf2]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)", backgroundSize: "40px 40px" }}>
      {/* Left: what the event is. */}
      <aside className={`m-4 flex w-[320px] shrink-0 flex-col gap-4 overflow-y-auto rounded-2xl p-5 ${GLASS}`}>
        <div className="flex items-center gap-3">
          <Logo />
          <div>
            <div className="text-[15px] font-semibold leading-tight">Event builder</div>
            <div className="text-xs text-[#7b869c]">A new site for Sylo, in minutes</div>
          </div>
        </div>

        <div>
          <label className={LABEL}>Event name</label>
          <input className={`${FIELD} select-text`} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>

        <div>
          <label className={LABEL}>Expected people</label>
          <div className="flex items-center gap-3">
            <Users className="size-4 shrink-0 text-[#7b869c]" />
            <input type="number" min={500} max={500000} step={500} className={`${FIELD} select-text font-mono`} value={draft.people} onChange={(e) => setDraft({ ...draft, people: Number(e.target.value) })} />
          </div>
          <input type="range" min={1000} max={200000} step={1000} value={Math.min(200000, draft.people)} onChange={(e) => setDraft({ ...draft, people: Number(e.target.value) })} className="mt-2 w-full accent-[#ff5a1f]" />
          <div className={`mt-1 text-xs ${holds < draft.people * 0.6 ? "text-[#f0b862]" : "text-[#7b869c]"}`}>
            The fields hold about {holds.toLocaleString("en-US")} people at 2 per m².
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={LABEL}>Width, m</label>
            <input type="number" min={200} max={3000} step={50} className={`${FIELD} select-text font-mono`} value={draft.width} onChange={(e) => setDraft({ ...draft, width: Math.max(200, Number(e.target.value) || 200) })} />
          </div>
          <div>
            <label className={LABEL}>Height, m</label>
            <input type="number" min={200} max={3000} step={50} className={`${FIELD} select-text font-mono`} value={draft.height} onChange={(e) => setDraft({ ...draft, height: Math.max(200, Number(e.target.value) || 200) })} />
          </div>
        </div>

        <div>
          <label className={LABEL}>Tell the AI about the event</label>
          <textarea rows={3} placeholder="Two stages, the main one in the north. Food along the east side. Entrances south and east." className={`${FIELD} select-text resize-none`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-dashed border-white/15 px-3 py-2.5 text-sm text-[#aab3c5] transition hover:border-white/30 hover:text-white">
          <ImagePlus className="size-4 shrink-0" />
          <span className="truncate">{image ? "Plan picture added. Click to change." : "Add a picture of the plan (optional)"}</span>
          <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => readImage(e.target.files?.[0])} />
        </label>

        <button onClick={askAI} disabled={busy !== null} className="flex items-center justify-center gap-2 rounded-lg bg-white/[0.07] px-4 py-2.5 text-sm font-medium ring-1 ring-white/15 transition hover:bg-white/[0.12] disabled:opacity-50">
          {busy === "draft" ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4 text-[#ff8a5c]" />}
          {busy === "draft" ? "Drafting…" : "Draft the plan with AI"}
        </button>
        {note ? <p className="text-[13px] leading-snug text-[#aab3c5]">{note}</p> : null}

        <div className="mt-auto space-y-2 border-t border-white/10 pt-4">
          <a href="/hub" className="flex items-center gap-2 text-sm text-[#7b869c] transition hover:text-white"><ArrowLeft className="size-4" /> Control room</a>
          {using === "custom" ? <button onClick={backToFestival} className="text-left text-sm text-[#7b869c] underline-offset-4 transition hover:text-white hover:underline">Switch the app back to the festival</button> : null}
        </div>
      </aside>

      {/* Middle: the plan. */}
      <main className="relative flex min-w-0 flex-1 items-center justify-center py-4">
        <svg
          ref={svg}
          viewBox={`0 0 ${draft.width} ${draft.height}`}
          className="max-h-full max-w-full rounded-xl ring-1 ring-white/10"
          style={{ aspectRatio: `${draft.width} / ${draft.height}`, background: "#0b0f17", touchAction: "none", width: "100%" }}
          onPointerMove={move}
          onPointerUp={up}
          onPointerDown={() => setPicked(null)}
        >
          <defs>
            <pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse">
              <path d="M50 0H0V50" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
            </pattern>
          </defs>
          {image ? <image href={image} x="0" y="0" width={draft.width} height={draft.height} preserveAspectRatio="none" opacity="0.38" /> : null}
          <rect width={draft.width} height={draft.height} fill="url(#grid)" />

          {/* What Sylo adds: the paths between the places and the poles. */}
          {built.site.paths.map((path) => {
            const a = centre(path.from);
            const b = centre(path.to);
            return <line key={`${path.from}>${path.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(255,255,255,0.16)" strokeWidth="3" strokeDasharray="2 9" strokeLinecap="round" />;
          })}
          {built.site.poles.map((pole) => <circle key={pole.id} cx={pole.x} cy={pole.y} r="3.2" fill="#0b0f17" stroke="#a3afc6" strokeWidth="1.4" />)}

          {draft.places.map((p, i) => {
            const look = LOOK[p.type] ?? LOOK.junction;
            const on = picked === i;
            const size = Math.max(9, Math.min(16, p.width / 9));
            return (
              <g key={i} style={{ cursor: "grab" }} onPointerDown={(e) => down(e, i, "move")}>
                <rect x={p.x} y={p.y} width={p.width} height={p.height} rx="6" fill={look.fill} fillOpacity={on ? 0.42 : 0.24} stroke={on ? "#ffffff" : look.line} strokeWidth={on ? 2.5 : 1.5} style={{ transition: "fill-opacity 120ms, stroke 120ms" }} />
                <text x={p.x + p.width / 2} y={p.y + p.height / 2} textAnchor="middle" dominantBaseline="central" fontSize={size} fill="#e8ebf2" style={{ pointerEvents: "none", letterSpacing: "0.04em", textTransform: "uppercase" }}>
                  {p.name.length * size * 0.62 > p.width ? p.name.slice(0, Math.max(3, Math.floor(p.width / (size * 0.62)))) : p.name}
                </text>
                {on ? <rect x={p.x + p.width - 8} y={p.y + p.height - 8} width="16" height="16" rx="4" fill="#ffffff" style={{ cursor: "nwse-resize" }} onPointerDown={(e) => down(e, i, "size")} /> : null}
              </g>
            );
          })}
        </svg>

        <div className={`pointer-events-none absolute bottom-7 left-1/2 flex -translate-x-1/2 items-center gap-5 rounded-full px-5 py-2 text-[13px] text-[#aab3c5] ${GLASS}`}>
          <span><b className="font-mono text-white">{draft.places.length}</b> places</span>
          <span><b className="font-mono text-white">{built.site.paths.length}</b> paths</span>
          <span><b className="font-mono text-white">{built.site.poles.length}</b> Sylo poles</span>
          <span><b className="font-mono text-white">{built.teams.length}</b> teams</span>
          <span className="text-[#7b869c]">added by Sylo as you draw</span>
        </div>
      </main>

      {/* Right: the chosen place, the palette, and the way out. */}
      <aside className={`m-4 flex w-[300px] shrink-0 flex-col gap-4 overflow-y-auto rounded-2xl p-5 ${GLASS}`}>
        <div>
          <div className={LABEL}>Add a place</div>
          <div className="grid grid-cols-2 gap-1.5">
            {BUILDER_TYPES.map((type) => (
              <button key={type} onClick={() => add(type)} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2 text-left text-[13px] transition hover:bg-white/[0.09]">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ background: LOOK[type].fill }} />
                <span className="truncate">{LOOK[type].name}</span>
                <Plus className="ml-auto size-3.5 shrink-0 text-[#7b869c]" />
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-white/10 pt-4">
          <div className={LABEL}>Selected place</div>
          {selected && picked !== null ? (
            <div className="space-y-3">
              <input className={`${FIELD} select-text`} value={selected.name} onChange={(e) => change(picked, { name: e.target.value })} />
              <select className={FIELD} value={selected.type} onChange={(e) => change(picked, { type: e.target.value as PlaceType })}>
                {BUILDER_TYPES.map((type) => <option key={type} value={type} className="bg-[#10141d]">{LOOK[type].name}</option>)}
              </select>
              <div className="flex items-center justify-between text-xs text-[#7b869c]">
                <span className="font-mono">{selected.width} × {selected.height} m</span>
                <button onClick={() => remove(picked)} className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[#f97066] transition hover:bg-[#d92d20]/15"><Trash2 className="size-3.5" /> Remove</button>
              </div>
            </div>
          ) : (
            <p className="text-[13px] leading-snug text-[#7b869c]">Click a box to rename it. Drag it to move it. Drag its white corner to resize it.</p>
          )}
        </div>

        <div className="mt-auto space-y-3 border-t border-white/10 pt-4">
          {problems.length > 0 ? (
            <ul className="space-y-1.5">
              {problems.slice(0, 4).map((p) => (
                <li key={p} className="flex gap-2 text-[13px] leading-snug text-[#f0b862]"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> {p}</li>
              ))}
            </ul>
          ) : (
            <div className="flex items-center gap-2 text-[13px] text-[#4ade80]"><Check className="size-4" /> The plan is ready to run.</div>
          )}
          <button onClick={create} disabled={busy !== null || built.problems.length > 0} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#ff5a1f] px-4 py-3 text-sm font-semibold text-white shadow-[0_0_24px_rgba(255,90,31,0.35)] transition hover:bg-[#ff6d38] disabled:opacity-40 disabled:shadow-none">
            {busy === "create" ? <Loader2 className="size-4 animate-spin" /> : null}
            {busy === "create" ? "Building…" : "Build it and open the control room"}
          </button>
          <p className="text-xs leading-snug text-[#7b869c]">Sylo fills the site with {draft.people.toLocaleString("en-US")} simulated people and puts the teams at their posts.</p>
        </div>
      </aside>
    </div>
  );
}
