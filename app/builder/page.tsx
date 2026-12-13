"use client";

// The event builder: a new event's map in a few minutes. The organiser gives
// the size, the number of people and, if they have one, a picture of the plan;
// the AI drafts the places; the organiser moves the boxes; Sylo adds the
// paths, the poles and the teams, and the whole app runs on the new site.

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Camera, Check, FileUp, Footprints, Globe, Loader2, Maximize, Minus, Plus, Sparkles, Trash2, TriangleAlert, Undo2, Users } from "lucide-react";
import type { PlaceType } from "@/lib/shapes";
import { BUILDER_TYPES, type Draft, type DraftPlace, buildSite } from "@/lib/builder";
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
  service: { name: "Emergency lane", fill: "#d9962f", line: "#fbbf24" },
  gate: { name: "Emergency exit", fill: "#22c55e", line: "#86efac" },
};

/** A picture made small enough to send: drawn on a canvas and saved as JPEG. */
function shrink(source: string, most = 1500): Promise<string> {
  return new Promise((resolve, reject) => {
    const picture = new Image();
    picture.onload = () => {
      const scale = Math.min(1, most / Math.max(picture.naturalWidth || most, picture.naturalHeight || most));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round((picture.naturalWidth || most) * scale);
      canvas.height = Math.round((picture.naturalHeight || most * 0.66) * scale);
      canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    picture.onerror = () => reject(new Error("The picture could not be read."));
    picture.src = source;
  });
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });
}

/** A number box that lets the person finish typing: the value is taken on Enter or when they leave the box. */
function Num({ value, min, max, step, onCommit, label }: { value: number; min: number; max: number; step?: number; onCommit: (n: number) => void; label?: string }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const n = Number(text);
    if (text.trim() !== "" && Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, Math.round(n))));
    setText(null);
  };
  return (
    <input
      type="number" min={min} max={max} step={step} aria-label={label}
      className={`${FIELD} select-text font-mono`}
      value={text ?? value}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
    />
  );
}

type View = { x: number; y: number; w: number };

const STEP = "flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold";

type Drag = { i: number; mode: "move" | "size"; x: number; y: number; from: DraftPlace };

export default function Builder() {
  const [draft, setDraft] = useState<Draft>({ name: "New event", width: 900, height: 600, people: 40_000, places: [] });
  const [picked, setPicked] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState<"draft" | "create" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [last, setLast] = useState<Draft | null>(null);
  const [realMap, setRealMap] = useState(false);
  const [over, setOver] = useState(false);
  const [custom, setCustom] = useState<{ name: string; type: PlaceType }>({ name: "", type: "junction" });
  const [refused, setRefused] = useState<string[]>([]);
  const [using, setUsing] = useState<"main" | "custom">("main");
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  // The part of the plot on screen: its top-left corner and its width, in metres. Null shows the whole plot.
  const [view, setView] = useState<View | null>(null);
  const pan = useRef<{ x: number; y: number; from: View } | null>(null);
  // The place type being drawn: click it in the palette, then drag on the plan.
  const [tool, setTool] = useState<PlaceType | null>(null);
  const [ground, setGround] = useState(false);
  const history = useRef<Draft[]>([]);
  const remember = () => { history.current = [...history.current.slice(-40), draft]; };
  const undo = () => {
    const back = history.current.pop();
    if (back) { setDraft(back); setPicked(null); }
  };
  const vb = view ?? { x: 0, y: 0, w: draft.width };
  const vbH = (vb.w * draft.height) / draft.width;
  const zoom = draft.width / vb.w;
  function zoomBy(factor: number, about?: { x: number; y: number }) {
    const w = Math.min(draft.width, Math.max(draft.width / 8, vb.w / factor));
    if (w >= draft.width) return setView(null);
    const h = (w * draft.height) / draft.width;
    const at = about ?? { x: vb.x + vb.w / 2, y: vb.y + vbH / 2 };
    const x = at.x - ((at.x - vb.x) / vb.w) * w;
    const y = at.y - ((at.y - vb.y) / vbH) * h;
    setView({ x: Math.min(draft.width - w, Math.max(0, x)), y: Math.min(draft.height - h, Math.max(0, y)), w });
  }

  useEffect(() => {
    fetch("/api/builder").then((r) => r.json()).then((got: { using: "main" | "custom"; draft: Draft | null }) => {
      setUsing(got.using);
      setLast(got.draft);
      // /builder?last opens the last built event at once.
      if (got.draft && new URLSearchParams(window.location.search).has("last")) setDraft(got.draft);
    }).catch(() => {});
  }, []);

  // What Sylo adds by itself, worked out again after every change.
  const built = useMemo(() => buildSite(draft), [draft]);
  const fieldArea = draft.places.filter((p) => p.type === "arena").reduce((sum, p) => sum + p.width * p.height, 0);
  const holds = Math.round((fieldArea * 2) / 100) * 100;
  const selected = picked !== null ? draft.places[picked] : null;

  const change = (i: number, next: Partial<DraftPlace>) => setDraft((d) => ({ ...d, places: d.places.map((p, n) => (n === i ? { ...p, ...next } : p)) }));
  const snap = (n: number) => Math.round(n / 5) * 5;
  /** A new plot size: the places that would fall outside are pulled back in. */
  function resize(next: { width?: number; height?: number }) {
    remember();
    setView(null);
    setDraft((d) => {
      const width = next.width ?? d.width;
      const height = next.height ?? d.height;
      const places = d.places.map((p) => {
        const w = Math.min(p.width, width - 20);
        const h = Math.min(p.height, height - 20);
        return { ...p, width: w, height: h, x: Math.min(width - 10 - w, Math.max(10, p.x)), y: Math.min(height - 10 - h, Math.max(10, p.y)) };
      });
      return { ...d, width, height, places };
    });
  }

  function metres(e: { clientX: number; clientY: number }) {
    const box = svg.current!.getBoundingClientRect();
    return { x: vb.x + ((e.clientX - box.left) / box.width) * vb.w, y: vb.y + ((e.clientY - box.top) / box.height) * vbH };
  }
  /** On the empty plan: draws a new place when a type is chosen, or slides the view when zoomed in. */
  function downOnPlan(e: React.PointerEvent) {
    const at = metres(e);
    svg.current?.setPointerCapture(e.pointerId);
    if (tool) {
      remember();
      const place: DraftPlace = { name: `${LOOK[tool].name} ${draft.places.filter((p) => p.type === tool).length + 1}`, type: tool, x: snap(at.x), y: snap(at.y), width: 10, height: 10 };
      setDraft((d) => ({ ...d, places: [...d.places, place] }));
      drag.current = { i: draft.places.length, mode: "size", x: at.x, y: at.y, from: place };
      setPicked(draft.places.length);
      return;
    }
    setPicked(null);
    if (view) pan.current = { x: e.clientX, y: e.clientY, from: view };
  }
  function down(e: React.PointerEvent, i: number, mode: "move" | "size") {
    // While a type is chosen, a drag draws a new place even on top of another one (a lane across a field).
    if (tool) return;
    e.stopPropagation();
    remember();
    svg.current?.setPointerCapture(e.pointerId);
    const at = metres(e);
    drag.current = { i, mode, x: at.x, y: at.y, from: draft.places[i] };
    setPicked(i);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d && pan.current && view) {
      const box = svg.current!.getBoundingClientRect();
      const from = pan.current.from;
      const h = (from.w * draft.height) / draft.width;
      setView({
        w: from.w,
        x: Math.min(draft.width - from.w, Math.max(0, from.x - ((e.clientX - pan.current.x) / box.width) * from.w)),
        y: Math.min(draft.height - h, Math.max(0, from.y - ((e.clientY - pan.current.y) / box.height) * h)),
      });
      return;
    }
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
        width: Math.min(draft.width - 10 - d.from.x, Math.max(10, snap(d.from.width + dx))),
        height: Math.min(draft.height - 10 - d.from.y, Math.max(10, snap(d.from.height + dy))),
      });
    }
  }
  function up(e: React.PointerEvent) {
    // A place drawn with a single click gets a size that can be seen and grabbed.
    const d = drag.current;
    if (d && tool) {
      setDraft((now) => ({ ...now, places: now.places.map((p, n) => (n === d.i && p.width <= 10 && p.height <= 10 ? { ...p, width: 50, height: 50 } : p)) }));
      setTool(null);
    }
    drag.current = null;
    pan.current = null;
    svg.current?.releasePointerCapture(e.pointerId);
  }

  function add(type: PlaceType, label?: string) {
    const size = type === "arena" ? [200, 120] : type === "stage" ? [160, 50] : type === "food" ? [120, 80] : [50, 50];
    remember();
    const place: DraftPlace = { name: label?.trim() || `${LOOK[type].name} ${draft.places.filter((p) => p.type === type).length + 1}`, type, x: snap(draft.width / 2 - size[0] / 2), y: snap(draft.height / 2 - size[1] / 2), width: size[0], height: size[1] };
    setDraft((d) => ({ ...d, places: [...d.places, place] }));
    setPicked(draft.places.length);
  }
  function remove(i: number) {
    remember();
    setDraft((d) => ({ ...d, places: d.places.filter((_, n) => n !== i) }));
    setPicked(null);
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName);
      if (typing) return;
      if (e.key === "Escape") setTool(null);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
      if (picked === null) return;
      if (e.key === "Delete" || e.key === "Backspace") remove(picked);
      // The arrow keys move the chosen place one step of 5 m.
      const by = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key];
      const p = draft.places[picked];
      if (by && p) {
        e.preventDefault();
        change(picked, { x: Math.min(draft.width - 10 - p.width, Math.max(10, p.x + by[0])), y: Math.min(draft.height - 10 - p.height, Math.max(10, p.y + by[1])) });
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  // The wheel zooms around the pointer. Set by hand, because React's own wheel listener cannot stop the page from scrolling.
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => {
    wheel.current = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, metres(e));
    };
  });
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const on = (e: WheelEvent) => wheel.current(e);
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, []);

  async function takePlan(file: File | undefined) {
    if (!file) return;
    try {
      setImage(await shrink(await readFile(file)));
      setNote("Plan added. Set the people and the plot size, then let the AI draft the map.");
    } catch (e) {
      setNote((e as Error).message);
    }
  }
  async function takeSample() {
    try {
      setImage(await shrink("/builder/sample-plan.svg"));
      setDraft((d) => ({ ...d, name: "Riverside Open Air", width: 900, height: 600, people: 40_000 }));
      setNotes("An open-air festival by a river. The plot is 900 m by 600 m.");
      setNote("Sample plan added: an invented open-air festival. Let the AI draft the map from it.");
    } catch (e) {
      setNote((e as Error).message);
    }
  }
  async function takePhotos(files: FileList | null) {
    if (!files) return;
    const made: string[] = [];
    for (const file of [...files].slice(0, 3)) {
      try {
        made.push(await shrink(await readFile(file), 1200));
      } catch {
        // A file that is not a picture is left out.
      }
    }
    setPhotos(made);
  }

  async function askAI() {
    setBusy("draft");
    setRefused([]);
    if (!image) return;
    setNote("The AI is reading the plan and drafting the map. This takes up to a minute.");
    try {
      const r = await fetch("/api/builder", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "draft", name: draft.name, width: draft.width, height: draft.height, people: draft.people, notes, image, photos }) });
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
      <aside className={`m-4 flex w-[320px] shrink-0 flex-col gap-4 overflow-y-auto rounded-2xl p-5 [scrollbar-width:none] ${GLASS}`}>
        <div className="flex items-center gap-3">
          <Logo />
          <div>
            <div className="text-[15px] font-semibold leading-tight">Event builder</div>
            <div className="text-xs text-[#7b869c]">A new site for Sylo, in minutes</div>
          </div>
        </div>

        {/* 1. The plan: needed. */}
        <section>
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <span className={`${STEP} ${image ? "bg-[#16a34a] text-white" : "bg-[#ff5a1f] text-white"}`}>{image ? <Check className="size-3" /> : 1}</span>
            The site plan <span className="text-xs font-normal text-[#ff8a5c]">needed</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/12 bg-white/[0.04] px-2 py-2.5 text-[13px] transition hover:bg-white/10">
              <FileUp className="size-4 shrink-0" /> {image ? "Change" : "Upload"}
              <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => takePlan(e.target.files?.[0])} />
            </label>
            <button onClick={takeSample} className="rounded-lg border border-dashed border-white/20 px-2 py-2.5 text-[13px] text-[#aab3c5] transition hover:border-white/40 hover:text-white">Use the sample plan</button>
          </div>
          <p className="mt-1.5 text-xs leading-snug text-[#7b869c]">The blueprint or sketch the organiser already has. The map is drafted from it.</p>
        </section>

        {/* 2. Photos: optional. */}
        <section>
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <span className={`${STEP} ${photos.length > 0 ? "bg-[#16a34a] text-white" : "bg-white/10 text-[#aab3c5]"}`}>{photos.length > 0 ? <Check className="size-3" /> : 2}</span>
            Photos of the site <span className="text-xs font-normal text-[#7b869c]">optional</span>
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2.5 text-[13px] text-[#aab3c5] transition hover:bg-white/10 hover:text-white">
            <Camera className="size-4 shrink-0" />
            <span className="truncate">{photos.length > 0 ? `${photos.length} photo${photos.length === 1 ? "" : "s"} added` : "Add photos, for example from a drone"}</span>
            <input type="file" accept="image/png,image/jpeg" multiple className="hidden" onChange={(e) => takePhotos(e.target.files)} />
          </label>
          {photos.length > 0 ? (
            <div className="mt-2 flex gap-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {photos.map((photo, n) => <img key={n} src={photo} alt="" className="h-12 w-16 rounded-md object-cover ring-1 ring-white/10" />)}
            </div>
          ) : null}
        </section>

        {/* 3. The event. */}
        <section className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <span className={`${STEP} bg-white/10 text-[#aab3c5]`}>3</span> The event
          </div>
          <input className={`${FIELD} select-text`} aria-label="Event name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <div>
            <label className={LABEL}>Expected people</label>
            <div className="flex items-center gap-3">
              <Users className="size-4 shrink-0 text-[#7b869c]" />
              <Num label="Expected people" min={500} max={500000} step={500} value={draft.people} onCommit={(n) => setDraft({ ...draft, people: n })} />
            </div>
            <input type="range" min={1000} max={200000} step={1000} value={Math.min(200000, draft.people)} onChange={(e) => setDraft({ ...draft, people: Number(e.target.value) })} className="mt-2 w-full accent-[#ff5a1f]" />
            {draft.places.length > 0 ? (
              <div className={`mt-1 text-xs ${holds < draft.people * 0.6 ? "text-[#f0b862]" : "text-[#7b869c]"}`}>The fields hold about {holds.toLocaleString("en-US")} people at 2 per m².</div>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={LABEL}>Plot width, m</label>
              <Num label="Plot width" min={200} max={3000} step={10} value={draft.width} onCommit={(n) => resize({ width: Math.round(n / 10) * 10 })} />
            </div>
            <div>
              <label className={LABEL}>Plot height, m</label>
              <Num label="Plot height" min={200} max={3000} step={10} value={draft.height} onCommit={(n) => resize({ height: Math.round(n / 10) * 10 })} />
            </div>
          </div>
          <textarea rows={2} placeholder="Anything the plan does not say (optional)" className={`${FIELD} select-text resize-none`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </section>

        {/* 4. The draft. */}
        <button onClick={askAI} disabled={busy !== null || !image} className="flex items-center justify-center gap-2 rounded-lg bg-[#ff5a1f] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(255,90,31,0.3)] transition hover:bg-[#ff6d38] disabled:bg-white/[0.07] disabled:text-[#7b869c] disabled:shadow-none">
          {busy === "draft" ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          {busy === "draft" ? "Reading the plan…" : draft.places.length > 0 ? "Draft it again" : "Draft the map with AI"}
        </button>
        {note ? <p className="text-[13px] leading-snug text-[#aab3c5]">{note}</p> : null}

        <div className="mt-auto space-y-2 border-t border-white/10 pt-4">
          <a href="/hub" className="flex items-center gap-2 text-sm text-[#7b869c] transition hover:text-white"><ArrowLeft className="size-4" /> Control room</a>
          {last && draft.places.length === 0 ? <button onClick={() => { setDraft(last); setNote("This is the event you built last time."); }} className="block text-left text-sm text-[#7b869c] underline-offset-4 transition hover:text-white hover:underline">Open the last built event</button> : null}
          {using === "custom" ? <button onClick={backToFestival} className="text-left text-sm text-[#7b869c] underline-offset-4 transition hover:text-white hover:underline">Switch the app back to the festival</button> : null}
        </div>
      </aside>

      {/* Middle: the plan. */}
      <main
        className="relative flex min-w-0 flex-1 items-center justify-center py-4"
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); takePlan(e.dataTransfer.files?.[0]); }}
      >
        <svg
          ref={svg}
          viewBox={`${vb.x} ${vb.y} ${vb.w} ${vbH}`}
          className="max-h-full max-w-full rounded-xl ring-1 ring-white/10"
          style={{ aspectRatio: `${draft.width} / ${draft.height}`, background: "#0b0f17", touchAction: "none", width: "100%", cursor: tool ? "crosshair" : view ? "grab" : undefined }}
          onPointerMove={move}
          onPointerUp={up}
          onPointerDown={downOnPlan}
        >
          <defs>
            <pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse">
              <path d="M50 0H0V50" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
            </pattern>
          </defs>
          {realMap ? (
            <g>
              <rect width={draft.width} height={draft.height} fill="#101a16" />
              {[0.14, 0.38, 0.63, 0.86].map((f) => <line key={`h${f}`} x1="0" y1={draft.height * f} x2={draft.width} y2={draft.height * (f + 0.05)} stroke="#2a3340" strokeWidth={draft.width / 90} />)}
              {[0.1, 0.33, 0.58, 0.82].map((f) => <line key={`v${f}`} x1={draft.width * f} y1="0" x2={draft.width * (f - 0.04)} y2={draft.height} stroke="#2a3340" strokeWidth={draft.width / 110} />)}
              <path d={`M0 ${draft.height * 0.06} C ${draft.width * 0.3} ${draft.height * 0.0}, ${draft.width * 0.6} ${draft.height * 0.12}, ${draft.width} ${draft.height * 0.05}`} fill="none" stroke="#1d4f7a" strokeWidth={draft.height / 14} opacity="0.8" />
              <rect x={draft.width * 0.02} y={draft.height * 0.7} width={draft.width * 0.12} height={draft.height * 0.2} rx="10" fill="#17402a" opacity="0.7" />
              <rect x={draft.width * 0.86} y={draft.height * 0.16} width={draft.width * 0.1} height={draft.height * 0.16} rx="10" fill="#17402a" opacity="0.7" />
            </g>
          ) : null}
          {image ? <image href={image} x="0" y="0" width={draft.width} height={draft.height} preserveAspectRatio="none" opacity={realMap ? 0.3 : draft.places.length > 0 ? 0.34 : 0.9} style={{ transition: "opacity 600ms" }} /> : null}
          {realMap ? null : <rect width={draft.width} height={draft.height} fill="url(#grid)" />}
          {busy === "draft" ? (
            <rect x="0" width={draft.width} height={draft.height * 0.06} fill="#ff5a1f" opacity="0.35">
              <animate attributeName="y" values={`${-draft.height * 0.06};${draft.height};${-draft.height * 0.06}`} dur="3.2s" repeatCount="indefinite" />
            </rect>
          ) : null}

          {/* What Sylo adds: the paths between the places and the poles. */}
          {built.site.paths.map((path) => {
            const a = centre(path.from);
            const b = centre(path.to);
            return <line key={`${path.from}>${path.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(255,255,255,0.16)" strokeWidth="3" strokeDasharray="2 9" strokeLinecap="round" />;
          })}
          {/* The ground as the routes and the crowd see it. */}
          {ground && built.site.walkable ? built.site.walkable.grid.flatMap((line, r) => {
            const runs: React.ReactNode[] = [];
            for (let c = 0; c < line.length; ) {
              let end = c;
              while (end < line.length && line[end] === line[c]) end += 1;
              const fill = line[c] === "#" ? "#ef4444" : line[c] === "e" ? "#fbbf24" : line[c] === "s" ? "#60a5fa" : "#22c55e";
              runs.push(<rect key={`${r}-${c}`} x={c * 10} y={r * 10} width={(end - c) * 10} height={10} fill={fill} opacity={line[c] === "." ? 0.1 : 0.34} style={{ pointerEvents: "none" }} />);
              c = end;
            }
            return runs;
          }) : null}
          {built.site.poles.map((pole) => <circle key={pole.id} cx={pole.x} cy={pole.y} r="3.2" fill="#0b0f17" stroke="#a3afc6" strokeWidth="1.4" />)}

          {draft.places.map((p, i) => {
            const look = LOOK[p.type] ?? LOOK.junction;
            const on = picked === i;
            const size = Math.max(9, Math.min(16, p.width / 9));
            return (
              <g key={i} style={{ cursor: tool ? "crosshair" : "grab" }} onPointerDown={(e) => down(e, i, "move")}>
                <rect x={p.x} y={p.y} width={p.width} height={p.height} rx="6" fill={look.fill} fillOpacity={on ? 0.42 : 0.24} stroke={on ? "#ffffff" : look.line} strokeWidth={on ? 2.5 : 1.5} style={{ transition: "fill-opacity 120ms, stroke 120ms" }} />
                <text x={p.x + p.width / 2} y={p.y + p.height / 2} textAnchor="middle" dominantBaseline="central" fontSize={size} fill="#e8ebf2" style={{ pointerEvents: "none", letterSpacing: "0.04em", textTransform: "uppercase" }}>
                  {p.name.length * size * 0.62 > p.width ? p.name.slice(0, Math.max(3, Math.floor(p.width / (size * 0.62)))) : p.name}
                </text>
                {on ? <rect x={p.x + p.width - 8 / zoom} y={p.y + p.height - 8 / zoom} width={16 / zoom} height={16 / zoom} rx={4 / zoom} fill="#ffffff" style={{ cursor: "nwse-resize" }} onPointerDown={(e) => down(e, i, "size")} /> : null}
              </g>
            );
          })}
        </svg>

        {!image && draft.places.length === 0 ? (
          <label className="absolute inset-0 grid cursor-pointer place-items-center">
            <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => takePlan(e.target.files?.[0])} />
            <div className={`max-w-sm rounded-2xl border border-dashed px-8 py-7 text-center transition ${over ? "border-[#ff5a1f] bg-[#ff5a1f]/10" : "border-white/15 hover:border-white/35 hover:bg-white/[0.03]"}`}>
              <FileUp className={`mx-auto mb-3 size-8 ${over ? "text-[#ff8a5c]" : "text-[#7b869c]"}`} />
              <div className="text-lg font-medium">{over ? "Drop the plan here" : "Start with the site plan"}</div>
              <p className="mt-1.5 text-sm leading-snug text-[#7b869c]">Click here or drop the blueprint the organiser already has. The AI reads it and drafts the map; you correct it; Sylo adds the paths, the poles and the teams.</p>
            </div>
          </label>
        ) : null}

        <div className={`absolute bottom-7 right-4 flex items-center gap-1 rounded-full p-1 ${GLASS}`}>
          <button title="Undo (Ctrl or Cmd + Z)" onClick={undo} className="grid size-8 place-items-center rounded-full text-[#aab3c5] transition hover:bg-white/10 hover:text-white"><Undo2 className="size-4" /></button>
          <span className="mx-0.5 h-4 w-px bg-white/10" />
          <button title="Zoom out" onClick={() => zoomBy(1 / 1.4)} className="grid size-8 place-items-center rounded-full text-[#aab3c5] transition hover:bg-white/10 hover:text-white"><Minus className="size-4" /></button>
          <span className="w-11 text-center font-mono text-xs text-[#aab3c5]">{Math.round(zoom * 100)}%</span>
          <button title="Zoom in" onClick={() => zoomBy(1.4)} className="grid size-8 place-items-center rounded-full text-[#aab3c5] transition hover:bg-white/10 hover:text-white"><Plus className="size-4" /></button>
          <button title="Whole plot" onClick={() => setView(null)} className="grid size-8 place-items-center rounded-full text-[#aab3c5] transition hover:bg-white/10 hover:text-white"><Maximize className="size-4" /></button>
        </div>

        {tool ? (
          <div className={`pointer-events-none absolute left-1/2 top-7 -translate-x-1/2 rounded-full px-4 py-1.5 text-[13px] text-white ring-1 ring-[#ff5a1f]/60 ${GLASS}`}>
            Drag on the plan to draw: <b>{LOOK[tool].name}</b> <span className="text-[#7b869c]">· Esc to cancel</span>
          </div>
        ) : null}

        <div className="absolute right-4 top-7 flex flex-col items-end gap-2">
          <button onClick={() => setGround((on) => !on)} className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] transition ${GLASS} ${ground ? "text-white ring-1 ring-[#22c55e]/60" : "text-[#aab3c5] hover:text-white"}`}>
            <Footprints className="size-3.5" /> Walkable ground
          </button>
          {ground ? (
            <div className={`flex flex-col gap-1 rounded-xl px-3.5 py-2.5 text-xs text-[#aab3c5] ${GLASS}`}>
              <span className="flex items-center gap-2"><i className="size-2.5 rounded-sm bg-[#22c55e]/50" /> Open to everyone</span>
              <span className="flex items-center gap-2"><i className="size-2.5 rounded-sm bg-[#fbbf24]" /> Emergency lane, kept clear</span>
              <span className="flex items-center gap-2"><i className="size-2.5 rounded-sm bg-[#60a5fa]" /> Staff only</span>
              <span className="flex items-center gap-2"><i className="size-2.5 rounded-sm bg-[#ef4444]" /> Nobody walks here</span>
            </div>
          ) : null}
          <button onClick={() => setRealMap((on) => !on)} className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] transition ${GLASS} ${realMap ? "text-white ring-1 ring-[#ff5a1f]/60" : "text-[#aab3c5] hover:text-white"}`}>
            <Globe className="size-3.5" /> On the real map <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[#f0b862]">concept</span>
          </button>
          {realMap ? (
            <p className={`max-w-[260px] rounded-xl px-3.5 py-2.5 text-xs leading-snug text-[#aab3c5] ${GLASS}`}>
              The idea, not built yet: the plan is pinned to its real place on a map such as Google Maps, so a phone&apos;s GPS position lands on the right spot of the plan. The backdrop here is a drawing, not a real map.
            </p>
          ) : null}
        </div>

        <div className={`pointer-events-none absolute bottom-7 left-1/2 flex -translate-x-1/2 items-center gap-5 rounded-full px-5 py-2 text-[13px] text-[#aab3c5] ${GLASS}`}>
          <span><b className="font-mono text-white">{draft.places.length}</b> places</span>
          <span><b className="font-mono text-white">{built.site.paths.length}</b> paths</span>
          <span><b className="font-mono text-white">{built.site.poles.length}</b> Sylo poles</span>
          <span><b className="font-mono text-white">{built.teams.length}</b> teams</span>
          <span className="text-[#7b869c]">added by Sylo as you draw</span>
        </div>
      </main>

      {/* Right: the chosen place, the palette, and the way out. */}
      <aside className={`m-4 flex w-[300px] shrink-0 flex-col gap-4 overflow-y-auto rounded-2xl p-5 [scrollbar-width:none] ${GLASS}`}>
        <div>
          <div className={LABEL}>Draw a place</div>
          <p className="mb-2 text-xs leading-snug text-[#7b869c]">Pick a type, then drag on the plan where it goes.</p>
          <div className="grid grid-cols-2 gap-1.5">
            {BUILDER_TYPES.map((type) => (
              <button key={type} title="Click, then drag on the plan. Double-click to drop one in the middle." onClick={() => setTool(tool === type ? null : type)} onDoubleClick={() => { setTool(null); add(type); }} className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[13px] transition ${tool === type ? "border-[#ff5a1f] bg-[#ff5a1f]/15 text-white" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.09]"}`}>
                <span className="size-2.5 shrink-0 rounded-sm" style={{ background: LOOK[type].fill }} />
                <span className="truncate">{LOOK[type].name}</span>
                <Plus className="ml-auto size-3.5 shrink-0 text-[#7b869c]" />
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className={LABEL}>Your own place</div>
          <div className="space-y-1.5">
            <input className={`${FIELD} select-text`} placeholder="Name, for example Camping or VIP" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
            <div className="flex gap-1.5">
              <select className={FIELD} aria-label="Behaves like" value={custom.type} onChange={(e) => setCustom({ ...custom, type: e.target.value as PlaceType })}>
                {BUILDER_TYPES.map((type) => <option key={type} value={type} className="bg-[#10141d]">Behaves like: {LOOK[type].name}</option>)}
              </select>
              <button disabled={!custom.name.trim()} onClick={() => { add(custom.type, custom.name); setCustom({ ...custom, name: "" }); }} className="shrink-0 rounded-lg bg-white/[0.08] px-3 text-sm ring-1 ring-white/15 transition hover:bg-white/[0.14] disabled:opacity-40">Add</button>
            </div>
            <button onClick={() => add("backstage", `No-go area ${draft.places.filter((p) => p.name.startsWith("No-go area")).length + 1}`)} className="flex w-full items-center gap-2 rounded-lg border border-dashed border-white/15 px-2.5 py-2 text-left text-[13px] text-[#aab3c5] transition hover:border-white/35 hover:text-white">
              <span className="size-2.5 shrink-0 rounded-sm bg-[#0b0f17] ring-1 ring-white/40" /> No-go area: a lake, a building, a fenced zone <Plus className="ml-auto size-3.5 shrink-0" />
            </button>
          </div>
          <p className="mt-2 text-xs leading-snug text-[#7b869c]">Everything inside the plot is walkable, except stages, backstage, the control room and no-go areas. Draw an <b className="text-[#fbbf24]">emergency lane</b> where teams must always get through: routes prefer it. Turn on “Walkable ground” above the plan to see the result.</p>
        </div>

        <div className="border-t border-white/10 pt-4">
          <div className={LABEL}>Selected place</div>
          {selected && picked !== null ? (
            <div className="space-y-3">
              <input className={`${FIELD} select-text`} value={selected.name} onChange={(e) => change(picked, { name: e.target.value })} />
              <select className={FIELD} value={selected.type} onChange={(e) => change(picked, { type: e.target.value as PlaceType })}>
                {BUILDER_TYPES.map((type) => <option key={type} value={type} className="bg-[#10141d]">{LOOK[type].name}</option>)}
              </select>
              <div className="grid grid-cols-4 gap-1.5">
                {(["x", "y", "width", "height"] as const).map((k) => (
                  <label key={k} className="text-[10px] uppercase tracking-wider text-[#7b869c]">
                    {k === "width" ? "wide" : k === "height" ? "tall" : k}
                    <Num label={k} min={10} max={3000} step={5} value={selected[k]} onCommit={(n) => { remember(); change(picked, { [k]: Math.round(n / 5) * 5 }); }} />
                  </label>
                ))}
              </div>
              <div className="flex items-center justify-between text-xs text-[#7b869c]">
                <span className="font-mono">{selected.width} × {selected.height} m</span>
                <button onClick={() => remove(picked)} className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[#f97066] transition hover:bg-[#d92d20]/15"><Trash2 className="size-3.5" /> Remove</button>
              </div>
            </div>
          ) : (
            <p className="text-[13px] leading-snug text-[#7b869c]">Click a box to rename it. Drag it to move it, or use the arrow keys. Drag its white corner to resize it. Scroll to zoom.</p>
          )}
        </div>

        <div className="mt-auto space-y-3 border-t border-white/10 pt-4">
          {draft.places.length === 0 ? (
            <p className="text-[13px] leading-snug text-[#7b869c]">The map appears here after the draft. You can also add places by hand.</p>
          ) : problems.length > 0 ? (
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
