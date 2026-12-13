"use client";

// The responder page ("Sylo Responder"): one team's phone.
// The map is the whole screen. Over it float two pieces of glass: on top the
// step to follow now, at the bottom a sheet with the case and the one action.
// With no call the map rests on the team's own spot and the sheet lists the
// open calls for this kind of team.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ArrowUp, ArrowUpLeft, ArrowUpRight, ChevronUp, CornerDownLeft, CornerDownRight, CornerUpLeft, CornerUpRight, DoorOpen, Flag, Lightbulb, MapPin, Maximize2, Navigation, TriangleAlert } from "lucide-react";
import type { Case, Colour, Point, Route, State, Team } from "@/lib/shapes";
import { guide, type Step, type Turn } from "@/lib/guidance";
import { SiteMap, type SiteWithGround } from "@/components/map/SiteMap";
import { usePoll } from "@/components/usePoll";
import { assignCase, getSite, setStatus } from "@/components/api";
import { ago, COLOUR_HEX, KIND, minutesText, TEAM, URGENCY } from "@/components/labels";

// The control room's look, word for word (app/hub/page.tsx): the same glass, the same greys, the same labels and buttons.
const GLASS = "border border-white/[0.09] bg-[#10141d]/75 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl";
const MUTED = "text-[#aab3c5]";
const LABEL = "text-[11px] font-medium uppercase tracking-[0.08em] text-[#7b869c]";
const QUIET = "border border-white/10 bg-white/[0.04] text-[#e8ebf2] active:bg-white/10";
/** The one action of a screen: the control room's "Send" button, at thumb size. */
const PRIMARY = "min-h-[56px] w-full rounded-xl bg-[#e23d14] text-[17px] font-semibold text-white transition-[transform,background-color] active:scale-[0.985] active:bg-[#c93410]";
/** The plate an icon stands on, as on the control room's map. */
const PLATE = "grid shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.06] text-[#e8ebf2]";
/** Closer than this, the team stops reading steps and looks for the screen. */
const ARRIVE_M = 30;
/** Text that reads on each case colour in sunlight. */
const INK: { [C in Colour]: string } = { green: "#04140a", orange: "#1a0c00", blue: "#ffffff", magenta: "#ffffff", cyan: "#031418", yellow: "#1a1500", violet: "#ffffff", white: "#0b0e14" };

function lengthOf(points: Point[]): number {
  let m = 0;
  for (let i = 0; i + 1 < points.length; i++) m += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  return m;
}

/** How far a spot is from a line of points, in metres. */
function awayFrom(points: Point[], p: Point): number {
  let best = Infinity;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return best;
}

function round10(m: number): number {
  return Math.max(10, Math.round(m / 10) * 10);
}

/** The way as it was when the team set off (or when it last changed): the steps are read off this, not off what is left. */
const PLAN_KEY = "sylo.plan";
type Plan = { caseId: string; because: string | null; points: Point[]; total: number; steps: Step[] };

export default function Responder() {
  const { id } = useParams<{ id: string }>();
  const [site, setSite] = useState<SiteWithGround | null>(null);
  const { data: state, error } = usePoll<State>("/api/state");
  const alert = useAlert();

  useEffect(() => {
    getSite().then(setSite).catch(() => {});
  }, []);

  const placeName = useMemo(() => {
    const names = new Map((site?.places ?? []).map((p) => [p.id, p.name]));
    return (place: string) => names.get(place) ?? place;
  }, [site]);

  const me = state?.teams.find((t) => t.id === id) ?? null;
  const mine: Case | null = me?.case ? state?.cases.find((c) => c.id === me.case) ?? null : null;
  const open = useMemo(
    () =>
      me
        ? (state?.cases ?? [])
            .filter((c) => c.status === "open" && c.team_kind === me.kind)
            .sort((a, b) => Number(b.suggested_team === me.id) - Number(a.suggested_team === me.id) || a.urgency - b.urgency || a.opened_at.localeCompare(b.opened_at))
        : [],
    [state, me],
  );
  const { data: route } = usePoll<Route>(mine && mine.status === "assigned" ? `/api/cases/${mine.id}/route` : null);

  // One alert for each new thing: a call this team is nearest to, or a call given to it.
  const told = useRef(new Set<string>());
  useEffect(() => {
    const news = [...open.filter((c) => c.suggested_team === id).map((c) => `open:${c.id}`), ...(mine ? [`mine:${mine.id}`] : [])];
    let fresh = false;
    for (const key of news) {
      if (!told.current.has(key)) {
        told.current.add(key);
        fresh = true;
      }
    }
    if (fresh) alert();
  }, [open, mine, id, alert]);

  if (!state || !me) {
    return (
      <div className="grid min-h-dvh place-items-center bg-[#070a10] px-6 text-center text-white">
        <div>
          <p className="text-xl">{!state ? error ?? "Loading…" : `There is no team "${id}".`}</p>
          <Link href="/team" className={`mt-4 inline-block underline ${MUTED}`}>Pick a team</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#070a10] text-[#e8ebf2]">
      <style>{CSS}</style>
      {mine && mine.status !== "closed" ? (
        <OnCall key={mine.id} mine={mine} route={route} site={site} state={state} me={me} placeName={placeName} />
      ) : (
        <Waiting open={open} site={site} state={state} me={me} placeName={placeName} />
      )}
    </div>
  );
}

// --- No call ---------------------------------------------------------------

function Waiting({ open, site, state, me, placeName }: {
  open: Case[]; site: SiteWithGround | null; state: State; me: Team; placeName: (id: string) => string;
}) {
  const [said, setSaid] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const kind = TEAM[me.kind];
  const first = open[0] ?? null;

  async function take(c: Case) {
    setSaid(null);
    const answer = await assignCase(c.id, me.id);
    if (!answer.ok) setSaid(answer.error);
  }

  return (
    <>
      {site ? (
        <SiteMap site={site} state={state} focusTeam={me.id} theme="dark" compact chrome="glass"
          focus={{ key: `rest-${me.id}`, x: me.x, y: me.y, zoom: 3.2, cx: 0.5, cy: first ? 0.34 : 0.46 }}
          lift={first ? 0 : 76}
          className="absolute inset-0 h-full w-full" />
      ) : null}

      <div className="pointer-events-none absolute inset-x-0 top-0 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className={`pointer-events-auto flex items-center gap-3 rounded-2xl px-2.5 py-2 ${GLASS}`}>
          <BackLink />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[15px] font-medium leading-tight">
              <span className="relative grid size-2.5 place-items-center">
                <span className="rs-breathe absolute inset-0 rounded-full bg-[#34d27b]" />
                <span className="size-1.5 rounded-full bg-[#34d27b]" />
              </span>
              Standing by
            </div>
            <div className={`truncate text-[13px] ${MUTED}`}>{placeName(me.place)}</div>
          </div>
          <span className="flex shrink-0 items-center gap-2 pr-1"><span className="text-[13px] text-[#aab3c5]">{me.name}</span><TeamChip id={me.id} hex={kind.hex} /></span>
        </div>
      </div>

      {first ? (
        <div key={first.id} className={`rs-sheet-in absolute inset-x-0 bottom-0 overflow-hidden rounded-t-3xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 ${GLASS}`}>
          <span className={`absolute inset-y-0 left-0 w-[3px] ${first.urgency === 1 ? "rs-edge" : ""}`} style={{ background: COLOUR_HEX[first.colour] }} />
          <CallRow c={first} me={me} now={state.now} placeName={placeName} />
          <button onClick={() => take(first)} className={`mt-4 ${PRIMARY}`}>
            Accept the call
          </button>
          {open.length > 1 ? (
            <>
              <button onClick={() => setMore(!more)} className={`mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 text-sm font-medium ${MUTED}`}>
                {open.length - 1} more open {open.length === 2 ? "call" : "calls"}
                <ChevronUp className={`size-4 transition-transform duration-300 ${more ? "rotate-180" : ""}`} aria-hidden />
              </button>
              <Fold open={more}>
                <div className="max-h-[40dvh] space-y-2 overflow-y-auto pb-1">
                  {open.slice(1).map((c) => (
                    <div key={c.id} className="relative flex items-center gap-3 overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.03] py-2.5 pl-4 pr-2.5">
                      <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: COLOUR_HEX[c.colour] }} />
                      <div className="min-w-0 flex-1"><CallRow c={c} me={me} now={state.now} placeName={placeName} small /></div>
                      <button onClick={() => take(c)} className={`min-h-[44px] shrink-0 rounded-lg px-3.5 text-sm font-medium ${QUIET}`}>Accept</button>
                    </div>
                  ))}
                </div>
              </Fold>
            </>
          ) : null}
          {said ? <Refused text={said} /> : null}
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className={`rounded-2xl px-4 py-3 text-center text-[13px] ${MUTED} ${GLASS}`}>No open calls. Keep this page open; a call sounds when it comes.</div>
        </div>
      )}
    </>
  );
}

function CallRow({ c, me, now, placeName, small }: { c: Case; me: Team; now: string; placeName: (id: string) => string; small?: boolean }) {
  const k = KIND[c.kind];
  const hex = COLOUR_HEX[c.colour];
  const critical = c.urgency === 1;
  return (
    <div className="flex items-start gap-3">
      <span className={`mt-0.5 grid shrink-0 place-items-center rounded-full ${small ? "size-8" : "size-10"}`} style={{ background: hex, color: INK[c.colour] }}>
        <k.Icon className={small ? "size-4" : "size-5"} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className={`truncate font-medium leading-tight ${small ? "text-[15px]" : "text-lg"}`}>{k.short}</span>
          <span className={`shrink-0 text-[11px] font-medium uppercase tracking-[0.08em] ${critical ? "text-[#ff6b5e]" : c.urgency === 2 ? "text-[#ffb020]" : "text-[#7b869c]"}`}>{URGENCY[c.urgency]}</span>
        </div>
        <div className={`mt-0.5 flex items-baseline justify-between gap-2 text-[13px] ${MUTED}`}>
          <span className="truncate">{placeName(c.place)}</span>
          <span className="shrink-0 tabular-nums">{ago(c.opened_at, now)}</span>
        </div>
        {!small ? (
          <div className="mt-2 flex items-center justify-between gap-2 text-[13px]">
            <span className={c.suggested_team === me.id ? "text-[#e8ebf2]" : MUTED}>{c.suggested_team === me.id ? "You are the nearest free team" : "Another team is nearer"}</span>
            <Code c={c} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The match code as the control room shows it: a tag in the case's colour. */
function Code({ c, large }: { c: Case; large?: boolean }) {
  return (
    <span className={`inline-block shrink-0 whitespace-nowrap rounded-md font-mono font-bold tabular-nums ${large ? "px-2.5 py-1 text-[30px] leading-none" : "px-1.5 py-0.5 text-[13px]"}`}
      style={{ background: COLOUR_HEX[c.colour], color: INK[c.colour] }}>
      {c.code}
    </span>
  );
}

// --- On a call -------------------------------------------------------------

function OnCall({ mine, route, site, state, me, placeName }: {
  mine: Case; route: Route | null; site: SiteWithGround | null; state: State; me: Team; placeName: (id: string) => string;
}) {
  const [note, setNote] = useState("");
  const [falseAlarm, setFalseAlarm] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [wide, setWide] = useState(false); // the whole site instead of the way ahead
  const [pulled, setPulled] = useState<{ status: string; open: boolean } | null>(null); // the sheet, once the team has moved it by hand
  // The plan is kept for this tab, so a reload goes on with the same steps.
  const [plan, setPlan] = useState<Plan | null>(() => {
    try {
      const kept = JSON.parse(sessionStorage.getItem(PLAN_KEY) ?? "null") as Plan | null;
      return kept && kept.caseId === mine.id && Array.isArray(kept.points) && Array.isArray(kept.steps) ? kept : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      if (plan) sessionStorage.setItem(PLAN_KEY, JSON.stringify(plan));
    } catch {
      // A phone that refuses storage only loses the reload case.
    }
  }, [plan]);
  const k = KIND[mine.kind];
  const hex = COLOUR_HEX[mine.colour];
  const ink = INK[mine.colour];
  const going = mine.status === "assigned";
  const expanded = pulled?.status === mine.status ? pulled.open : !going; // a new stage of the case starts the sheet afresh

  // The steps are read off the way as it was at the start. A new plan is made
  // only when the way really changed: the server said so, or the team is off the old line.
  if (going && route && site && route.points.length > 1) {
    const left = lengthOf(route.points);
    const stale =
      !plan ||
      plan.caseId !== mine.id ||
      (route.changed_because !== null && route.changed_because !== plan.because) ||
      awayFrom(plan.points, route.points[0]) > 30 ||
      left > plan.total + 20;
    if (stale) {
      // A team that has left its post (a changed way, a reload mid-way) is not told to leave it again.
      const post = site.places.find((p) => p.id === me.place);
      const start = route.points[0];
      const atPost = post ? start.x >= post.x - 15 && start.x <= post.x + post.width + 15 && start.y >= post.y - 15 && start.y <= post.y + post.height + 15 : false;
      const underway = (plan !== null && plan.caseId === mine.id) || !atPost;
      setPlan({ caseId: mine.id, because: route.changed_because, points: route.points, total: left, steps: guide(site, route.points, { underway }) });
    }
  }

  const left = route ? lengthOf(route.points) : null;
  const walked = plan && left !== null ? Math.max(0, plan.total - left) : 0;
  const steps = plan?.steps ?? [];
  let at = 0;
  for (let i = 0; i < steps.length; i++) if (steps[i].from <= walked) at = i;
  const now = steps[at] ?? null;
  const next = steps[at + 1] ?? null;
  const arriving = going && left !== null && left <= ARRIVE_M;
  const share = plan && plan.total > 0 ? Math.min(1, walked / plan.total) : 0;

  async function step(status: "with_person" | "closed") {
    setSaid(null);
    const answer = await setStatus(mine.id, status, status === "closed" ? note.trim() || undefined : undefined, status === "closed" && falseAlarm);
    if (!answer.ok) setSaid(answer.error);
  }

  // A drag up opens the sheet, a drag down closes it, a tap turns it over.
  const grab = useRef<number | null>(null);
  const handle = {
    onPointerDown: (e: React.PointerEvent) => { grab.current = e.clientY; },
    onPointerUp: (e: React.PointerEvent) => {
      if (grab.current === null) return;
      const dy = e.clientY - grab.current;
      grab.current = null;
      setPulled({ status: mine.status, open: dy < -20 ? true : dy > 20 ? false : !expanded });
    },
  };

  return (
    <>
      {site ? (
        <SiteMap site={site} state={state} route={going ? route : null} selectedCase={mine.id} focusTeam={me.id} theme="dark" compact chrome="glass"
          follow={going && !wide}
          focus={going ? null : { key: `with-${mine.id}`, x: mine.x, y: mine.y, zoom: 4, cx: 0.5, cy: 0.3 }}
          className="absolute inset-0 h-full w-full" />
      ) : null}
      {/* The case colour along the top edge, so the team never mixes two cases up. */}
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: hex }} />

      {/* The step to follow now */}
      <div className="pointer-events-none absolute inset-x-0 top-0 p-3 pt-[max(0.9rem,env(safe-area-inset-top))]">
        {!going ? (
          <div className={`rs-swap pointer-events-auto relative flex items-center gap-3 overflow-hidden rounded-2xl py-3 pl-4 pr-3.5 ${GLASS}`}>
            <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: hex }} />
            <span className="grid size-10 shrink-0 place-items-center rounded-full" style={{ background: hex, color: ink }}><k.Icon className="size-5" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <div className="text-lg font-medium leading-tight">You are with the person</div>
              <div className={`truncate text-[13px] ${MUTED}`}>{k.short} · {placeName(mine.place)}</div>
            </div>
          </div>
        ) : arriving ? (
          <div key="arrive" className="rs-swap pointer-events-auto rounded-2xl border border-black/10 px-4 py-3 shadow-[0_8px_32px_rgba(0,0,0,0.45)]" style={{ background: hex, color: ink }}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] opacity-75">You are close · {round10(left ?? 0)} m</div>
            <div className="mt-1 flex items-end justify-between gap-3">
              <div className="text-[23px] font-semibold leading-[1.1]">Look for a {mine.colour} screen</div>
              <div className="shrink-0 whitespace-nowrap rounded-md border border-current/30 px-2 py-0.5 font-mono text-[28px] font-bold leading-none tabular-nums">{mine.code}</div>
            </div>
          </div>
        ) : (
          <div className={`pointer-events-auto relative overflow-hidden rounded-2xl ${GLASS}`}>
            <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: hex }} />
            <div className="flex items-start gap-3 py-3 pl-4 pr-3.5">
              <span key={`i${at}`} className={`rs-swap mt-0.5 size-12 ${PLATE}`}>
                <TurnArrow turn={now?.turn ?? "straight"} kind={now?.kind ?? "go"} className="size-7" />
              </span>
              <div className="min-w-0 flex-1">
                <div key={`t${at}`} className="rs-swap text-[19px] font-medium leading-[1.2]">{now ? plain(now.text) : "Finding the way…"}</div>
                {now?.pole ? (
                  <div key={`p${at}`} className="rs-swap mt-1 flex items-center gap-1.5 text-[13px] font-medium" style={{ color: hex }}>
                    <Lightbulb className="size-3.5 shrink-0" aria-hidden /> Follow the lights to pole {now.pole}
                  </div>
                ) : null}
                {next ? (
                  <div key={`n${at}`} className={`rs-swap mt-1.5 flex items-start gap-1.5 text-[13px] leading-snug ${MUTED}`}>
                    <TurnArrow turn={next.turn ?? "straight"} kind={next.kind} className="mt-px size-4 shrink-0 text-[#7b869c]" />
                    <span><span className="font-medium tabular-nums text-[#e8ebf2]">In {round10(next.from - walked)} m</span> · {plain(next.text)}</span>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="h-[2px] bg-white/[0.08]">
              <div className="h-full origin-left transition-transform duration-1000 ease-linear" style={{ background: hex, transform: `scaleX(${share})` }} />
            </div>
          </div>
        )}
        {going && route?.changed_because ? (
          <div key={route.changed_because} className="rs-notice mt-2 flex items-start gap-2 rounded-xl border border-[#ffb020]/40 bg-[#2a1f08]/90 px-3.5 py-2.5 text-[13px] font-medium leading-snug text-[#ffb020] shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Route changed: {route.changed_because}</span>
          </div>
        ) : null}
        {going ? (
          <div className="mt-2 flex justify-between">
            <span className="pointer-events-auto"><BackLink glass /></span>
            <button onClick={() => setWide(!wide)} className={`pointer-events-auto flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium ${GLASS}`}>
              {wide ? <Navigation className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
              {wide ? "My way" : "Whole site"}
            </button>
          </div>
        ) : null}
      </div>

      {/* The case */}
      <div className={`rs-sheet-in absolute inset-x-0 bottom-0 overflow-hidden rounded-t-3xl ${GLASS}`}>
        <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: hex }} />
        <button {...handle} aria-label={expanded ? "Show less" : "Show more"} aria-expanded={expanded}
          className="block w-full touch-none px-4 pb-2 pt-2.5 text-left">
          <span className="mx-auto mb-2.5 block h-1 w-10 rounded-full bg-white/25" />
          <span className="flex items-end gap-3">
            <span className="min-w-0 flex-1">
              <span className={`block ${LABEL}`}>{k.short} · {URGENCY[mine.urgency]}</span>
              <span className="mt-1 block text-[26px] font-semibold leading-none tabular-nums">
                {going ? (
                  <>
                    {minutesText(route?.minutes ?? mine.minutes) || "…"}
                    {left !== null ? <span className={`ml-2 text-base font-medium ${MUTED}`}>{round10(left)} m</span> : null}
                  </>
                ) : (
                  "With the person"
                )}
              </span>
              <span className={`mt-1.5 block truncate text-[13px] ${MUTED}`}>{placeName(mine.place)}</span>
            </span>
            <span className="shrink-0 text-right">
              <span className={`mb-1 block ${LABEL}`}>Match code</span>
              <Code c={mine} large />
            </span>
          </span>
        </button>

        <Fold open={expanded}>
          <div className="max-h-[46dvh] space-y-2.5 overflow-y-auto px-4 pb-1 pt-1">
            {going && route ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-2.5 text-sm">
                <DoorOpen className={`size-5 shrink-0 ${MUTED}`} aria-hidden />
                <span>Fastest way in: from <span className="font-medium text-white">{placeName(route.entry)}</span>{route.metres_in > 0 ? `, ${route.metres_in} m in` : ""}</span>
              </div>
            ) : null}
            {mine.note ? <p className="rounded-lg bg-black/30 px-3 py-2 text-sm">{mine.note}</p> : null}
            {mine.flagged ? (
              <p className="rounded-lg bg-[#ffb020]/10 px-3 py-2 text-[13px] font-medium text-[#ffb020]">This wristband has earlier false alarms. Respond as usual.</p>
            ) : null}
            {going && steps.length > 0 ? (
              <ol className="relative py-1">
                {steps.map((s, i) => (
                  <li key={i} className={`flex items-start gap-3 py-1.5 transition-opacity duration-500 ${i < at ? "opacity-40" : ""}`}>
                    <span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border transition-colors duration-500 ${i === at ? "border-transparent text-white" : "border-white/10 bg-white/[0.04] text-[#aab3c5]"}`}
                      style={i === at ? { background: "#e23d14" } : undefined}>
                      <TurnArrow turn={s.turn ?? "straight"} kind={s.kind} className="size-4" />
                    </span>
                    <span className={`text-sm leading-snug ${i === at ? "font-medium text-white" : "text-[#aab3c5]"}`}>
                      {s.text}
                      {s.pole ? <span className="block text-[12px] text-[#7b869c]">Pole {s.pole}</span> : null}
                    </span>
                  </li>
                ))}
              </ol>
            ) : null}
            {!going ? (
              <>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)"
                  className="min-h-[48px] w-full rounded-lg border border-white/10 bg-white/[0.06] px-3 text-base text-[#e8ebf2] outline-none placeholder:text-[#7b869c] focus-visible:border-white/40" />
                <label className="flex min-h-[48px] items-center gap-3 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-sm">
                  <input type="checkbox" checked={falseAlarm} onChange={(e) => setFalseAlarm(e.target.checked)} className="size-5 accent-[#e23d14]" />
                  False alarm: nobody needed help
                </label>
              </>
            ) : null}
          </div>
        </Fold>

        <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
          {going ? (
            <button onClick={() => step("with_person")} className={PRIMARY}>
              I am with the person
            </button>
          ) : (
            <button onClick={() => step("closed")} className={PRIMARY}>
              Close the case
            </button>
          )}
          {said ? <Refused text={said} /> : null}
        </div>
      </div>
    </>
  );
}

/** A step's words without the full stop, for the large line. */
function plain(text: string): string {
  return text.replace(/\.$/, "");
}

/** The arrow for a step: which way to turn where it starts, a door for going in, a pin for the person. */
function TurnArrow({ turn, kind, className }: { turn: Turn; kind: Step["kind"]; className?: string }) {
  const Icon =
    kind === "leave" ? Flag
    : kind === "arrive" || turn === "arrive" ? MapPin
    : turn === "sharp-left" ? CornerDownLeft
    : turn === "sharp-right" ? CornerDownRight
    : turn === "left" ? CornerUpLeft
    : turn === "right" ? CornerUpRight
    : turn === "slight-left" ? ArrowUpLeft
    : turn === "slight-right" ? ArrowUpRight
    : kind === "enter" ? DoorOpen
    : ArrowUp;
  return <Icon className={className} strokeWidth={2} aria-hidden />;
}

/** Opens and closes its content smoothly, whatever its height. */
function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div className="rs-fold grid" style={{ gridTemplateRows: open ? "1fr" : "0fr" }} aria-hidden={!open}>
      <div className="min-h-0 overflow-hidden" style={{ visibility: open ? "visible" : "hidden", transition: "visibility 0s linear " + (open ? "0s" : "320ms") }}>{children}</div>
    </div>
  );
}

function Refused({ text }: { text: string }) {
  return <p className="rs-swap mt-3 rounded-lg border border-[#ff6b5e]/30 bg-[#ff6b5e]/10 px-3 py-2 text-[13px] text-[#ff9d94]">{text}</p>;
}

/** The team's callsign chip, as on the control room's map: "M4" on the kind's colour. */
function TeamChip({ id, hex }: { id: string; hex: string }) {
  const n = id.match(/(\d+)$/)?.[1] ?? "";
  const sign = (id.startsWith("steward") ? "ST" : id[0]?.toUpperCase() ?? "") + n;
  return <span className="grid h-6 min-w-9 shrink-0 place-items-center rounded-full px-2 text-[11px] font-bold tabular-nums text-white ring-1 ring-white/25" style={{ background: hex }}>{sign}</span>;
}

function BackLink({ glass }: { glass?: boolean }) {
  return (
    <Link href="/team" aria-label="All teams" className={`grid size-11 shrink-0 place-items-center rounded-full text-[#aab3c5] ${glass ? GLASS : "border border-white/10 bg-white/[0.04]"}`}>
      <ArrowLeft className="size-[18px]" />
    </Link>
  );
}

const CSS = `
@keyframes rs-swap { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes rs-sheet-in { from { transform: translateY(100%); } to { transform: none; } }
@keyframes rs-breathe { 0%, 100% { opacity: 0.55; transform: scale(1); } 50% { opacity: 0; transform: scale(2.4); } }
@keyframes rs-notice { 0% { opacity: 0; transform: translateY(-6px); } 4%, 88% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-6px); visibility: hidden; } }
.rs-swap { animation: rs-swap 320ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.rs-sheet-in { animation: rs-sheet-in 420ms cubic-bezier(0.2, 0.9, 0.25, 1) both; }
.rs-breathe { animation: rs-breathe 2.6s ease-out infinite; }
@keyframes rs-edge { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
.rs-edge { animation: rs-edge 2.4s ease-in-out infinite; }
.rs-notice { animation: rs-notice 9s ease-out both; }
.rs-fold { transition: grid-template-rows 320ms cubic-bezier(0.2, 0.8, 0.2, 1); }
@media (prefers-reduced-motion: reduce) {
  .rs-swap, .rs-sheet-in, .rs-breathe, .rs-edge { animation: none; }
  .rs-notice { animation-duration: 9s; animation-timing-function: step-end; }
  .rs-fold { transition: none; }
}
`;

/**
 * A short double beep made in code (no sound file). Phones only let a page make sound after a first touch, so
 * the sound is unlocked on the first tap anywhere.
 */
function useAlert(): () => void {
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => {
    const unlock = () => {
      if (!audio.current) {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctx) audio.current = new Ctx();
      }
      audio.current?.resume().catch(() => {});
    };
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  return useMemo(
    () => () => {
      const ctx = audio.current;
      if (!ctx || ctx.state !== "running") return;
      for (const at of [0, 0.28]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
        gain.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.2);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + at);
        osc.stop(ctx.currentTime + at + 0.22);
      }
    },
    [],
  );
}
