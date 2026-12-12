"use client";

// The responder page ("Sylo Responder"): one team's phone. Dark, big type.
// With no call it waits, and lists the open calls for this kind of team; the
// team can take one itself. With a call it shows the way and the time.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ArrowUp, CornerUpLeft, CornerUpRight, MapPin, Maximize2, Navigation } from "lucide-react";
import type { Case, Route, State } from "@/lib/shapes";
import { SiteMap, type SiteWithGround } from "@/components/map/SiteMap";
import { usePoll } from "@/components/usePoll";
import { assignCase, getSite, setStatus } from "@/components/api";
import { routeSteps, stepWords } from "@/components/steps";
import { ago, COLOUR_HEX, KIND, minutesText, TEAM, URGENCY } from "@/components/labels";

export default function Responder() {
  const { id } = useParams<{ id: string }>();
  const [site, setSite] = useState<SiteWithGround | null>(null);
  const { data: state, error } = usePoll<State>("/api/state");
  const [said, setSaid] = useState<string | null>(null);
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

  async function take(c: Case) {
    setSaid(null);
    const answer = await assignCase(c.id, id);
    if (!answer.ok) setSaid(answer.error);
  }

  if (!state) return <Shell><p className="mt-10 text-xl">{error ?? "Loading…"}</p></Shell>;
  if (!me) {
    return (
      <Shell>
        <p className="mt-10 text-xl">There is no team &quot;{id}&quot;.</p>
        <Link href="/team" className="mt-4 inline-block underline">Pick a team</Link>
      </Shell>
    );
  }

  const kind = TEAM[me.kind];

  // On a call
  if (mine && mine.status !== "closed") {
    return <OnCall mine={mine} route={route} site={site} state={state} teamId={me.id} placeName={placeName} />;
  }

  // Waiting
  return (
    <Shell team={me.name} hex={kind.hex}>
      {open.length === 0 ? (
        <>
          <p className="mt-6 text-3xl font-bold">Waiting for a call</p>
          <p className="mt-2 text-[#aab3c5]">At {placeName(me.place)}. Keep this page open.</p>
        </>
      ) : (
        <>
          <p className="mt-4 text-2xl font-bold">{open.length === 1 ? "1 open call" : `${open.length} open calls`}</p>
          <div className="mt-3 space-y-3">
            {open.map((c) => {
              const k = KIND[c.kind];
              const nearest = c.suggested_team === me.id;
              return (
                <div key={c.id} className={`rounded-2xl bg-[#1c2230] p-4 ring-1 ${nearest ? "ring-2 ring-white" : "ring-[#2f3850]"}`}>
                  {nearest ? <div className="mb-2 inline-block rounded-full bg-white px-2.5 py-0.5 text-sm font-bold text-black">You are nearest</div> : null}
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full text-white" style={{ background: COLOUR_HEX[c.colour] }}>
                      <k.Icon className="size-5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xl font-bold leading-tight">{k.short}</div>
                      <div className="text-[#aab3c5]">{placeName(c.place)} · {ago(c.opened_at, state.now)}</div>
                      <div className={c.urgency === 1 ? "font-semibold text-[#ff8f8f]" : "text-[#aab3c5]"}>{URGENCY[c.urgency]}</div>
                    </div>
                  </div>
                  <button onClick={() => take(c)} className="mt-3 min-h-[60px] w-full rounded-xl bg-[#e23d14] text-xl font-bold text-white active:scale-[0.99]">
                    Take this case
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
      {said ? <p className="mt-4 rounded-xl bg-[#3b1212] px-4 py-3 text-[#ffb4b4]">{said}</p> : null}
      {site ? (
        <div className="mt-6 overflow-hidden rounded-2xl ring-1 ring-[#2f3850]">
          <SiteMap site={site} state={state} focusTeam={me.id} theme="dark" compact className="aspect-square w-full" />
        </div>
      ) : null}
    </Shell>
  );
}

function OnCall({ mine, route, site, state, teamId, placeName }: {
  mine: Case; route: Route | null; site: SiteWithGround | null; state: State; teamId: string; placeName: (id: string) => string;
}) {
  const [note, setNote] = useState("");
  const [falseAlarm, setFalseAlarm] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [wide, setWide] = useState(false); // the whole site instead of the zoomed way
  const steps = useMemo(() => (route && site ? routeSteps(route, site) : []), [route, site]);
  const k = KIND[mine.kind];
  const hex = COLOUR_HEX[mine.colour];
  const minutes = route?.minutes ?? mine.minutes;

  async function step(status: "with_person" | "closed") {
    setSaid(null);
    const answer = await setStatus(mine.id, status, status === "closed" ? note.trim() || undefined : undefined, status === "closed" && falseAlarm);
    if (!answer.ok) setSaid(answer.error);
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[#0b0e14] text-white">
      {route?.changed_because ? (
        <div className="bg-[#ffb020] px-4 py-3 text-lg font-bold text-black">{route.changed_because}</div>
      ) : null}
      <div className="px-4 py-3" style={{ background: hex }}>
        <div className="flex items-center gap-3 text-white">
          <k.Icon className="size-8 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-2xl font-extrabold leading-tight">{k.short}</div>
            <div className="text-base font-medium opacity-95">{placeName(mine.place)}</div>
          </div>
          <span className="font-mono text-sm opacity-90">{mine.id}</span>
        </div>
      </div>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-6 pt-4">
        {mine.status === "assigned" ? (
          <>
            <div className="flex items-end justify-between">
              <div>
                <div className="text-[4.2rem] font-extrabold leading-none tabular-nums">{minutesText(minutes) || "…"}</div>
                <div className="mt-1 text-[#aab3c5]">to reach the person</div>
              </div>
              <Navigation className="mb-3 size-9 text-[#aab3c5]" aria-hidden />
            </div>
            {route ? (
              <p className="mt-3 text-xl font-semibold">
                Enter from {placeName(route.entry)}{route.metres_in > 0 ? `, ${route.metres_in} m in` : ""}
              </p>
            ) : null}
            {mine.blink ? (
              <p className="mt-3 rounded-xl px-4 py-3 text-xl font-bold text-black" style={{ background: hex }}>
                Look for the {mine.colour} phone
              </p>
            ) : null}
            <MatchCode code={mine.code} hex={hex} />
          </>
        ) : (
          <>
            <p className="text-3xl font-bold">You are with the person.</p>
            <MatchCode code={mine.code} hex={hex} />
          </>
        )}
        {mine.flagged ? (
          <p className="mt-3 rounded-xl bg-[#3a2a08] px-4 py-3 text-base text-[#ffd27a]">This wristband has earlier false alarms. Respond as usual.</p>
        ) : null}

        {mine.note ? <p className="mt-3 rounded-xl bg-[#1c2230] px-4 py-3 text-lg">{mine.note}</p> : null}

        {site ? (
          <div className="relative mt-4 overflow-hidden rounded-2xl ring-1 ring-[#2f3850]">
            <SiteMap site={site} state={state} route={mine.status === "assigned" ? route : null} selectedCase={mine.id} focusTeam={teamId} theme="dark" compact follow={!wide} className="aspect-square w-full" />
            {mine.status === "assigned" && route ? (
              <button onClick={() => setWide(!wide)} className="absolute right-2 top-2 flex items-center gap-1.5 rounded-lg bg-black/70 px-3 py-2 text-sm font-semibold text-white">
                {wide ? <Navigation className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
                {wide ? "My way" : "Whole site"}
              </button>
            ) : null}
            {mine.status === "assigned" && route && !wide ? (
              <div className="absolute bottom-2 left-2 rounded-lg bg-black/70 px-2.5 py-1 text-xs text-white">Your way ahead points up</div>
            ) : null}
          </div>
        ) : null}

        {mine.status === "assigned" && steps.length > 0 ? (
          <ol className="mt-3 space-y-1.5">
            {steps.map((step, i) => {
              const Icon = step.turn === "left" ? CornerUpLeft : step.turn === "right" ? CornerUpRight : ArrowUp;
              return (
                <li key={i} className="flex items-center gap-3 rounded-xl bg-[#1c2230] px-3 py-2.5 text-lg">
                  <Icon className="size-6 shrink-0" aria-hidden />
                  <span>{stepWords(step)}</span>
                </li>
              );
            })}
            <li className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-lg font-semibold text-black" style={{ background: hex }}>
              <MapPin className="size-6 shrink-0" aria-hidden />
              <span>The person is here{mine.blink ? `: look for the ${mine.colour} phone` : ""}</span>
            </li>
          </ol>
        ) : null}

        <div className="mt-auto pt-5">
          {mine.status === "assigned" ? (
            <button onClick={() => step("with_person")} className="min-h-[68px] w-full rounded-2xl bg-white text-2xl font-extrabold text-black active:scale-[0.99]">
              With the person
            </button>
          ) : (
            <>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Note (optional)"
                className="mb-3 min-h-[52px] w-full rounded-xl bg-[#1c2230] px-4 text-lg text-white placeholder:text-[#7b869c] ring-1 ring-[#2f3850]"
              />
              <label className="mb-3 flex min-h-[48px] items-center gap-3 rounded-xl bg-[#1c2230] px-4 text-lg ring-1 ring-[#2f3850]">
                <input type="checkbox" checked={falseAlarm} onChange={(e) => setFalseAlarm(e.target.checked)} className="size-5 accent-[#ffb020]" />
                False alarm: nobody needed help
              </label>
              <button onClick={() => step("closed")} className="min-h-[68px] w-full rounded-2xl bg-[#16c253] text-2xl font-extrabold text-black active:scale-[0.99]">
                Closed
              </button>
            </>
          )}
          {said ? <p className="mt-3 rounded-xl bg-[#3b1212] px-4 py-3 text-[#ffb4b4]">{said}</p> : null}
        </div>
      </main>
    </div>
  );
}

/** The code on the caller's screen. The team checks it before it starts, so it knows it has the right person. */
function MatchCode({ code, hex }: { code: string; hex: string }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-4 rounded-xl bg-[#1c2230] px-4 py-3 ring-1 ring-[#2f3850]">
      <span className="text-lg text-[#aab3c5]">Match code</span>
      <span className="font-mono text-4xl font-black leading-none tabular-nums" style={{ color: hex }}>{code}</span>
    </div>
  );
}

function Shell({ team, hex, children }: { team?: string; hex?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[#0b0e14] text-white">
      <main className="mx-auto w-full max-w-md px-4 pb-8 pt-5">
        <div className="flex items-center gap-2.5">
          <Link href="/team" aria-label="All teams" className="grid size-8 place-items-center rounded-lg bg-[#1c2230]">
            <ArrowLeft className="size-4" />
          </Link>
          <span className="font-semibold">Sylo Responder</span>
          {team ? (
            <span className="ml-auto rounded-full px-3 py-1 text-sm font-bold text-white" style={{ background: hex }}>{team}</span>
          ) : null}
        </div>
        {children}
      </main>
    </div>
  );
}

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
