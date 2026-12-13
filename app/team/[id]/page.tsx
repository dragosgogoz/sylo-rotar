"use client";

// The responder page ("Sylo Responder"): one team's phone.
// The map is the whole screen. Over it float two pieces of glass: on top the
// step to follow now, at the bottom a sheet with the case and the one action.
// With no call the map rests on the team's own spot and the sheet lists the
// open calls for this kind of team.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ArrowUp, ChevronUp, DoorOpen, Flag, MapPin, Maximize2, Navigation, TriangleAlert } from "lucide-react";
import type { Case, Colour, Point, Route, State, Team } from "@/lib/shapes";
import { guide, type Step } from "@/lib/guidance";
import { SiteMap, type SiteWithGround } from "@/components/map/SiteMap";
import { usePoll } from "@/components/usePoll";
import { assignCase, getSite, setStatus } from "@/components/api";
import { ago, COLOUR_HEX, KIND, minutesText, TEAM, URGENCY } from "@/components/labels";

const GLASS = "border border-white/[0.09] bg-[#10141d]/80 shadow-[0_8px_32px_rgba(0,0,0,0.5)] backdrop-blur-xl";
const MUTED = "text-[#9aa5ba]";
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
    <div className="fixed inset-0 overflow-hidden bg-[#070a10] text-white">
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
        <div className={`pointer-events-auto flex items-center gap-3 rounded-2xl px-3 py-2.5 ${GLASS}`}>
          <BackLink />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[15px] font-semibold leading-tight">
              <span className="relative grid size-2.5 place-items-center">
                <span className="rs-breathe absolute inset-0 rounded-full bg-[#34d27b]" />
                <span className="size-1.5 rounded-full bg-[#34d27b]" />
              </span>
              Standing by
            </div>
            <div className={`truncate text-sm ${MUTED}`}>{placeName(me.place)}</div>
          </div>
          <TeamChip name={me.name} hex={kind.hex} />
        </div>
      </div>

      {first ? (
        <div key={first.id} className={`rs-sheet-in absolute inset-x-0 bottom-0 rounded-t-[28px] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 ${GLASS}`}>
          <CallRow c={first} me={me} now={state.now} placeName={placeName} />
          <button onClick={() => take(first)} className="mt-4 min-h-[64px] w-full rounded-2xl bg-white text-xl font-extrabold text-black transition-transform active:scale-[0.98]">
            Accept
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
                    <div key={c.id} className="flex items-center gap-3 rounded-2xl bg-white/[0.05] p-3">
                      <div className="min-w-0 flex-1"><CallRow c={c} me={me} now={state.now} placeName={placeName} small /></div>
                      <button onClick={() => take(c)} className="min-h-[48px] shrink-0 rounded-xl bg-white/[0.12] px-4 font-semibold active:scale-[0.98]">Accept</button>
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
          <div className={`rounded-2xl px-4 py-3 text-center text-sm ${MUTED} ${GLASS}`}>No open calls. Keep this page open; a call sounds when it comes.</div>
        </div>
      )}
    </>
  );
}

function CallRow({ c, me, now, placeName, small }: { c: Case; me: Team; now: string; placeName: (id: string) => string; small?: boolean }) {
  const k = KIND[c.kind];
  const hex = COLOUR_HEX[c.colour];
  return (
    <div className="flex items-center gap-3">
      <span className={`grid shrink-0 place-items-center rounded-full ${small ? "size-10" : "size-12"}`} style={{ background: hex, color: INK[c.colour] }}>
        <k.Icon className={small ? "size-5" : "size-6"} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        {!small && (c.suggested_team === me.id || c.urgency === 1) ? (
          <div className="mb-0.5 text-xs font-bold uppercase tracking-[0.14em]">
            {c.urgency === 1 ? <span className="text-[#ff8f8f]">{URGENCY[1]}</span> : null}
            {c.urgency === 1 && c.suggested_team === me.id ? <span className="text-white/40"> · </span> : null}
            {c.suggested_team === me.id ? "You are nearest" : null}
          </div>
        ) : null}
        {small && c.urgency === 1 ? <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#ff8f8f]">{URGENCY[1]}</div> : null}
        <div className={`${small ? "text-base" : "text-xl"} font-bold leading-tight`}>{k.short}</div>
        <div className={`truncate text-sm ${MUTED}`}>
          {placeName(c.place)} · {ago(c.opened_at, now)}
        </div>
      </div>
      {!small ? <span className="font-mono text-2xl font-black tabular-nums" style={{ color: hex }}>{c.code}</span> : null}
    </div>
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
    if (stale) setPlan({ caseId: mine.id, because: route.changed_because, points: route.points, total: left, steps: guide(site, route.points) });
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
          <div className={`rs-swap pointer-events-auto flex items-center gap-3 rounded-[22px] px-4 py-3.5 ${GLASS}`}>
            <span className="grid size-11 shrink-0 place-items-center rounded-full" style={{ background: hex, color: ink }}><k.Icon className="size-6" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <div className="text-xl font-bold leading-tight">You are with the person</div>
              <div className={`truncate text-sm ${MUTED}`}>{k.short} · {placeName(mine.place)}</div>
            </div>
          </div>
        ) : arriving ? (
          <div key="arrive" className="rs-swap pointer-events-auto rounded-[22px] px-4 py-3.5 shadow-[0_8px_32px_rgba(0,0,0,0.5)]" style={{ background: hex, color: ink }}>
            <div className="text-[13px] font-bold uppercase tracking-[0.16em] opacity-80">You are close · {round10(left ?? 0)} m</div>
            <div className="mt-0.5 flex items-end justify-between gap-3">
              <div className="text-[26px] font-extrabold leading-[1.05]">Look for a {mine.colour.toUpperCase()} screen</div>
              <div className="shrink-0 whitespace-nowrap font-mono text-[34px] font-black leading-none tabular-nums">{mine.code}</div>
            </div>
          </div>
        ) : (
          <div className={`pointer-events-auto overflow-hidden rounded-[22px] ${GLASS}`}>
            <div className="flex items-start gap-3 px-4 pb-3 pt-3.5">
              <span key={`i${at}`} className="rs-swap mt-0.5 grid size-11 shrink-0 place-items-center rounded-full bg-white text-black">
                <StepIcon kind={now?.kind ?? "go"} className="size-6" />
              </span>
              <div className="min-w-0 flex-1">
                <div key={`t${at}`} className="rs-swap text-[21px] font-bold leading-[1.15]">{now ? plain(now.text) : "Finding the way…"}</div>
                {next ? (
                  <div key={`n${at}`} className={`rs-swap mt-1 text-sm leading-snug ${MUTED}`}>
                    <span className="font-semibold text-white/80">In {round10(next.from - walked)} m</span> · {plain(next.text)}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="h-[3px] bg-white/[0.08]">
              <div className="h-full origin-left transition-transform duration-1000 ease-linear" style={{ background: hex, transform: `scaleX(${share})` }} />
            </div>
          </div>
        )}
        {going && route?.changed_because ? (
          <div key={route.changed_because} className="rs-notice mt-2 flex items-start gap-2 rounded-2xl bg-[#ffb020] px-3.5 py-2.5 text-[15px] font-semibold leading-snug text-black shadow-lg">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>Route changed: {route.changed_because}</span>
          </div>
        ) : null}
        {going ? (
          <div className="mt-2 flex justify-between">
            <span className="pointer-events-auto"><BackLink glass /></span>
            <button onClick={() => setWide(!wide)} className={`pointer-events-auto flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold ${GLASS}`}>
              {wide ? <Navigation className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
              {wide ? "My way" : "Whole site"}
            </button>
          </div>
        ) : null}
      </div>

      {/* The case */}
      <div className={`rs-sheet-in absolute inset-x-0 bottom-0 rounded-t-[28px] ${GLASS}`}>
        <button {...handle} aria-label={expanded ? "Show less" : "Show more"} aria-expanded={expanded}
          className="block w-full touch-none px-4 pb-2 pt-2.5 text-left">
          <span className="mx-auto mb-2.5 block h-1 w-10 rounded-full bg-white/25" />
          <span className="flex items-center gap-3">
            <span className="min-w-0 flex-1">
              <span className={`block text-xs font-semibold uppercase tracking-[0.14em] ${MUTED}`}>{k.short}</span>
              <span className="mt-0.5 block text-[28px] font-extrabold leading-none tabular-nums">
                {going ? (
                  <>
                    {minutesText(route?.minutes ?? mine.minutes) || "…"}
                    {left !== null ? <span className={`ml-2 text-lg font-semibold ${MUTED}`}>{round10(left)} m</span> : null}
                  </>
                ) : (
                  "With the person"
                )}
              </span>
              <span className={`mt-1 block truncate text-sm ${MUTED}`}>{placeName(mine.place)}</span>
            </span>
            <span className="shrink-0 text-right">
              <span className={`block text-[10px] font-semibold uppercase tracking-[0.18em] ${MUTED}`}>Match code</span>
              <span className="block whitespace-nowrap font-mono text-[44px] font-black leading-none tabular-nums" style={{ color: hex }}>{mine.code}</span>
            </span>
          </span>
        </button>

        <Fold open={expanded}>
          <div className="max-h-[46dvh] space-y-2.5 overflow-y-auto px-4 pb-1 pt-1">
            {going && route ? (
              <div className="flex items-center gap-2.5 rounded-2xl bg-white/[0.05] px-3.5 py-3 text-[15px]">
                <DoorOpen className={`size-5 shrink-0 ${MUTED}`} aria-hidden />
                <span>Enter from <b>{placeName(route.entry)}</b>{route.metres_in > 0 ? `, ${route.metres_in} m in` : ""}</span>
              </div>
            ) : null}
            {mine.note ? <p className="rounded-2xl bg-white/[0.05] px-3.5 py-3 text-[15px]">{mine.note}</p> : null}
            {mine.flagged ? (
              <p className="rounded-2xl bg-[#3a2a08] px-3.5 py-3 text-[15px] text-[#ffd27a]">This wristband has earlier false alarms. Respond as usual.</p>
            ) : null}
            {going && steps.length > 0 ? (
              <ol className="relative py-1">
                {steps.map((s, i) => (
                  <li key={i} className={`flex items-start gap-3 py-1.5 transition-opacity duration-500 ${i < at ? "opacity-40" : ""}`}>
                    <span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full transition-colors duration-500 ${i === at ? "bg-white text-black" : "bg-white/[0.08] text-white/70"}`}>
                      <StepIcon kind={s.kind} className="size-4" />
                    </span>
                    <span className={`text-[15px] leading-snug ${i === at ? "font-semibold text-white" : "text-white/75"}`}>{s.text}</span>
                  </li>
                ))}
              </ol>
            ) : null}
            {!going ? (
              <>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)"
                  className="min-h-[52px] w-full rounded-2xl bg-white/[0.06] px-4 text-lg text-white outline-none ring-1 ring-white/10 placeholder:text-[#7b869c] focus:ring-white/30" />
                <label className="flex min-h-[52px] items-center gap-3 rounded-2xl bg-white/[0.06] px-4 text-[15px] ring-1 ring-white/10">
                  <input type="checkbox" checked={falseAlarm} onChange={(e) => setFalseAlarm(e.target.checked)} className="size-5 accent-[#ffb020]" />
                  False alarm: nobody needed help
                </label>
              </>
            ) : null}
          </div>
        </Fold>

        <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
          {going ? (
            <button onClick={() => step("with_person")} className="min-h-[64px] w-full rounded-2xl bg-white text-xl font-extrabold text-black transition-transform active:scale-[0.98]">
              I am with the person
            </button>
          ) : (
            <button onClick={() => step("closed")} className="min-h-[64px] w-full rounded-2xl bg-[#16c253] text-xl font-extrabold text-black transition-transform active:scale-[0.98]">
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

function StepIcon({ kind, className }: { kind: Step["kind"]; className?: string }) {
  const Icon = kind === "leave" ? Flag : kind === "enter" ? DoorOpen : kind === "arrive" ? MapPin : ArrowUp;
  return <Icon className={className} aria-hidden />;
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
  return <p className="rs-swap mt-3 rounded-2xl bg-[#3b1212] px-4 py-3 text-[#ffb4b4]">{text}</p>;
}

function TeamChip({ name, hex }: { name: string; hex: string }) {
  return <span className="shrink-0 rounded-full px-3 py-1 text-sm font-bold text-white" style={{ background: hex }}>{name}</span>;
}

function BackLink({ glass }: { glass?: boolean }) {
  return (
    <Link href="/team" aria-label="All teams" className={`grid size-11 shrink-0 place-items-center rounded-full ${glass ? GLASS : "bg-white/[0.07]"}`}>
      <ArrowLeft className="size-5" />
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
.rs-notice { animation: rs-notice 9s ease-out both; }
.rs-fold { transition: grid-template-rows 320ms cubic-bezier(0.2, 0.8, 0.2, 1); }
@media (prefers-reduced-motion: reduce) {
  .rs-swap, .rs-sheet-in, .rs-breathe { animation: none; }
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
