"use client";

// The control page for the simulated crowd (Rotar). Plain on purpose: buttons
// that send POST /api/sim, and a rough view of the crowd to check them by.
// The real map drawing is Cretzu's and lives in components/.

import { useEffect, useState } from "react";
import type { Site, State } from "@/lib/shapes";

const LEVEL_FILL = ["", "#e8f5e9", "#fff9c4", "#ffcc80", "#ff8a65", "#e53935"];

export default function Control() {
  const [site, setSite] = useState<Site | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [place, setPlace] = useState("");
  const [said, setSaid] = useState("");

  useEffect(() => {
    fetch("/api/site").then((r) => r.json()).then(setSite);
    const load = () => fetch("/api/state").then((r) => r.json()).then(setState).catch(() => {});
    load();
    const timer = setInterval(load, 1000);
    return () => clearInterval(timer);
  }, []);

  async function send(body: object) {
    const r = await fetch("/api/sim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const answer = await r.json();
    setSaid(r.ok ? `Done: ${JSON.stringify(body)}` : `Refused: ${answer.error}`);
  }

  if (!site) return <main className="p-6">Loading the site…</main>;

  const stages = site.places.filter((p) => p.type === "stage");
  const chosen = place || site.places[0].id;
  const button = "rounded border px-3 py-1";

  return (
    <main className="mx-auto max-w-4xl p-6">
      <h1 className="text-xl font-semibold">Crowd control</h1>
      <p className="mt-1 text-sm">The crowd is simulated. Each dot is {state?.people_per_dot ?? 100} people.</p>

      <section className="mt-4 flex flex-col gap-2">
        {stages.map((stage) => (
          <div key={stage.id} className="flex flex-wrap items-center gap-2">
            <span className="w-40 font-medium">{stage.name}</span>
            <button className={button} onClick={() => send({ action: "set_starts", stage: stage.id })}>
              Set starts
            </button>
            <button className={button} onClick={() => send({ action: "set_ends", stage: stage.id })}>
              Set ends
            </button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <select className="w-40 rounded border px-2 py-1" value={chosen} onChange={(e) => setPlace(e.target.value)}>
            {site.places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button className={button} onClick={() => send({ action: "surge", place: chosen })}>
            Surge here
          </button>
          <button className={button} onClick={() => send({ action: "caller_zone", place: chosen })}>
            Put demo callers here
          </button>
        </div>
        <div>
          <button className={button} onClick={() => send({ action: "reset" })}>
            Reset everything
          </button>
        </div>
        <p className="min-h-6 text-sm">{said}</p>
      </section>

      <svg
        viewBox={`0 0 ${site.width} ${site.height}`}
        className="mt-2 w-full border"
        style={{ background: "#fafafa" }}
      >
        {site.paths.map((path, i) => {
          const a = site.places.find((p) => p.id === path.from)!;
          const b = site.places.find((p) => p.id === path.to)!;
          return (
            <line
              key={i}
              x1={a.x + a.width / 2}
              y1={a.y + a.height / 2}
              x2={b.x + b.width / 2}
              y2={b.y + b.height / 2}
              stroke={path.use === "service" ? "#9e9e9e" : path.use === "emergency" ? "#1e88e5" : "#bdbdbd"}
              strokeWidth={site.width / 400}
              strokeDasharray={path.use === "service" ? `${site.width / 150}` : undefined}
            />
          );
        })}
        {site.places.map((p) => (
          <g key={p.id}>
            <rect
              x={p.x}
              y={p.y}
              width={p.width}
              height={p.height}
              fill={LEVEL_FILL[state?.level[p.id] ?? 1]}
              stroke="#616161"
              strokeWidth={site.width / 800}
            />
            <text x={p.x + 2} y={p.y + site.width / 60} fontSize={site.width / 70} fill="#212121">
              {p.name} · {state?.level[p.id] ?? 1}
            </text>
          </g>
        ))}
        {state?.dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={site.width / 500} fill="#263238" opacity={0.7} />
        ))}
        {state?.teams.map((t) => (
          <circle key={t.id} cx={t.x} cy={t.y} r={site.width / 130} fill={t.status === "free" ? "#00897b" : "#6a1b9a"} />
        ))}
        {state?.cases
          .filter((c) => c.status !== "closed")
          .map((c) => (
            <circle key={c.id} cx={c.x} cy={c.y} r={site.width / 110} fill={c.colour} stroke="#000" strokeWidth={site.width / 600} />
          ))}
      </svg>
      <p className="mt-2 text-sm">
        On site: {state?.dots.length ?? 0} dots. Warnings:{" "}
        {state?.warnings.length ? state.warnings.map((w) => `${w.place} (level ${w.level}, ${w.reports} reports)`).join("; ") : "none"}.
        Blue lines are emergency lanes, dashed lines are service roads. Teal is a free team, purple a busy one.
      </p>
    </main>
  );
}
