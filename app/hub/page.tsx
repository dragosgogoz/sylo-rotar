"use client";

// The admin page ("Sylo Control"): what the organisers see. A dark command
// centre: the live map fills the screen; the calls float over its left edge,
// warnings and teams over its right. The test tools sit in a panel that opens
// from the header.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { ChevronDown, ChevronLeft, ChevronRight, MapPinPlus, QrCode, RotateCcw, SlidersHorizontal, TriangleAlert, UsersRound, X } from "lucide-react";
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
  // What is folded away: the two side panels, the full team list, the test tools.
  const [callsOpen, setCallsOpen] = useState(true);
  const [siteOpen, setSiteOpen] = useState(true);
  const [allTeams, setAllTeams] = useState(false);
  const [tools, setTools] = useState(false);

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

  const busy = teams.filter((t) => t.status !== "free");
  const caseOf = (id: string | null) => (state?.cases ?? []).find((c) => c.id === id) ?? null;
  const toolsOn = tools || packing || testKind !== null;

  return (
    <div
      className="dark relative h-screen overflow-hidden bg-[#0b0e14] text-[#e8ebf2]"
      style={{ "--lp": "clamp(280px, 25vw, 372px)", "--rp": "clamp(236px, 20vw, 304px)" } as React.CSSProperties}
    >
      <Toaster position="top-center" richColors theme="dark" offset={68} />

      {/* The map: the whole screen under the header. It keeps clear of an open side panel. */}
      <main
        className="absolute bottom-0 top-14 transition-[left,right] duration-200"
        style={{ left: callsOpen ? "calc(var(--lp) + 20px)" : 0, right: siteOpen ? "calc(var(--rp) + 20px)" : 0 }}
      >
        {site ? (
          <SiteMap site={site} state={state} routes={routes} selectedCase={picked} theme="dark"
            onSelectCase={packing || testKind ? undefined : (id) => setPicked(picked === id ? null : id)}
            onPickPoint={testKind ? testCallAt : packing ? packAt : undefined} dotsPer={DOTS_PER} className="h-full w-full" />
        ) : (
          <div className="grid h-full place-items-center text-[#aab3c5]">Loading the site…</div>
        )}
        <Legend perDot={(state?.people_per_dot ?? 100) / DOTS_PER} />

        {route && pickedCase ? (
          <div className={`absolute max-w-sm rounded-xl border border-white/10 bg-[#141925]/95 px-3.5 py-2.5 text-sm shadow-lg shadow-black/40 ${callsOpen ? "left-3" : "left-36"} ${toolsOn ? "top-[4.5rem]" : "top-3"}`}>
            <div className="font-semibold">{teamName(route.team)} → {placeName(route.zone)}</div>
            <div className="text-[#aab3c5]">{minutesText(route.minutes)} · enter from {placeName(route.entry)}</div>
            {route.changed_because ? <div className="mt-1 font-medium text-[#ffb020]">{route.changed_because}</div> : null}
          </div>
        ) : null}

        {/* Test tools: folded away until asked for. They stay open while one of them waits for a tap on the map. */}
        {toolsOn ? (
          <div className="absolute left-1/2 top-3 z-10 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#141925]/95 px-3 py-2 text-sm shadow-lg shadow-black/40">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#ffb020]">Simulation</span>
            <select value={theStage} onChange={(e) => setStage(e.target.value)} className={FIELD} aria-label="Stage">
              {stages.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <Button size="sm" variant="outline" onClick={() => simulate({ action: "set_starts", stage: theStage }, "The set starts")}>Set starts</Button>
            <Button size="sm" variant="outline" onClick={() => simulate({ action: "set_ends", stage: theStage }, "The set ends")}>Set ends</Button>
            <span className="h-5 w-px bg-white/10" />
            <select value={testKind ?? ""} onChange={(e) => { setTestKind((e.target.value || null) as CaseKind | null); setPacking(false); }}
              className={testKind ? "h-7 rounded-md border border-[#e23d14] bg-[#e23d14] px-1.5 text-white" : FIELD} aria-label="Place a test call">
              <option value="">{testKind ? "Cancel the test call" : "Test call…"}</option>
              <option value="collapsed">Medical: collapsed</option>
              <option value="hurt">Medical: hurt or sick</option>
              <option value="unsafe">Security: feels unsafe</option>
              <option value="lost">Steward: lost someone</option>
            </select>
            <Button size="sm" variant={packing ? "default" : "outline"} onClick={() => { setPacking(!packing); setTestKind(null); }}>
              <UsersRound /> {packing ? "Tap a zone to pack it" : "Pack a zone"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => simulate({ action: "reset" }, "Everything is reset")} aria-label="Reset everything">
              <RotateCcw />
            </Button>
            <button className="grid size-7 place-items-center rounded-md text-[#aab3c5] hover:bg-white/10 hover:text-white" aria-label="Close the simulation tools"
              onClick={() => { setTools(false); setPacking(false); setTestKind(null); }}>
              <X className="size-4" />
            </button>
            {testKind ? (
              <span className="flex basis-full items-center justify-center gap-1 font-medium text-[#ff9b7d]"><MapPinPlus className="size-4" /> Tap the map where the participant is</span>
            ) : null}
          </div>
        ) : null}
      </main>

      {/* Header */}
      <header className="absolute inset-x-0 top-0 z-20 flex h-14 items-center gap-4 border-b border-white/10 bg-[#0b0e14]/90 px-4 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-[#e23d14] text-lg font-bold text-white">S</span>
          <div className="leading-tight">
            <div className="whitespace-nowrap font-semibold tracking-tight">Sylo Control</div>
            <div className="hidden whitespace-nowrap text-xs text-[#aab3c5] lg:block">Festival safety operations</div>
          </div>
          <span className="ml-1 flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#16c253]/40 bg-[#16c253]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#5ee08f]">
            <span className={`size-1.5 rounded-full ${error ? "bg-[#ff8f8f]" : "animate-pulse bg-[#16c253]"}`} /> Live
          </span>
          <span className="whitespace-nowrap rounded-full border border-[#ffb020]/40 bg-[#ffb020]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#ffb020]">Simulated crowd</span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-4 tabular-nums 2xl:gap-6">
          <Count label="Open calls" value={live.filter((c) => c.status === "open").length} hot />
          <Count label="On the way" value={live.filter((c) => c.status === "assigned").length} />
          <span className="h-7 w-px bg-white/10" />
          {TEAM_KINDS.map((k) => (
            <Count key={k} label={`${TEAM[k].plural} free`} value={teams.filter((t) => t.kind === k && t.status === "free").length} />
          ))}
          <span className="h-7 w-px bg-white/10" />
          <Count label="Warnings" value={state?.warnings.length ?? 0} hot />
          <span className="font-mono text-base text-[#e8ebf2]">{state ? new Date(state.now).toLocaleTimeString("en-GB") : "--:--:--"}</span>
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="sm" aria-label="Participant code" onClick={() => setCode({ title: "Participant page (test: pick your spot)", path: "/?test" })}>
              <QrCode /> <span className="hidden 2xl:inline">Participant code</span>
            </Button>
            <Button variant={toolsOn ? "default" : "ghost"} size="sm" className={toolsOn ? "" : "text-[#7b869c] hover:text-white"}
              onClick={() => { if (toolsOn) { setTools(false); setPacking(false); setTestKind(null); } else setTools(true); }} aria-label="Simulation tools" aria-expanded={toolsOn}>
              <SlidersHorizontal /> <span className="hidden 2xl:inline">Simulation</span>
            </Button>
          </div>
        </div>
      </header>

      {error && !state ? <div className="absolute inset-x-0 top-14 z-20 bg-[#3b1212] px-5 py-2 text-sm text-[#ffb4b4]">{error}</div> : null}

      {/* Calls */}
      {callsOpen ? (
        <aside className={`${PANEL} left-3 w-[var(--lp)]`}>
          <PanelHead title="Calls" count={live.length} hot={live.some((c) => c.status === "open")} onFold={() => setCallsOpen(false)} side="left" />
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
            {live.length === 0 && tight.length === 0 ? (
              <p className="rounded-lg border border-dashed border-white/15 px-4 py-6 text-center text-sm text-[#aab3c5]">No open calls.</p>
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
                <div className={LABEL}>&quot;Too tight&quot; reports, by zone</div>
                <div className="space-y-1.5">
                  {tight.map((g) => (
                    <div key={g.place} className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-[#1c2230] px-3 py-2">
                      <span className={`grid h-8 min-w-8 place-items-center rounded-full px-1.5 text-sm font-bold tabular-nums ${g.reports.length >= 3 ? "bg-[#c81e1e] text-white" : "bg-white/10 text-[#e8ebf2]"}`}>
                        {g.reports.length}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{placeName(g.place)}</div>
                        <div className="text-xs text-[#aab3c5]">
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
                <div className={LABEL}>Closed in the last 10 minutes</div>
                {closed.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 rounded-md px-1 py-1 text-sm text-[#aab3c5]">
                    <span className="truncate">{KIND[c.kind].short} · {placeName(c.place)}</span>
                    <span className="font-mono text-xs text-[#7b869c]">{c.id}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </aside>
      ) : (
        <FoldedTab side="left" label="Calls" count={live.length} hot={live.some((c) => c.status === "open")} onOpen={() => setCallsOpen(true)} />
      )}

      {/* Site: warnings and teams */}
      {siteOpen ? (
        <aside className={`${PANEL} right-3 w-[var(--rp)]`}>
          <PanelHead title="Crowd warnings" count={state?.warnings.length ?? 0} hot={(state?.warnings.length ?? 0) > 0} onFold={() => setSiteOpen(false)} side="right" />
          <div className="max-h-[38%] shrink-0 space-y-1.5 overflow-y-auto p-3">
            {(state?.warnings ?? []).length === 0 ? <p className="text-sm text-[#aab3c5]">No zone is packed.</p> : null}
            {state?.warnings.map((w) => (
              <div key={w.place} className="flex items-start gap-2 rounded-md border border-[#c81e1e]/50 bg-[#3b1212] px-2.5 py-1.5 text-sm">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#ff8f8f]" />
                <div className="min-w-0">
                  <div className="truncate font-medium">{placeName(w.place)}</div>
                  <div className="text-xs text-[#ffb4b4]">
                    {w.level >= 5 ? "Packed" : `Level ${w.level}`}
                    {w.reports > 0 ? ` · ${w.reports} "too tight" report${w.reports === 1 ? "" : "s"}` : ""}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between border-y border-white/10 px-4 py-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#aab3c5]">Teams</h2>
            <span className="text-xs text-[#7b869c]">{teams.length - busy.length} free · {busy.length} out</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {/* One line for each kind of team: how many are free, as a number and a bar. */}
            <div className="space-y-2">
              {TEAM_KINDS.map((k) => {
                const list = teams.filter((t) => t.kind === k);
                if (list.length === 0) return null;
                const free = list.filter((t) => t.status === "free").length;
                const K = TEAM[k];
                return (
                  <div key={k} className="flex items-center gap-2.5">
                    <span className="grid size-7 shrink-0 place-items-center rounded-md text-white" style={{ background: K.hex }}><K.Icon className="size-4" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between text-sm">
                        <span className="font-medium">{K.plural}</span>
                        <span className="tabular-nums text-[#aab3c5]"><b className="text-[#e8ebf2]">{free}</b> / {list.length} free</span>
                      </div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-[#16c253] transition-[width] duration-500" style={{ width: `${(free / list.length) * 100}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {busy.length > 0 ? (
              <div className="mt-4">
                <div className={LABEL}>Out on a call</div>
                {busy.map((t) => {
                  const k = caseOf(t.case);
                  return <TeamRow key={t.id} t={t} note={k ? `${KIND[k.kind].short} · ${placeName(k.place)}` : t.case ?? ""} onCode={() => setCode({ title: t.name, path: `/team/${t.id}` })} />;
                })}
              </div>
            ) : null}

            <button className="mt-4 flex w-full items-center justify-between rounded-md border border-white/10 px-2.5 py-1.5 text-sm text-[#aab3c5] hover:bg-white/5 hover:text-white"
              onClick={() => setAllTeams(!allTeams)} aria-expanded={allTeams}>
              <span>{allTeams ? "Hide the team list" : `All ${teams.length} teams and their codes`}</span>
              <ChevronDown className={`size-4 transition-transform ${allTeams ? "rotate-180" : ""}`} />
            </button>
            {allTeams ? (
              <div className="mt-2">
                {TEAM_KINDS.map((k) => {
                  const list = teams.filter((t) => t.kind === k);
                  if (list.length === 0) return null;
                  return (
                    <div key={k} className="mb-2">
                      <div className={LABEL}>{TEAM[k].plural}</div>
                      {list.map((t) => (
                        <TeamRow key={t.id} t={t} note={t.status === "free" ? "free" : t.case ?? ""} onCode={() => setCode({ title: t.name, path: `/team/${t.id}` })} />
                      ))}
                    </div>
                  );
                })}
                <Link href="/team" target="_blank" className="text-sm text-[#aab3c5] underline hover:text-white">All responder pages</Link>
              </div>
            ) : null}
          </div>
        </aside>
      ) : (
        <FoldedTab side="right" label="Site" count={state?.warnings.length ?? 0} hot={(state?.warnings.length ?? 0) > 0} onOpen={() => setSiteOpen(true)} />
      )}

      {code ? <CodeSheet title={code.title} path={code.path} onClose={() => setCode(null)} /> : null}
    </div>
  );
}

/** A floating panel over the edge of the map. */
const PANEL = "absolute bottom-3 top-[4.25rem] z-10 flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#141925]/95 shadow-xl shadow-black/50 backdrop-blur";
const LABEL = "px-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#7b869c]";
const FIELD = "h-7 rounded-md border border-white/15 bg-[#1c2230] px-1.5 text-sm text-[#e8ebf2]";

function PanelHead({ title, count, hot, onFold, side }: { title: string; count: number; hot?: boolean; onFold: () => void; side: "left" | "right" }) {
  const Fold = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#aab3c5]">{title}</h2>
      <span className={`rounded-full px-1.5 text-xs font-semibold tabular-nums ${hot ? "bg-[#c81e1e] text-white" : "bg-white/10 text-[#aab3c5]"}`}>{count}</span>
      <button className="ml-auto grid size-6 place-items-center rounded text-[#7b869c] hover:bg-white/10 hover:text-white" onClick={onFold} aria-label={`Fold the ${title.toLowerCase()} panel away`}>
        <Fold className="size-4" />
      </button>
    </div>
  );
}

/** What is left of a folded panel: a small tab on the edge of the map. */
function FoldedTab({ side, label, count, hot, onOpen }: { side: "left" | "right"; label: string; count: number; hot?: boolean; onOpen: () => void }) {
  const Open = side === "left" ? ChevronRight : ChevronLeft;
  return (
    <button onClick={onOpen} aria-label={`Open the ${label.toLowerCase()} panel`}
      className={`absolute top-[4.25rem] z-10 flex items-center gap-2 rounded-xl border border-white/10 bg-[#141925]/95 px-3 py-2 text-sm shadow-lg shadow-black/50 hover:bg-[#1c2230] ${side === "left" ? "left-3" : "right-3 flex-row-reverse"}`}>
      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#aab3c5]">{label}</span>
      <span className={`rounded-full px-1.5 text-xs font-semibold tabular-nums ${hot ? "bg-[#c81e1e] text-white" : "bg-white/10 text-[#aab3c5]"}`}>{count}</span>
      <Open className="size-4 text-[#7b869c]" />
    </button>
  );
}

function TeamRow({ t, note, onCode }: { t: Team; note: string; onCode: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded px-1 py-1 text-sm hover:bg-white/5">
      <span className="size-2 shrink-0 rounded-full" style={{ background: t.status === "free" ? "#16c253" : "#ffb020" }} />
      <Link href={`/team/${t.id}`} target="_blank" className="shrink-0 font-medium hover:underline">{t.name}</Link>
      <span className="min-w-0 flex-1 truncate text-right text-xs text-[#aab3c5]">{note}</span>
      <button className="shrink-0 text-[#7b869c] hover:text-white" aria-label={`Show the code for ${t.name}`} onClick={onCode}>
        <QrCode className="size-4" />
      </button>
    </div>
  );
}

function Count({ label, value, hot }: { label: string; value: number; hot?: boolean }) {
  return (
    <span className="flex flex-col items-center leading-none">
      <span className={`text-lg font-semibold ${hot && value > 0 ? "text-[#ff6b5e]" : "text-[#e8ebf2]"}`}>{value}</span>
      <span className="mt-1 whitespace-nowrap text-[10px] uppercase tracking-wider text-[#7b869c]">{label}</span>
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
  const critical = c.urgency === 1;

  return (
    <div
      onClick={onPick}
      className={`relative cursor-pointer overflow-hidden rounded-lg border bg-[#1c2230] p-3 pl-3.5 transition-colors ${picked ? "border-white/70 ring-1 ring-white/60" : "border-white/10 hover:border-white/30"}`}
    >
      {/* The case colour down the edge: the same colour as its pin, its route and the caller's blinking screen. */}
      <span className="absolute inset-y-0 left-0 w-1" style={{ background: COLOUR_HEX[c.colour] }} />
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-white" style={{ background: COLOUR_HEX[c.colour] }}>
          <kind.Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold leading-tight">{kind.short}</div>
          <div className="truncate text-sm text-[#aab3c5]">{place}</div>
        </div>
        <div className="shrink-0 text-right text-xs text-[#aab3c5]">
          <div className={critical ? "rounded bg-[#c81e1e] px-1.5 py-0.5 font-semibold uppercase tracking-wide text-white" : c.urgency === 2 ? "font-semibold text-[#ffb020]" : ""}>{URGENCY[c.urgency]}</div>
          <div className="mt-0.5">{ago(c.opened_at, now)}</div>
        </div>
      </div>
      {c.note ? <p className="mt-2 rounded bg-black/30 px-2 py-1 text-sm">{c.note}</p> : null}

      <div className="mt-2.5 text-sm" onClick={(e) => e.stopPropagation()}>
        {c.status === "open" && c.team_kind ? (
          <>
            <div className="mb-1.5 text-[#aab3c5]">
              {suggested ? <>Waiting for <b className="text-[#e8ebf2]">{suggested.name}</b> to take it</> : `No free ${TEAM[c.team_kind].label.toLowerCase()} team`}
            </div>
            <div className="flex items-center gap-2">
              {suggested ? (
                <Button size="sm" className="bg-[#e23d14] text-white hover:bg-[#c93410]" onClick={() => onAssign(suggested.id)}>
                  Send {suggested.name}
                </Button>
              ) : null}
              {free.length > 1 ? (
                <>
                  <select className={`${FIELD} min-w-0 flex-1`} value={other} onChange={(e) => setOther(e.target.value)} aria-label="Pick another team">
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
            <span className="text-[#aab3c5]">For the control room</span>
            <Button size="sm" variant="outline" onClick={onClose}>Close</Button>
          </div>
        ) : null}
        {c.status !== "open" ? (
          <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
            <span className="min-w-0 truncate"><b>{team?.name ?? c.team}</b> <span className="text-[#aab3c5]">· {STATUS[c.status]}</span></span>
            {c.status === "assigned" ? <span className="shrink-0 font-semibold tabular-nums text-[#5ee08f]">{minutesText(liveMinutes ?? c.minutes)}</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Legend({ perDot }: { perDot: number }) {
  // The same colours the dark map paints.
  const heat = ["#22402e", "#8a7a2a", "#b0642a", "#c9481f", "#e02424"];
  return (
    <div className="absolute bottom-3 left-1/2 flex w-max max-w-[calc(100%-7rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-xl border border-white/10 bg-[#141925]/90 px-3 py-1.5 text-xs text-[#aab3c5] shadow-lg shadow-black/40">
      <span className="flex items-center gap-1">
        Calm
        {heat.map((h, i) => <span key={i} className="inline-block h-3 w-4 first:rounded-l-sm last:rounded-r-sm" style={{ background: h }} />)}
        packed
      </span>
      <span className="flex items-center gap-1"><span className="inline-block h-3 w-4 rounded-sm bg-[#33405e]" /> Staff only</span>
      <span className="flex items-center gap-1"><span className="inline-block h-3 w-4 rounded-sm bg-[#5c4526]" /> Emergency lane</span>
      <span className="flex items-center gap-1"><span className="inline-block size-2.5 rounded-full border-2 border-[#7b869c] bg-[#0b0e14]" /> Sylo pole</span>
      <span className="text-[#7b869c]">{perDot >= 3 ? `Each dot: ${Math.round(perDot)} people` : "About 100,000 dots"}</span>
    </div>
  );
}

/** A code to scan, for opening a page on a phone. */
function CodeSheet({ title, path, onClose }: { title: string; path: string; onClose: () => void }) {
  const url = typeof window === "undefined" ? path : `${window.location.origin}${path}`;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div className="rounded-2xl border border-white/10 bg-[#141925] p-6 text-center shadow-2xl shadow-black" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-8">
          <span className="text-lg font-semibold">{title}</span>
          <button className="text-[#aab3c5] hover:text-white" onClick={onClose} aria-label="Close"><X className="size-5" /></button>
        </div>
        {/* The code stays black on white, so every phone camera reads it. */}
        <div className="inline-block rounded-xl bg-white p-2"><QRCodeSVG value={url} size={260} marginSize={2} /></div>
        <div className="mt-3 font-mono text-xs text-[#aab3c5]">{url}</div>
      </div>
    </div>
  );
}
