"use client";

// The admin page ("Sylo Control"): what the organisers see. The incidents on
// the left, the live map in the middle, warnings and teams on the right.
// Light on purpose: it goes on a projector.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { MapPinPlus, QrCode, RotateCcw, TriangleAlert, UsersRound, X } from "lucide-react";
import { toast } from "sonner";
import type { Case, CaseKind, Route, State, Team, TeamKind } from "@/lib/shapes";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { SiteMap, type SiteWithGround } from "@/components/map/SiteMap";
import { usePoll } from "@/components/usePoll";
import { assignCase, getSite, openCase, setStatus, sim } from "@/components/api";
import { placeAt } from "@/components/steps";
import { ago, COLOUR_HEX, KIND, minutesText, STATUS, TEAM, URGENCY } from "@/components/labels";

/** How many dots the admin map draws for each dot the backend sends: 1,500 × 67 is about 100,000 on screen. */
const DOTS_PER = 67;

const TEAM_KINDS: TeamKind[] = ["medic", "security", "steward"];

export default function Hub() {
  const [site, setSite] = useState<SiteWithGround | null>(null);
  const { data: state, error } = usePoll<State>("/api/state");
  const [picked, setPicked] = useState<string | null>(null);
  const [code, setCode] = useState<{ title: string; path: string } | null>(null);

  useEffect(() => {
    getSite().then(setSite).catch(() => {});
  }, []);

  const placeName = useMemo(() => {
    const names = new Map((site?.places ?? []).map((p) => [p.id, p.name]));
    return (id: string) => names.get(id) ?? id;
  }, [site]);

  const live = useMemo(
    () =>
      (state?.cases ?? [])
        .filter((c) => c.status !== "closed" && c.kind !== "tight")
        .sort((a, b) => a.urgency - b.urgency || a.opened_at.localeCompare(b.opened_at)),
    [state],
  );
  // "Too tight" reports are not calls for a team. A hundred taps from one zone
  // are one line with a count, so they can never bury a real call.
  const tight = useMemo(() => {
    const byPlace = new Map<string, Case[]>();
    for (const c of state?.cases ?? []) {
      if (c.kind !== "tight" || c.status === "closed") continue;
      byPlace.set(c.place, [...(byPlace.get(c.place) ?? []), c]);
    }
    return [...byPlace.entries()]
      .map(([place, reports]) => ({ place, reports, first: reports.map((r) => r.opened_at).sort()[0] }))
      .sort((a, b) => b.reports.length - a.reports.length);
  }, [state]);
  const closed = (state?.cases ?? []).filter((c) => c.status === "closed" && c.kind !== "tight");
  const pickedCase = live.find((c) => c.id === picked) ?? null;
  const routed = pickedCase && pickedCase.team ? pickedCase.id : null;
  // The route of every case with a team on the way, asked again each second.
  const onTheWay = live.filter((c) => c.status === "assigned").map((c) => c.id).join(",");
  const [routes, setRoutes] = useState<Route[]>([]);
  useEffect(() => {
    let alive = true;
    const ids = onTheWay ? onTheWay.split(",") : [];
    const load = async () => {
      const got = await Promise.all(
        ids.map((id) => fetch(`/api/cases/${id}/route`, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<Route>) : null)).catch(() => null)),
      );
      if (alive) setRoutes(got.filter((r): r is Route => r !== null));
    };
    load();
    const timer = setInterval(load, 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [onTheWay]);
  const route = routes.find((r) => r.case === routed) ?? null;

  // Test tools: start or end a set, pack a zone by tapping it on the map, reset.
  const [packing, setPacking] = useState(false);
  const stages = (site?.places ?? []).filter((p) => p.type === "stage");
  const [stage, setStage] = useState("");
  const theStage = stage || stages[0]?.id || "";

  async function simulate(body: Parameters<typeof sim>[0], said: string) {
    const answer = await sim(body);
    if (answer.ok) toast.success(said);
    else toast.error(answer.error);
  }

  // A test call placed by hand: pick the kind, then tap the map where the participant stands.
  // It is a normal call from then on: a card on the left, where a team is sent.
  const [testKind, setTestKind] = useState<CaseKind | null>(null);
  async function testCallAt(p: { x: number; y: number }) {
    if (!testKind) return;
    // Each test call is its own made-up phone, so several can be open at once.
    const answer = await openCase(testKind, `test-${Date.now().toString(36)}`, p);
    if (answer.ok) {
      toast.success(`Test call placed: ${KIND[testKind].short}. Send a team from its card.`);
      setPicked(answer.data.id);
      setTestKind(null);
    } else toast.error(answer.error);
  }

  function packAt(p: { x: number; y: number }) {
    if (!site) return;
    const place = placeAt(site, p);
    if (!place) return toast.error("Tap a zone on the map.");
    simulate({ action: "surge", place: place.id }, `Packing ${place.name}`);
  }

  const teams = state?.teams ?? [];
  const teamName = (id: string | null) => teams.find((t) => t.id === id)?.name ?? id ?? "";

  async function assign(c: Case, team: string) {
    const answer = await assignCase(c.id, team);
    if (answer.ok) toast.success(`${teamName(team)} sent to ${placeName(c.place)}`);
    else toast.error(answer.error);
  }

  async function closeReports(place: string, reports: Case[]) {
    const answers = await Promise.all(reports.map((r) => setStatus(r.id, "closed")));
    const failed = answers.find((a) => !a.ok);
    if (failed && !failed.ok) toast.error(failed.error);
    else toast.success(`${reports.length} report${reports.length === 1 ? "" : "s"} from ${placeName(place)} cleared`);
  }

  async function close(c: Case) {
    const answer = await setStatus(c.id, "closed");
    if (answer.ok) toast.success("Report closed");
    else toast.error(answer.error);
  }

  return (
    <div className="flex h-screen flex-col bg-[#f5f6f8] text-[#171b26]">
      <Toaster position="top-center" richColors />

      <header className="flex items-center gap-6 border-b border-[#dde2ea] bg-white px-5 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-[#e23d14] text-lg font-bold text-white">S</span>
          <div className="leading-tight">
            <div className="font-semibold">Sylo Control</div>
            <div className="text-xs text-[#4d5b6e]">Festival help line · simulated crowd</div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-5 text-sm tabular-nums">
          <Count label="Open calls" value={live.filter((c) => c.status === "open").length} hot />
          <Count label="On the way" value={live.filter((c) => c.status === "assigned").length} />
          {TEAM_KINDS.map((k) => (
            <Count key={k} label={`${TEAM[k].plural} free`} value={teams.filter((t) => t.kind === k && t.status === "free").length} />
          ))}
          <Count label="Warnings" value={state?.warnings.length ?? 0} hot />
          <span className="font-mono text-base">{state ? new Date(state.now).toLocaleTimeString("en-GB") : "--:--:--"}</span>
          <Button variant="outline" size="sm" onClick={() => setCode({ title: "Participant page (test: pick your spot)", path: "/?test" })}>
            <QrCode /> Participant code
          </Button>
        </div>
      </header>

      {error && !state ? <div className="bg-[#fde8e8] px-5 py-2 text-sm text-[#b91c1c]">{error}</div> : null}

      <div className="flex min-h-0 flex-1">
        {/* Incidents */}
        <aside className="flex w-[360px] shrink-0 flex-col border-r border-[#dde2ea] bg-white">
          <h2 className="border-b border-[#edf0f4] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[#4d5b6e]">
            Calls · {live.length}
          </h2>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            {live.length === 0 && tight.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#dde2ea] px-4 py-6 text-sm text-[#4d5b6e]">No open calls.</p>
            ) : null}
            {live.map((c) => (
              <CaseCard
                key={c.id}
                c={c}
                now={state!.now}
                place={placeName(c.place)}
                teams={teams}
                picked={picked === c.id}
                onPick={() => setPicked(picked === c.id ? null : c.id)}
                onAssign={(team) => assign(c, team)}
                onClose={() => close(c)}
                liveMinutes={routes.find((r) => r.case === c.id)?.minutes ?? null}
              />
            ))}
            {tight.length > 0 ? (
              <div className="pt-2">
                <div className="px-1 pb-1 text-xs font-semibold uppercase tracking-wide text-[#4d5b6e]">&quot;Too tight&quot; reports, by zone</div>
                <div className="space-y-1.5">
                  {tight.map((g) => (
                    <div key={g.place} className="flex items-center gap-2.5 rounded-lg border border-[#dde2ea] bg-white px-3 py-2">
                      <span className={`grid h-8 min-w-8 place-items-center rounded-full px-1.5 text-sm font-bold tabular-nums ${g.reports.length >= 3 ? "bg-[#b91c1c] text-white" : "bg-[#edf0f4] text-[#171b26]"}`}>
                        {g.reports.length}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{placeName(g.place)}</div>
                        <div className="text-xs text-[#4d5b6e]">
                          Crowd level {state?.level[g.place] ?? 1} · first {ago(g.first, state!.now)}
                        </div>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => closeReports(g.place, g.reports)}>Clear</Button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {closed.length > 0 ? (
              <div className="pt-2">
                <div className="px-1 pb-1 text-xs font-semibold uppercase tracking-wide text-[#4d5b6e]">Closed in the last 10 minutes</div>
                {closed.map((c) => (
                  <div key={c.id} className="flex items-center justify-between rounded-md px-2 py-1 text-sm text-[#4d5b6e]">
                    <span>{KIND[c.kind].short} · {placeName(c.place)}</span>
                    <span className="font-mono text-xs">{c.id}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </aside>

        {/* Map */}
        <main className="relative min-w-0 flex-1 bg-[#e3e6ec]">
          {site ? (
            <SiteMap site={site} state={state} routes={routes} selectedCase={picked} onSelectCase={packing || testKind ? undefined : (id) => setPicked(picked === id ? null : id)} onPickPoint={testKind ? testCallAt : packing ? packAt : undefined} dotsPer={DOTS_PER} className="h-full w-full" />
          ) : (
            <div className="grid h-full place-items-center text-[#4d5b6e]">Loading the site…</div>
          )}
          <Legend perDot={(state?.people_per_dot ?? 100) / DOTS_PER} />
          <div className="absolute right-4 top-4 flex max-w-[calc(100%-2rem)] flex-wrap items-center justify-end gap-2 rounded-lg border border-[#dde2ea] bg-white/95 px-2.5 py-1.5 text-sm">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#4d5b6e]">Simulation</span>
            <select value={theStage} onChange={(e) => setStage(e.target.value)} className="h-7 rounded-md border border-[#dde2ea] bg-white px-1.5" aria-label="Stage">
              {stages.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <Button size="sm" variant="outline" onClick={() => simulate({ action: "set_starts", stage: theStage }, "The set starts")}>Set starts</Button>
            <Button size="sm" variant="outline" onClick={() => simulate({ action: "set_ends", stage: theStage }, "The set ends")}>Set ends</Button>
            <select value={testKind ?? ""} onChange={(e) => { setTestKind((e.target.value || null) as CaseKind | null); setPacking(false); }}
              className={`h-7 rounded-md border px-1.5 ${testKind ? "border-[#e23d14] bg-[#e23d14] text-white" : "border-[#dde2ea] bg-white"}`} aria-label="Place a test call">
              <option value="">{testKind ? "Cancel the test call" : "Test call…"}</option>
              <option value="collapsed">Medical: collapsed</option>
              <option value="hurt">Medical: hurt or sick</option>
              <option value="unsafe">Security: feels unsafe</option>
              <option value="lost">Steward: lost someone</option>
            </select>
            {testKind ? <span className="flex items-center gap-1 font-medium text-[#e23d14]"><MapPinPlus className="size-4" /> Tap the map where the participant is</span> : null}
            <Button size="sm" variant={packing ? "default" : "outline"} onClick={() => { setPacking(!packing); setTestKind(null); }}>
              <UsersRound /> {packing ? "Tap a zone to pack it" : "Pack a zone"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => simulate({ action: "reset" }, "Everything is reset")} aria-label="Reset everything">
              <RotateCcw />
            </Button>
          </div>
          {route && pickedCase ? (
            <div className="absolute left-4 top-16 max-w-sm rounded-lg border border-[#dde2ea] bg-white px-3.5 py-2.5 text-sm">
              <div className="font-semibold">{teamName(route.team)} → {placeName(route.zone)}</div>
              <div className="text-[#4d5b6e]">{minutesText(route.minutes)} · enter from {placeName(route.entry)}</div>
              {route.changed_because ? <div className="mt-1 font-medium text-[#9a5b00]">{route.changed_because}</div> : null}
            </div>
          ) : null}
        </main>

        {/* Site */}
        <aside className="flex w-[280px] shrink-0 flex-col border-l border-[#dde2ea] bg-white">
          <h2 className="border-b border-[#edf0f4] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[#4d5b6e]">Crowd warnings</h2>
          <div className="space-y-1.5 p-3">
            {(state?.warnings ?? []).length === 0 ? <p className="text-sm text-[#4d5b6e]">None.</p> : null}
            {state?.warnings.map((w) => (
              <div key={w.place} className="flex items-start gap-2 rounded-md border border-[#f3b4b4] bg-[#fde8e8] px-2.5 py-1.5 text-sm">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#b91c1c]" />
                <div>
                  <div className="font-medium">{placeName(w.place)}</div>
                  <div className="text-xs text-[#7f1d1d]">
                    {w.level >= 5 ? "Packed" : `Level ${w.level}`}
                    {w.reports > 0 ? ` · ${w.reports} "too tight" report${w.reports === 1 ? "" : "s"}` : ""}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <h2 className="border-y border-[#edf0f4] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[#4d5b6e]">Teams</h2>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {TEAM_KINDS.map((k) => {
              const list = teams.filter((t) => t.kind === k);
              if (list.length === 0) return null;
              return (
                <div key={k} className="mb-3">
                  <div className="mb-1 text-xs font-semibold" style={{ color: TEAM[k].hex }}>{TEAM[k].plural}</div>
                  {list.map((t) => (
                    <div key={t.id} className="flex items-center gap-2 py-0.5 text-sm">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: t.status === "free" ? "#1c7a46" : "#9a5b00" }} />
                      <Link href={`/team/${t.id}`} target="_blank" className="min-w-0 flex-1 truncate hover:underline">{t.name}</Link>
                      <span className="text-xs text-[#4d5b6e]">{t.status === "free" ? "free" : t.case}</span>
                      <button className="text-[#4d5b6e] hover:text-[#171b26]" aria-label={`Show the code for ${t.name}`} onClick={() => setCode({ title: t.name, path: `/team/${t.id}` })}>
                        <QrCode className="size-4" />
                      </button>
                    </div>
                  ))}
                </div>
              );
            })}
            <Link href="/team" target="_blank" className="text-sm text-[#4d5b6e] underline">All responder pages</Link>
          </div>
        </aside>
      </div>

      {code ? <CodeSheet title={code.title} path={code.path} onClose={() => setCode(null)} /> : null}
    </div>
  );
}

function Count({ label, value, hot }: { label: string; value: number; hot?: boolean }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className={`text-lg font-semibold ${hot && value > 0 ? "text-[#b91c1c]" : ""}`}>{value}</span>
      <span className="text-xs text-[#4d5b6e]">{label}</span>
    </span>
  );
}

function CaseCard({ c, now, place, teams, picked, onPick, onAssign, onClose, liveMinutes }: {
  c: Case; now: string; place: string; teams: Team[]; picked: boolean; liveMinutes: number | null;
  onPick: () => void; onAssign: (team: string) => void; onClose: () => void;
}) {
  const kind = KIND[c.kind];
  const free = teams.filter((t) => t.kind === c.team_kind && t.status === "free");
  const suggested = teams.find((t) => t.id === c.suggested_team);
  const [other, setOther] = useState("");
  const team = teams.find((t) => t.id === c.team);

  return (
    <div
      onClick={onPick}
      className={`cursor-pointer rounded-lg border bg-white p-3 ${picked ? "border-[#171b26] ring-1 ring-[#171b26]" : "border-[#dde2ea] hover:border-[#b7c0cf]"}`}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-white" style={{ background: COLOUR_HEX[c.colour] }}>
          <kind.Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold leading-tight">{kind.short}</div>
          <div className="truncate text-sm text-[#4d5b6e]">{place}</div>
        </div>
        <div className="text-right text-xs text-[#4d5b6e]">
          <div className={c.urgency === 1 ? "font-semibold text-[#b91c1c]" : ""}>{URGENCY[c.urgency]}</div>
          <div>{ago(c.opened_at, now)}</div>
        </div>
      </div>
      {c.note ? <p className="mt-2 rounded bg-[#f5f6f8] px-2 py-1 text-sm">{c.note}</p> : null}

      <div className="mt-2.5 text-sm" onClick={(e) => e.stopPropagation()}>
        {c.status === "open" && c.team_kind ? (
          <>
            <div className="mb-1.5 text-[#4d5b6e]">
              {suggested ? <>Waiting for <b className="text-[#171b26]">{suggested.name}</b> to take it</> : `No free ${TEAM[c.team_kind].label.toLowerCase()} team`}
            </div>
            <div className="flex items-center gap-2">
              {suggested ? (
                <Button size="sm" className="bg-[#e23d14] text-white hover:bg-[#c93410]" onClick={() => onAssign(suggested.id)}>
                  Send {suggested.name}
                </Button>
              ) : null}
              {free.length > 1 ? (
                <>
                  <select className="h-7 min-w-0 flex-1 rounded-md border border-[#dde2ea] bg-white px-1.5 text-sm" value={other} onChange={(e) => setOther(e.target.value)} aria-label="Pick another team">
                    <option value="">Another team…</option>
                    {free.filter((t) => t.id !== c.suggested_team).map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  {other ? <Button size="sm" variant="outline" onClick={() => onAssign(other)}>Send</Button> : null}
                </>
              ) : null}
            </div>
          </>
        ) : null}
        {c.status === "open" && !c.team_kind ? (
          <div className="flex items-center justify-between">
            <span className="text-[#4d5b6e]">For the control room</span>
            <Button size="sm" variant="outline" onClick={onClose}>Close</Button>
          </div>
        ) : null}
        {c.status !== "open" ? (
          <div className="flex items-center justify-between">
            <span><b>{team?.name ?? c.team}</b> · {STATUS[c.status]}</span>
            {c.status === "assigned" ? <span className="font-semibold tabular-nums">{minutesText(liveMinutes ?? c.minutes)}</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Legend({ perDot }: { perDot: number }) {
  const heat = ["#cfe8c9", "#fde272", "#fda94f", "#f4622a", "#c81e1e"];
  return (
    <div className="absolute bottom-4 left-4 flex items-center gap-3 rounded-lg border border-[#dde2ea] bg-white/95 px-3 py-1.5 text-xs text-[#4d5b6e]">
      <span className="flex items-center gap-1">
        Calm
        {heat.map((h, i) => <span key={i} className="inline-block h-3 w-4" style={{ background: h }} />)}
        packed
      </span>
      <span className="flex items-center gap-1"><span className="inline-block h-3 w-4 rounded-sm bg-[#cdd5e3]" /> Staff only</span>
      <span className="flex items-center gap-1"><span className="inline-block h-3 w-4 rounded-sm bg-[#ffdcae]" /> Emergency lane</span>
      <span className="flex items-center gap-1"><span className="inline-block size-2.5 rounded-full border-2 border-[#6b778c] bg-white" /> Sylo pole</span>
      <span>{perDot >= 3 ? `Each dot: ${Math.round(perDot)} people` : "About 100,000 dots"}</span>
    </div>
  );
}

/** A code to scan, for opening a page on a phone. */
function CodeSheet({ title, path, onClose }: { title: string; path: string; onClose: () => void }) {
  const url = typeof window === "undefined" ? path : `${window.location.origin}${path}`;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40" onClick={onClose}>
      <div className="rounded-xl bg-white p-6 text-center" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between gap-8">
          <span className="text-lg font-semibold">{title}</span>
          <button onClick={onClose} aria-label="Close"><X className="size-5" /></button>
        </div>
        <QRCodeSVG value={url} size={260} marginSize={2} />
        <div className="mt-3 font-mono text-xs text-[#4d5b6e]">{url}</div>
      </div>
    </div>
  );
}
