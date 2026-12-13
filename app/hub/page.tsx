"use client";

// The admin page ("Sylo Control"): what the organisers see. The live map is the
// whole screen. Everything else floats over it as glass: who we are (top left),
// one sentence that says how things stand (top centre), the calls (left, only
// when there are any), and a dock (bottom centre) that opens teams, warnings,
// layers, the participant code and the test tools.

import { Logo } from "@/components/brand/logo";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { Cctv, ChevronDown, Layers, MapPinPlus, MonitorPlay, Play, QrCode, RotateCcw, SlidersHorizontal, Square, TriangleAlert, UsersRound, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import type { Case, CaseKind, Route, State, Team, TeamKind } from "@/lib/shapes";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { SiteMap, type SiteWithGround } from "@/components/map/SiteMap";
import { usePoll } from "@/components/usePoll";
import { assignCase, demo, getSite, openCase, setStatus, sim } from "@/components/api";
import { placeAt } from "@/components/steps";
import { CameraTiles, CameraWatcher, LEVEL_NAME } from "@/components/hub/Cameras";
import { ago, COLOUR_HEX, KIND, minutesText, STATUS, TEAM, URGENCY } from "@/components/labels";

/** How many dots the admin map draws for each dot the backend sends: 1,500 × 67 is about 100,000 on screen. */

const TEAM_KINDS: TeamKind[] = ["medic", "security", "steward"];

type DockItem = "teams" | "warnings" | "cameras" | "layers" | "code" | "sim";
type Tone = "calm" | "attention" | "critical";
const TONE: { [T in Tone]: { dot: string; ring: string } } = {
  calm: { dot: "#16c253", ring: "rgba(255,255,255,0.09)" },
  attention: { dot: "#ffb020", ring: "rgba(255,176,32,0.45)" },
  critical: { dot: "#ff5a4d", ring: "rgba(255,90,77,0.6)" },
};

/** The one look of everything that floats over the map. */
const GLASS = "border border-white/[0.09] bg-[#10141d]/75 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl";
const LABEL = "pb-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#7b869c]";
const FIELD = "h-8 rounded-lg border border-white/10 bg-white/[0.06] px-2 text-sm text-[#e8ebf2] outline-none focus-visible:border-white/40";
const QUIET = "border-white/10 bg-white/[0.04] text-[#e8ebf2] hover:bg-white/10 hover:text-white";

export default function Hub() {
  const [site, setSite] = useState<SiteWithGround | null>(null);
  const { data: state, error } = usePoll<State>("/api/state");
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedTeam, setPickedTeam] = useState<string | null>(null);
  const [code, setCode] = useState<{ title: string; path: string } | null>(null);
  const [dock, setDock] = useState<DockItem | null>(null);
  /** The camera picked on the map: the Cameras panel then shows it alone. */
  const [oneCamera, setOneCamera] = useState<string | null>(null);
  const [allTeams, setAllTeams] = useState(false);
  const [legend, setLegend] = useState(false);
  const [closedOpen, setClosedOpen] = useState(false);
  const [hide, setHide] = useState({ dots: false, heat: false, poles: false, staff: false, cameras: false, screens: false });
  // The AI reads the cameras only once someone has opened them, and until it is switched off.
  const [watching, setWatching] = useState(false);

  useEffect(() => {
    getSite().then(setSite).catch(() => {});
  }, []);

  // The width of the window, to keep the map clear of the calls when the screen is narrow.
  const [view, setView] = useState({ w: 1600, h: 900 });
  useEffect(() => {
    const measure = () => setView({ w: window.innerWidth, h: window.innerHeight });
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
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
  const routeOf = (id: string) => routes.find((r) => r.case === id) ?? null;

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
      toast.success(`Test call placed: ${KIND[testKind].short}`);
      setPickedTeam(null);
      setPicked(answer.data.id);
      setTestKind(null);
      setDock(null); // the tools step aside, so the new call and its pin have the screen
    } else toast.error(answer.error);
  }

  // The fixed story: the server plays it; this screen shows its line and can stop it.
  const story = state?.demo ?? null;
  async function playDemo(action: "start" | "stop") {
    const answer = await demo(action);
    if (!answer.ok) return toast.error(answer.error);
    if (action === "start") {
      setPicked(null);
      setPickedTeam(null);
      setTestKind(null);
      setPacking(false);
      setDock(null); // the tools step aside: the story has the screen
    }
  }
  const litScreens = useMemo(() => (state?.screens ?? []).filter((one) => one.tone !== "none"), [state]);

  function packAt(p: { x: number; y: number }) {
    if (!site) return;
    const place = placeAt(site, p);
    if (!place) return toast.error("Tap a zone on the map.");
    simulate({ action: "surge", place: place.id }, `Packing ${place.name}`);
  }

  const teams = useMemo(() => state?.teams ?? [], [state]);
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
  const armed = packing || testKind !== null; // a test tool is waiting for a tap on the map
  const warnings = useMemo(() => state?.warnings ?? [], [state]);

  function pickCase(id: string | null) {
    setPickedTeam(null);
    setPicked(id);
  }
  const watchedOnce = useRef(false);
  function openDock(item: DockItem) {
    setOneCamera(null); // the dock's own button shows every camera
    if (dock === item) {
      setDock(null);
      setPacking(false);
      setTestKind(null);
    } else {
      setDock(item);
      if (item === "cameras" && !dock && !watchedOnce.current) {
        watchedOnce.current = true;
        setWatching(true);
      }
      if (item !== "sim") {
        setPacking(false);
        setTestKind(null);
      }
    }
  }

  // A call that has just come in is brought forward by itself, unless the admin is busy with something else.
  const known = useRef<Set<string> | null>(null);
  const liveIds = live.map((c) => c.id).join(",");
  useEffect(() => {
    if (!state) return;
    const ids = liveIds ? liveIds.split(",") : [];
    const before = known.current;
    known.current = new Set(ids);
    if (!before) return;
    const fresh = ids.find((id) => !before.has(id));
    if (fresh && !picked && !pickedTeam && !armed) setPicked(fresh);
  }, [liveIds, state, picked, pickedTeam, armed]);

  // A zone that has just been warned about is said out loud in the sentence at the top, for a few seconds.
  const warned = useRef<Set<string> | null>(null);
  const warnedIds = warnings.map((w) => w.place).join(",");
  const [flashed, setFlashed] = useState<{ place: string; until: number } | null>(null);
  const nowMs = state ? Date.parse(state.now) : 0;
  useEffect(() => {
    if (!nowMs) return;
    const ids = warnedIds ? warnedIds.split(",") : [];
    const before = warned.current;
    warned.current = new Set(ids);
    if (!before) return;
    const fresh = ids.find((id) => !before.has(id));
    if (fresh) setFlashed({ place: fresh, until: nowMs + 7000 });
  }, [warnedIds, nowMs]);
  const flash = flashed && nowMs < flashed.until ? flashed.place : null;

  // Esc closes what is open, innermost first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (code) setCode(null);
      else if (armed) {
        setPacking(false);
        setTestKind(null);
      } else if (dock) setDock(null);
      else if (legend) setLegend(false);
      else {
        setPicked(null);
        setPickedTeam(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [code, armed, dock, legend]);

  // --- The sentence at the top ----------------------------------------------
  const waiting = live.filter((c) => c.status === "open" && c.team_kind);
  const forRoom = live.filter((c) => c.status === "open" && !c.team_kind);
  const going = live.filter((c) => c.status === "assigned");
  const withPerson = live.filter((c) => c.status === "with_person");
  const headline: { tone: Tone; text: string } = (() => {
    if (error && !state) return { tone: "critical", text: "No connection to the server" };
    if (!state) return { tone: "calm", text: "Connecting" };
    if (flash) return { tone: "critical", text: `Crowd warning · ${placeName(flash)}` };
    if (waiting.length > 0) {
      const text = waiting.length === 1 ? `1 call waiting for a team · ${placeName(waiting[0].place)}` : `${waiting.length} calls waiting for a team`;
      return { tone: waiting.some((c) => c.urgency === 1) ? "critical" : "attention", text };
    }
    if (warnings.length > 0) {
      return { tone: "attention", text: warnings.length === 1 ? `Crowd warning · ${placeName(warnings[0].place)}` : `${warnings.length} crowd warnings · ${placeName(warnings[0].place)} and ${warnings.length - 1} more` };
    }
    if (going.length > 0) {
      const next = Math.min(...going.map((c) => routes.find((r) => r.case === c.id)?.minutes ?? c.minutes ?? Infinity));
      const arrival = Number.isFinite(next) ? ` · next arrival ${minutesText(next)}` : "";
      return { tone: "attention", text: `${going.length} team${going.length === 1 ? "" : "s"} on the way${arrival}` };
    }
    if (forRoom.length > 0) return { tone: "attention", text: `${forRoom.length} report${forRoom.length === 1 ? "" : "s"} for the control room` };
    if (tight.length > 0) return { tone: "attention", text: `"Too tight" reports from ${tight.length} zone${tight.length === 1 ? "" : "s"}` };
    if (withPerson.length > 0) return { tone: "calm", text: `${withPerson.length} team${withPerson.length === 1 ? "" : "s"} with a person · no call waiting` };
    return { tone: "calm", text: `All calm · ${teams.length - busy.length} teams ready` };
  })();

  // --- What is pinned to the map ---------------------------------------------
  const theTeam = teams.find((t) => t.id === pickedTeam) ?? null;
  const hasStack = live.length > 0 || closed.length > 0;
  // On a narrow screen the site moves over, so the calls never cover its west edge.
  const siteWide = Math.min(view.w, (view.h - 148) * 1.13);
  const stackInset = hasStack ? Math.round(Math.max(0, Math.min(260, 2 * (388 - (view.w - siteWide) / 2)))) : 0;

  const callout = (() => {
    if (armed || dock) return null; // an open panel or a waiting tool has the floor
    // While the demo story plays, the card on the left says it all: the map stays clear.
    if (pickedCase && !state?.demo) {
      const c = pickedCase;
      const kind = KIND[c.kind];
      const suggested = teams.find((t) => t.id === c.suggested_team);
      const r = routeOf(c.id);
      return {
        x: c.x,
        y: c.y,
        node: (
          <Callout key={c.id} accent={COLOUR_HEX[c.colour]} onClose={() => setPicked(null)}>
            <div className="font-medium leading-tight">{kind.short}</div>
            <div className="mt-0.5 truncate text-[13px] text-[#aab3c5]">{placeName(c.place)}</div>
            {c.status === "open" && c.team_kind ? (
              suggested ? (
                <Button size="sm" className="mt-2.5 w-full bg-[#e23d14] text-white hover:bg-[#c93410]" onClick={() => assign(c, suggested.id)}>
                  Send {suggested.name}
                </Button>
              ) : (
                <div className="mt-2 text-[13px] text-[#ffb020]">No free {TEAM[c.team_kind].label.toLowerCase()} team</div>
              )
            ) : null}
            {c.status === "open" && !c.team_kind ? (
              <Button size="sm" variant="outline" className={`mt-2.5 w-full ${QUIET}`} onClick={() => close(c)}>Close the report</Button>
            ) : null}
            {c.status !== "open" ? (
              <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-white/10 pt-2 text-[13px]">
                <span className="truncate">{teamName(c.team)} <span className="text-[#aab3c5]">{c.status === "assigned" ? "on the way" : "with the person"}</span></span>
                {c.status === "assigned" ? <span className="shrink-0 font-mono tabular-nums text-[#5ee08f]">{minutesText(r?.minutes ?? c.minutes)}</span> : null}
              </div>
            ) : null}
            {r && c.status === "assigned" ? <div className="mt-1 text-[13px] text-[#aab3c5]">Enter from {placeName(r.entry)}</div> : null}
            {r?.changed_because ? <div className="mt-1 text-[13px] font-medium text-[#ffb020]">{r.changed_because}</div> : null}
          </Callout>
        ),
      };
    }
    if (theTeam) {
      const t = theTeam;
      const k = caseOf(t.case);
      return {
        x: t.x,
        y: t.y,
        node: (
          <Callout key={t.id} accent={TEAM[t.kind].hex} onClose={() => setPickedTeam(null)}>
            <div className="font-medium leading-tight">{t.name}</div>
            <div className="mt-0.5 text-[13px] text-[#aab3c5]">
              {TEAM[t.kind].label} · {t.status === "free" ? `free at ${placeName(t.place)}` : k ? `${KIND[k.kind].short}, ${placeName(k.place)}` : "on a call"}
            </div>
            <div className="mt-2.5 flex gap-2">
              {k && k.status !== "closed" ? (
                <Button size="sm" variant="outline" className={`flex-1 ${QUIET}`} onClick={() => pickCase(k.id)}>Show the call</Button>
              ) : null}
              <Button size="sm" variant="outline" className={`flex-1 ${QUIET}`} onClick={() => setCode({ title: t.name, path: `/team/${t.id}` })}>
                <QrCode /> Code
              </Button>
            </div>
          </Callout>
        ),
      };
    }
    return null;
  })();

  const focus = armed ? null : pickedCase ? { key: `case-${pickedCase.id}`, x: pickedCase.x, y: pickedCase.y, zoom: 1.8, cx: hasStack ? 0.6 : 0.5, cy: 0.52 } : null;
  const alerts = warnings.length + tight.length;

  // --- The cameras -------------------------------------------------------------
  const cameras = useMemo(() => state?.cameras ?? [], [state]);
  const cameraKey = cameras.map((c) => `${c.id}:${c.clip}`).join(",");
  const cameraClips = useMemo(() => cameraKey.split(",").filter(Boolean).map((one) => { const [id, clip] = one.split(":"); return { id, clip }; }), [cameraKey]);
  const cameraPlaces = useMemo(() => cameras.filter((c) => c.reading?.in_use).flatMap((c) => c.places), [cameras]);
  const cameraMarks = useMemo(() => cameras.map((c) => ({ id: c.id, name: c.name, places: c.places, level: c.reading?.in_use ? c.reading.level : null, busy: c.busy })), [cameras]);
  const camerasOnly = hide.dots && hide.heat && hide.poles && hide.staff && hide.screens && !hide.cameras;
  // A reading that changes a camera's level is said once, so it is noticed with the panel closed.
  const lastLevels = useRef<{ [id: string]: number }>({});
  useEffect(() => {
    for (const c of cameras) {
      if (!c.reading) continue;
      const before = lastLevels.current[c.id];
      if (before !== c.reading.level && c.reading.in_use) {
        toast(`${c.name}`, { description: `Sylo estimate: level ${c.reading.level}, ${LEVEL_NAME[c.reading.level].toLowerCase()}${before ? ` (was ${before})` : ""}` });
      }
      lastLevels.current[c.id] = c.reading.level;
    }
  }, [cameras]);

  return (
    <div className="dark relative h-screen overflow-hidden bg-[#0b0e14] text-[#e8ebf2] antialiased">
      <Toaster position="top-center" richColors theme="dark" offset={72} />

      {/* The map: the whole screen. */}
      <div className="absolute inset-0">
        {site ? (
          <SiteMap site={site} state={state} routes={routes} selectedCase={picked} theme="dark" chrome="glass"
            inset={{ top: 68, bottom: 88, left: stackInset }} focus={focus} callout={callout} hide={hide} cameraPlaces={cameraPlaces} cameras={cameraMarks} onSelectCamera={(id) => { setOneCamera(id); setDock("cameras"); }}
            onSelectCase={armed ? undefined : (id) => pickCase(picked === id ? null : id)}
            onSelectTeam={armed ? undefined : (id) => { setPicked(null); setPickedTeam(pickedTeam === id ? null : id); }}
            onPickPoint={testKind ? testCallAt : packing ? packAt : undefined} className="h-full w-full" />
        ) : (
          <div className="grid h-full place-items-center text-sm text-[#7b869c]">Loading the site</div>
        )}
      </div>

      {/* Who we are */}
      <div className={`absolute left-4 top-4 z-20 flex h-11 items-center gap-3 rounded-2xl pl-2 pr-3.5 ${GLASS}`}>
        <Logo className="size-7 rounded-lg" />
        <span className="whitespace-nowrap text-sm font-medium tracking-tight">Sylo Control</span>
        <span className="h-4 w-px bg-white/10" />
        <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#aab3c5]">
          <span className={`size-1.5 rounded-full ${error ? "bg-[#ff5a4d]" : "animate-pulse bg-[#16c253]"}`} /> {error ? "Offline" : "Live"}
        </span>
        <span className="font-mono text-[13px] tabular-nums text-[#e8ebf2]">{state ? new Date(state.now).toLocaleTimeString("en-GB") : "--:--:--"}</span>
        <span className="hidden whitespace-nowrap rounded-md border border-[#ffb020]/30 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[#ffb020] sm:block">Simulated crowd</span>
      </div>

      {/* How things stand, in one sentence */}
      <div className="pointer-events-none absolute inset-x-0 top-4 z-20 flex justify-center px-4">
        <div className={`flex h-11 max-w-[min(46vw,640px)] items-center gap-2.5 rounded-2xl px-4 transition-[border-color] duration-300 ${GLASS}`} style={{ borderColor: TONE[headline.tone].ring }} role="status" aria-live="polite">
          <span className="relative grid size-2 shrink-0 place-items-center">
            {headline.tone !== "calm" ? <span className="absolute size-2 animate-ping rounded-full opacity-60" style={{ background: TONE[headline.tone].dot }} /> : null}
            <span className="size-2 rounded-full transition-colors duration-300" style={{ background: TONE[headline.tone].dot }} />
          </span>
          <span key={headline.text} className="sylo-swap truncate text-sm font-medium">{headline.text}</span>
        </div>
      </div>

      {/* The demo's story: its line, large enough for a projector, and the way out. */}
      {story ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-[92px] z-20 flex justify-center px-4">
          <div className={`pointer-events-auto flex max-w-[min(72vw,980px)] items-center gap-4 rounded-2xl py-3 pl-5 pr-3 ${GLASS}`} style={{ borderColor: "rgba(226,61,20,0.55)" }}>
            <span className="shrink-0 text-[11px] font-medium uppercase tracking-[0.12em] text-[#ff7a52]">Demo · {story.number}/{story.of}</span>
            <span key={story.label} className="sylo-swap text-[22px] font-medium leading-snug tracking-tight">{story.label}</span>
            <button onClick={() => playDemo("stop")} className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-[13px] text-[#e8ebf2] hover:bg-white/10">
              <Square className="size-3" /> Stop
            </button>
          </div>
        </div>
      ) : null}

      {/* Calls: a stack that is only there when there are calls */}
      {hasStack ? (
        <div className="pointer-events-none absolute bottom-24 left-4 top-[4.75rem] z-10 flex w-[340px] flex-col">
          <div className="pointer-events-auto -mr-2 min-h-0 space-y-2 overflow-y-auto pr-2 [scrollbar-width:thin]">
            {live.map((c) => (
              <CaseCard
                key={c.id}
                c={c}
                now={state!.now}
                place={placeName(c.place)}
                teams={teams}
                picked={picked === c.id}
                onPick={() => pickCase(picked === c.id ? null : c.id)}
                onAssign={(team) => assign(c, team)}
                onClose={() => close(c)}
                route={routeOf(c.id)}
                entry={routeOf(c.id) ? placeName(routeOf(c.id)!.entry) : null}
              />
            ))}
            {closed.length > 0 ? (
              <div className={`rounded-2xl text-sm ${GLASS}`}>
                <button className="flex w-full items-center justify-between px-3.5 py-2 text-[#aab3c5] hover:text-white" onClick={() => setClosedOpen(!closedOpen)} aria-expanded={closedOpen}>
                  <span>Closed in the last 10 minutes</span>
                  <ChevronDown className={`size-4 transition-transform duration-200 ${closedOpen ? "rotate-180" : ""}`} />
                </button>
                <Fold open={closedOpen}>
                  <div className="px-3.5 pb-2.5">
                    {closed.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-2 py-0.5 text-[13px] text-[#aab3c5]">
                        <span className="truncate">{KIND[c.kind].short} · {placeName(c.place)}</span>
                        <span className="font-mono text-xs text-[#7b869c]">{c.id}</span>
                      </div>
                    ))}
                  </div>
                </Fold>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Legend */}
      <div className="absolute bottom-4 left-4 z-20">
        {legend ? <Legend onSite={state?.crowd?.total ?? null} /> : null}
        <button onClick={() => setLegend(!legend)} aria-expanded={legend}
          className={`flex h-10 items-center gap-2 rounded-xl px-3 text-[13px] text-[#aab3c5] transition-colors hover:text-white ${GLASS}`}>
          <span className="flex">
            {HEAT.map((h) => <span key={h} className="h-2.5 w-2 first:rounded-l-sm last:rounded-r-sm" style={{ background: h }} />)}
          </span>
          Legend
        </button>
      </div>

      {/* The dock, and what it opens */}
      <div className="absolute bottom-4 left-1/2 z-30 -translate-x-1/2">
        {dock ? (
          <div className="absolute bottom-[calc(100%+12px)] left-1/2 -translate-x-1/2">
            {dock === "sim" && armed ? (
              // A tool is waiting for a tap on the map: the panel steps aside and leaves one line.
              <div className={`sylo-pop-in flex w-max items-center gap-3 rounded-2xl py-2 pl-4 pr-2 text-sm ${GLASS}`} style={{ borderColor: "rgba(226,61,20,0.6)" }}>
                <MapPinPlus className="size-4 text-[#ff9b7d]" />
                <span>{testKind ? `Tap the map where the participant is · ${KIND[testKind].short}` : "Tap a zone to pack it"}</span>
                <Button size="sm" variant="outline" className={QUIET} onClick={() => { setPacking(false); setTestKind(null); }}>{packing ? "Done" : "Cancel"}</Button>
              </div>
            ) : (
              <div key={dock} className={`sylo-pop-in flex max-h-[calc(100vh-11rem)] flex-col overflow-hidden rounded-2xl ${GLASS} ${POPOVER_WIDTH[dock]}`}>
                <div className="flex items-center justify-between px-4 pb-2 pt-3.5">
                  <h2 className="text-sm font-medium">{DOCK.find((d) => d.id === dock)!.title}</h2>
                  <button className="grid size-6 place-items-center rounded-md text-[#7b869c] hover:bg-white/10 hover:text-white" onClick={() => setDock(null)} aria-label="Close">
                    <X className="size-4" />
                  </button>
                </div>
                <div className="min-h-0 overflow-y-auto px-4 pb-4 [scrollbar-width:thin]">
                  {dock === "teams" ? (
                    <>
                      <div className="space-y-3">
                        {TEAM_KINDS.map((k) => {
                          const list = teams.filter((t) => t.kind === k);
                          if (list.length === 0) return null;
                          const free = list.filter((t) => t.status === "free").length;
                          const K = TEAM[k];
                          return (
                            <div key={k} className="flex items-center gap-3">
                              <span className="grid size-8 shrink-0 place-items-center rounded-lg text-white" style={{ background: K.hex }}><K.Icon className="size-4" /></span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between text-sm">
                                  <span>{K.plural}</span>
                                  <span className="tabular-nums text-[#aab3c5]"><span className="text-[#e8ebf2]">{free}</span> of {list.length} free</span>
                                </div>
                                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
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
                      <button className="mt-4 flex w-full items-center justify-between rounded-lg border border-white/10 px-3 py-2 text-sm text-[#aab3c5] transition-colors hover:bg-white/5 hover:text-white"
                        onClick={() => setAllTeams(!allTeams)} aria-expanded={allTeams}>
                        <span>{allTeams ? "Hide the team list" : `All ${teams.length} teams and their codes`}</span>
                        <ChevronDown className={`size-4 transition-transform duration-200 ${allTeams ? "rotate-180" : ""}`} />
                      </button>
                      <Fold open={allTeams}>
                        <div className="pt-3">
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
                          <Link href="/team" target="_blank" className="text-sm text-[#aab3c5] underline underline-offset-2 hover:text-white">All responder pages</Link>
                        </div>
                      </Fold>
                    </>
                  ) : null}

                  {dock === "warnings" ? (
                    <div className="space-y-2">
                      {alerts === 0 && litScreens.length === 0 ? <p className="py-1 text-sm text-[#aab3c5]">No zone is packed and nobody has reported a tight spot.</p> : null}
                      {warnings.map((w) => (
                        <div key={w.place} className="flex items-start gap-2.5 rounded-xl border border-[#ff5a4d]/30 bg-[#ff5a4d]/10 px-3 py-2 text-sm">
                          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#ff8f8f]" />
                          <div className="min-w-0">
                            <div className="truncate">{placeName(w.place)}</div>
                            <div className="text-[13px] text-[#ffb4b4]">
                              {w.level >= 5 ? "Packed" : `Level ${w.level}`}
                              {w.reports > 0 ? ` · ${w.reports} "too tight" report${w.reports === 1 ? "" : "s"}` : ""}
                            </div>
                          </div>
                        </div>
                      ))}
                      {litScreens.length > 0 ? (
                        <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm">
                          <div className="flex items-center gap-2"><MonitorPlay className="size-4 shrink-0 text-[#ffb020]" /> {litScreens.length} public screen{litScreens.length === 1 ? " is" : "s are"} showing a message</div>
                          {[...new Set(litScreens.map((one) => one.message))].map((message) => (
                            <div key={message} className="mt-1 text-[12px] font-medium tracking-[0.04em] text-[#aab3c5]">{message}</div>
                          ))}
                        </div>
                      ) : null}
                      {tight.length > 0 ? <div className={`${LABEL} pt-2`}>&quot;Too tight&quot; reports, by zone</div> : null}
                      {tight.map((g) => (
                        <div key={g.place} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
                          <span className={`grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-[13px] font-medium tabular-nums ${g.reports.length >= 3 ? "bg-[#c81e1e] text-white" : "bg-white/10 text-[#e8ebf2]"}`}>
                            {g.reports.length}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm">{placeName(g.place)}</div>
                            <div className="text-[13px] text-[#aab3c5]">Crowd level {state?.level[g.place] ?? 1} · first {ago(g.first, state!.now)}</div>
                          </div>
                          <Button size="sm" variant="outline" className={QUIET} onClick={() => closeReports(g.place, g.reports)}>Clear</Button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {dock === "cameras" ? (
                    <div className="space-y-3">
                      <label className="flex cursor-pointer items-center justify-between gap-6 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm">
                        <span>
                          <span className="block">Sylo watching</span>
                          <span className="block text-[13px] text-[#aab3c5]">A vision model reads one frame of each camera every 15 seconds.</span>
                        </span>
                        <Switch checked={watching} onCheckedChange={setWatching} className="data-checked:bg-[#e23d14] data-unchecked:bg-white/15 [&>span]:!bg-white" />
                      </label>
                      <CameraTiles only={oneCamera} onAll={() => setOneCamera(null)} cameras={cameras} now={state?.now ?? ""} watching={watching} placeName={placeName} />
                      <p className="text-[12px] leading-snug text-[#7b869c]">
                        An estimate, not a head count. A reading sets the crowd level of its zones for one minute; after that the simulated crowd answers again.
                      </p>
                    </div>
                  ) : null}

                  {dock === "layers" ? (
                    <div className="space-y-1">
                      {([["dots", "People (zoomed in)"], ["heat", "Crowd heat and counts"], ["poles", "Sylo poles"], ["staff", "Staff areas and emergency lanes"], ["cameras", "Cameras and what they see"], ["screens", "Public screens"]] as const).map(([key, label]) => (
                        <label key={key} className="flex cursor-pointer items-center justify-between gap-6 rounded-lg px-1 py-2 text-sm hover:bg-white/5">
                          {label}
                          <Switch checked={!hide[key]} onCheckedChange={(on) => setHide({ ...hide, [key]: !on })} className="data-checked:bg-[#e23d14] data-unchecked:bg-white/15 [&>span]:!bg-white" />
                        </label>
                      ))}
                      <button className="mt-2 w-full rounded-lg border border-white/10 px-3 py-2 text-left text-sm text-[#e8ebf2] hover:bg-white/5"
                        onClick={() => setHide(camerasOnly ? { dots: false, heat: false, poles: false, staff: false, cameras: false, screens: false } : { dots: true, heat: true, poles: true, staff: true, cameras: false, screens: true })}>
                        {camerasOnly ? "Show everything again" : "Show only the cameras"}
                      </button>
                    </div>
                  ) : null}

                  {dock === "code" ? (
                    <div className="space-y-5">
                      <CodeTile path={`/?w=${DEMO_WRISTBAND}`} size={200} note="Participant: stands for the code printed on a wristband. The phone opens the help page already linked to that wristband." />
                      <CodeTile path="/team" size={140} note="Staff: opens the team list. Each team also has its own code on its card." />
                    </div>
                  ) : null}

                  {dock === "sim" ? (
                    <div className="space-y-4 text-sm">
                      <a href="/builder" className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 transition hover:bg-white/10">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">Event builder</div>
                          <div className="text-[13px] text-[#aab3c5]">Draft the map of another event with AI, edit it, and run Sylo on it.</div>
                        </div>
                        <MapPinPlus className="size-4 shrink-0 text-[#aab3c5]" />
                      </a>
                      <div className="flex items-center gap-3 rounded-xl border border-[#e23d14]/40 bg-[#e23d14]/10 px-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">Run the demo</div>
                          <div className="text-[13px] text-[#aab3c5]">Plays the whole story by itself, in about two and a half minutes. It starts with a reset.</div>
                        </div>
                        {story ? (
                          <Button size="sm" variant="outline" className={QUIET} onClick={() => playDemo("stop")}><Square /> Stop</Button>
                        ) : (
                          <Button size="sm" className="bg-[#e23d14] text-white hover:bg-[#f04a1f]" onClick={() => playDemo("start")}><Play /> Run demo</Button>
                        )}
                      </div>
                      <div>
                        <div className={LABEL}>Stage programme</div>
                        <div className="flex items-center gap-2">
                          <select value={theStage} onChange={(e) => setStage(e.target.value)} className={`${FIELD} min-w-0 flex-1`} aria-label="Stage">
                            {stages.map((s) => (
                              <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                          </select>
                          <Button size="sm" variant="outline" className={QUIET} onClick={() => simulate({ action: "set_starts", stage: theStage }, "The set starts")}>Set starts</Button>
                          <Button size="sm" variant="outline" className={QUIET} onClick={() => simulate({ action: "set_ends", stage: theStage }, "The set ends")}>Set ends</Button>
                        </div>
                      </div>
                      <div>
                        <div className={LABEL}>Place a test call</div>
                        <div className="grid grid-cols-2 gap-2">
                          {(["collapsed", "hurt", "unsafe", "lost"] as const).map((k) => {
                            const K = KIND[k];
                            return (
                              <button key={k} onClick={() => { setTestKind(k); setPacking(false); }}
                                className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2 text-left transition-colors hover:bg-white/10">
                                <K.Icon className="size-4 shrink-0 text-[#aab3c5]" /> <span className="truncate">{K.short}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 border-t border-white/10 pt-3">
                        <Button size="sm" variant="outline" className={QUIET} onClick={() => { setPacking(true); setTestKind(null); }}>
                          <UsersRound /> Pack a zone
                        </Button>
                        <Button size="sm" variant="outline" className={`ml-auto ${QUIET}`} onClick={() => { simulate({ action: "reset" }, "Everything is reset"); setPicked(null); setPickedTeam(null); }}>
                          <RotateCcw /> Reset everything
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        ) : null}

        <nav className={`flex items-center gap-1 rounded-2xl p-1.5 ${GLASS}`} aria-label="Control room tools">
          {DOCK.map((d) => {
            const on = dock === d.id;
            const count = d.id === "warnings" ? alerts : 0;
            const eye = d.id === "cameras" && watching;
            return (
              <button key={d.id} onClick={() => openDock(d.id)} aria-label={d.title} aria-pressed={on}
                className={`group relative grid size-11 place-items-center rounded-xl transition-colors duration-150 ${on ? "bg-white/[0.12] text-white" : "text-[#aab3c5] hover:bg-white/[0.07] hover:text-white"} ${d.id === "sim" ? "ml-1" : ""}`}>
                {d.id === "sim" ? <span className="absolute -left-1.5 top-2.5 h-6 w-px bg-white/10" /> : null}
                <d.Icon className="size-5" strokeWidth={1.75} />
                {count > 0 ? (
                  <span className={`absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-medium tabular-nums text-white bg-[#e02424]`}>{count}</span>
                ) : null}
                {eye ? <span className={`absolute right-1.5 top-1.5 size-2 rounded-full ${cameras.some((c) => c.busy) ? "animate-pulse bg-[#ffb020]" : "bg-[#16c253]"}`} /> : null}
                {on ? <span className="absolute bottom-1 h-0.5 w-3 rounded-full bg-[#e23d14]" /> : null}
                {!dock ? (
                  <span className="pointer-events-none absolute bottom-[calc(100%+12px)] whitespace-nowrap rounded-lg border border-white/10 bg-[#10141d]/90 px-2 py-1 text-xs text-[#e8ebf2] opacity-0 transition-opacity duration-150 group-hover:opacity-100">{d.title}</span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      {watching && cameraClips.length > 0 ? <CameraWatcher cameras={cameraClips} /> : null}
      {code ? <CodeSheet title={code.title} path={code.path} onClose={() => setCode(null)} /> : null}
    </div>
  );
}

const DOCK: { id: DockItem; title: string; Icon: LucideIcon }[] = [
  { id: "teams", title: "Teams", Icon: UsersRound },
  { id: "warnings", title: "Crowd warnings", Icon: TriangleAlert },
  { id: "cameras", title: "Cameras", Icon: Cctv },
  { id: "layers", title: "Map layers", Icon: Layers },
  { id: "code", title: "Participant code", Icon: QrCode },
  { id: "sim", title: "Simulation", Icon: SlidersHorizontal },
];
const POPOVER_WIDTH: { [D in DockItem]: string } = { teams: "w-[380px]", warnings: "w-[380px]", cameras: "w-[min(680px,calc(100vw-2rem))]", layers: "w-[320px]", code: "w-[300px]", sim: "w-[440px]" };
/** The same colours the dark map paints, calm to packed. */
const HEAT = ["#22402e", "#8a7a2a", "#b0642a", "#c9481f", "#e02424"];

/** Opens and closes its content smoothly, whatever its height. */
function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div className="grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none" style={{ gridTemplateRows: open ? "1fr" : "0fr" }}>
      <div className="min-h-0 overflow-hidden" inert={!open}>{children}</div>
    </div>
  );
}

/** A small card pinned to a spot on the map. */
function Callout({ accent, onClose, children }: { accent: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className={`sylo-callout-in relative w-72 overflow-hidden rounded-xl py-2.5 pl-4 pr-8 text-sm ${GLASS}`} style={{ animationDelay: "320ms" }}>
      <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: accent }} />
      <button className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md text-[#7b869c] hover:bg-white/10 hover:text-white" onClick={onClose} aria-label="Close">
        <X className="size-3.5" />
      </button>
      {children}
    </div>
  );
}

function TeamRow({ t, note, onCode }: { t: Team; note: string; onCode: () => void }) {
  return (
    <div className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-sm hover:bg-white/5">
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: t.status === "free" ? "#16c253" : "#ffb020" }} />
      <Link href={`/team/${t.id}`} target="_blank" className="shrink-0 hover:underline">{t.name}</Link>
      <span className="min-w-0 flex-1 truncate text-right text-[13px] text-[#aab3c5]">{note}</span>
      <button className="shrink-0 text-[#7b869c] hover:text-white" aria-label={`Show the code for ${t.name}`} onClick={onCode}>
        <QrCode className="size-4" />
      </button>
    </div>
  );
}

function CaseCard({ c, now, place, teams, picked, onPick, onAssign, onClose, route, entry }: {
  c: Case; now: string; place: string; teams: Team[]; picked: boolean; route: Route | null; entry: string | null;
  onPick: () => void; onAssign: (team: string) => void; onClose: () => void;
}) {
  const kind = KIND[c.kind];
  const free = teams.filter((t) => t.kind === c.team_kind && t.status === "free");
  const suggested = teams.find((t) => t.id === c.suggested_team);
  const [other, setOther] = useState("");
  const team = teams.find((t) => t.id === c.team);
  const critical = c.urgency === 1;
  const waiting = c.status === "open";
  const hex = COLOUR_HEX[c.colour];

  return (
    <div
      onClick={onPick}
      className={`sylo-card-in relative cursor-pointer overflow-hidden rounded-2xl transition-[border-color,background-color] duration-200 ${GLASS} ${picked ? "border-white/40 bg-[#161b27]/85" : "hover:border-white/25"}`}
    >
      {/* The case colour down the edge: the same colour as its pin, its route and the caller's blinking screen.
          While a critical call waits for a team, the edge breathes slowly. */}
      <span className={`absolute inset-y-0 left-0 w-[3px] ${critical && waiting ? "sylo-edge" : ""}`} style={{ background: hex, boxShadow: critical && waiting ? `0 0 12px ${hex}` : undefined }} />
      <div className="flex items-start gap-3 py-3 pl-4 pr-3.5">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-white" style={{ background: hex }}>
          <kind.Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate font-medium leading-tight">{kind.short}{c.code ? <span className="ml-2 rounded px-1.5 py-0.5 font-mono text-[11px] font-bold text-black" style={{ background: hex }}>{c.code}</span> : null}</span>
            <span className={`shrink-0 text-[11px] font-medium uppercase tracking-[0.08em] ${critical ? "text-[#ff6b5e]" : c.urgency === 2 ? "text-[#ffb020]" : "text-[#7b869c]"}`}>{URGENCY[c.urgency]}</span>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[13px] text-[#aab3c5]">
            <span className="truncate">{place}</span>
            <span className="shrink-0 tabular-nums">{ago(c.opened_at, now)}</span>
          </div>
          {/* One line that says where the call stands. */}
          <div className="mt-1.5 flex items-baseline justify-between gap-2 text-[13px]">
            {waiting ? (
              <span className={c.team_kind ? "text-[#e8ebf2]" : "text-[#aab3c5]"}>
                {c.team_kind ? (suggested ? `Waiting · nearest is ${suggested.name}` : `Waiting · no free ${TEAM[c.team_kind].label.toLowerCase()} team`) : "For the control room"}
              </span>
            ) : (
              <>
                <span className="truncate">{team?.name ?? c.team} <span className="text-[#aab3c5]">· {STATUS[c.status].toLowerCase()}</span></span>
                {c.status === "assigned" ? <span className="shrink-0 font-mono tabular-nums text-[#5ee08f]">{minutesText(route?.minutes ?? c.minutes)}</span> : null}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Opened in place: the note, what to do, and how the team is getting there. */}
      <Fold open={picked}>
        <div className="space-y-2.5 border-t border-white/[0.07] px-4 pb-3.5 pt-3 text-sm" onClick={(e) => e.stopPropagation()}>
          {c.note ? <p className="rounded-lg bg-black/30 px-2.5 py-1.5 text-[13px]">{c.note}</p> : null}
          {waiting && c.team_kind ? (
            <>
              {suggested ? (
                <Button className="h-9 w-full bg-[#e23d14] text-white hover:bg-[#c93410]" onClick={() => onAssign(suggested.id)}>
                  Send {suggested.name}
                </Button>
              ) : null}
              {free.filter((t) => t.id !== c.suggested_team).length > 0 ? (
                <div className="flex items-center gap-2">
                  <select className={`${FIELD} min-w-0 flex-1`} value={other} onChange={(e) => setOther(e.target.value)} aria-label="Pick another team">
                    <option value="">Pick another team</option>
                    {free.filter((t) => t.id !== c.suggested_team).map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  {other ? <Button size="sm" variant="outline" className={QUIET} onClick={() => onAssign(other)}>Send</Button> : null}
                </div>
              ) : null}
            </>
          ) : null}
          {waiting && !c.team_kind ? (
            <Button variant="outline" className={`h-9 w-full ${QUIET}`} onClick={onClose}>Close the report</Button>
          ) : null}
          {c.status === "assigned" && entry ? <div className="text-[13px] text-[#aab3c5]">Fastest way in: from {entry}</div> : null}
          {route?.changed_because ? <div className="text-[13px] font-medium text-[#ffb020]">{route.changed_because}</div> : null}
          <div className="flex items-center justify-between text-xs text-[#7b869c]">
            <span>Call <span className="font-mono">{c.id}</span></span>
            <span>Caller&apos;s colour: {c.colour}</span>
          </div>
          {c.wristband ? <div className="text-xs text-[#7b869c]">Wristband <span className="font-mono text-[#aab3c5]">{c.wristband}</span></div> : null}
          {c.flagged ? <div className="rounded-lg bg-[#ffb020]/10 px-2.5 py-1.5 text-[13px] font-medium text-[#ffb020]">This wristband has earlier false alarms. Send help all the same.</div> : null}
        </div>
      </Fold>
    </div>
  );
}

function Legend({ onSite }: { onSite: number | null }) {
  return (
    <div className={`sylo-pop-in mb-2 w-60 space-y-2 rounded-2xl p-3.5 text-[13px] text-[#aab3c5] ${GLASS}`} style={{ transformOrigin: "bottom left" }}>
      <div>
        <div className="flex">
          {HEAT.map((h) => <span key={h} className="h-2.5 flex-1 first:rounded-l-sm last:rounded-r-sm" style={{ background: h }} />)}
        </div>
        <div className="mt-1 flex justify-between text-xs"><span>Calm</span><span>Packed</span></div>
      </div>
      <div className="flex items-center gap-2"><span className="h-3 w-4 rounded-sm border border-[#33425f]" style={{ background: "repeating-linear-gradient(45deg, #131a27 0 2px, #33425f 2px 3px)" }} /> Staff only</div>
      <div className="flex items-center gap-2"><span className="w-4 border-t-2 border-dashed border-[#d9962f]" /> Emergency lane</div>
      <div className="flex items-center gap-2"><span className="h-3 w-4 border-t-[3px] border-[#ff5a1f] bg-[#0c111b]" /> Stage, front edge lit</div>
      <div className="flex items-center gap-2"><span className="mx-[3px] size-2.5 rounded-full border-2 border-[#a3afc6] bg-[#0c111b]" /> Sylo pole</div>
      <div className="flex items-center gap-2"><span className="grid h-3.5 w-6 shrink-0 place-items-center rounded-full bg-[#d92d20] text-[8px] font-bold leading-none text-white">M4</span> Team, by its callsign</div>
      <div className="flex items-center gap-2"><span className="flex h-4 items-center gap-1 rounded-full bg-[#0b0e14] px-1.5 text-[10px] font-semibold text-[#e8ebf2] ring-1 ring-white/15"><span className="size-1.5 rounded-full bg-[#e02424]" />≈ 12,400</span> People in a crowded patch</div>
      <div className="border-t border-white/10 pt-2 text-xs text-[#7b869c]">{onSite === null ? "" : `${onSite.toLocaleString("en-US")} people on site. `}Zoom in to see them. The crowd is simulated.</div>
    </div>
  );
}

/** An invented wristband code for the demo. */
const DEMO_WRISTBAND = "BP-DEMO-41";

/** A code to scan, black on white so every phone camera reads it. */
function CodeTile({ path, note, size = 220 }: { path: string; note?: string; size?: number }) {
  // On the presenter's Mac the page runs on localhost, which no phone can open:
  // NEXT_PUBLIC_PHONE_URL holds the public address the phones use instead.
  const base = process.env.NEXT_PUBLIC_PHONE_URL || (typeof window === "undefined" ? "" : window.location.origin);
  const url = `${base}${path}`;
  return (
    <div className="text-center">
      <div className="inline-block rounded-xl bg-white p-2"><QRCodeSVG value={url} size={size} marginSize={2} /></div>
      <div className="mt-2.5 break-all font-mono text-xs text-[#aab3c5]">{url}</div>
      {note ? <p className="mt-2 text-left text-[13px] text-[#aab3c5]">{note}</p> : null}
    </div>
  );
}

/** A team's code, large, for a phone held up to the screen. */
function CodeSheet({ title, path, onClose }: { title: string; path: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className={`sylo-callout-in rounded-3xl p-6 ${GLASS}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-8">
          <span className="text-base font-medium">{title}</span>
          <button className="grid size-7 place-items-center rounded-md text-[#aab3c5] hover:bg-white/10 hover:text-white" onClick={onClose} aria-label="Close"><X className="size-4" /></button>
        </div>
        <CodeTile path={path} size={260} />
      </div>
    </div>
  );
}
