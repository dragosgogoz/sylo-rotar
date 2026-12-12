"use client";

// The one-minute film of Sylo. Not a mock-up: the phones, the laptop and the
// venue screen are the real pages in frames, the big map is the app's own map
// drawing on the live state, and this page taps the real buttons on a fixed
// timeline. Open it, press Play, record the screen.
//
//   /trailer          waits for Play
//   /trailer?auto     plays as soon as the crowd is ready (for the recorder)
//   /trailer?pre=20   seconds the crowd gets to gather before the film (default 45)

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Case, Point, Route, State } from "@/lib/shapes";
import { getSite, sim } from "@/components/api";
import { usePoll } from "@/components/usePoll";
import { SiteMap, type SiteWithGround } from "@/components/map/SiteMap";
import { COLOUR_HEX, minutesText } from "@/components/labels";

const STAGE = { w: 1920, h: 1080 };
const CALLER_ZONE = "main-arena-far-east";
/** In the film a Sylo lights up when it stands within this many metres of the team's way. */
const POLE_REACH = 45;
const SCREEN_PLACE = "main-stage";
/** The width of the big map in pixels before the camera zooms; its crowd is painted at this size. */
const MAP_W = 2800;
const EASE = "cubic-bezier(.3,.1,.2,1)";

type Spot = { x: number; y: number; s: number; o: number };
type Device = "P" | "H" | "M" | "S";
const OFF: Spot = { x: 960, y: 478, s: 0.6, o: 0 };

/** What the camera looks at in a scene. */
type Look = "field" | "site" | "caller" | "medic" | "way";

type Scene = {
  at: number; // seconds from the start
  name: string;
  step?: number;
  title: string;
  sub?: string;
  show: Partial<Record<Device, Spot>>;
  look: Look;
  /** Where on the stage the looked-at point sits, how bright the map is, how long the camera takes to get there. */
  centre: Point;
  light: number;
  move: number;
};

const SCENES: Scene[] = [
  { at: 0, name: "hook", title: "150,000 people. One field.", show: {}, look: "site", centre: { x: 960, y: 540 }, light: 0.85, move: 3200 },
  { at: 3.0, name: "hook2", title: "Someone just collapsed.", sub: "How do they ask for help — and how does help find them?", show: {}, look: "field", centre: { x: 960, y: 690 }, light: 0.9, move: 2400 },
  { at: 5.8, name: "title", title: "Sylo", sub: "The help line for a festival crowd. One tap to ask. The fastest safe way for the team.", show: {}, look: "field", centre: { x: 960, y: 690 }, light: 0.22, move: 1500 },
  {
    at: 8.2, name: "tap", step: 1, title: "One tap.", sub: "No app, no account. The code on the wristband opens it.",
    show: { P: { x: 960, y: 478, s: 0.9, o: 1 } }, look: "field", centre: { x: 960, y: 690 }, light: 0.2, move: 1500,
  },
  {
    at: 12.8, name: "seen", step: 2, title: "Sylo knows where.", sub: "The control room sees the call at once, on the live map of the whole crowd.",
    show: { H: { x: 1545, y: 290, s: 0.43, o: 1 } }, look: "caller", centre: { x: 800, y: 470 }, light: 1, move: 1800,
  },
  {
    at: 17.6, name: "take", step: 3, title: "The nearest medic takes the case.", sub: "A beep, one tap. A person always decides.",
    show: { M: { x: 1400, y: 478, s: 0.9, o: 1 } }, look: "caller", centre: { x: 640, y: 470 }, light: 0.5, move: 1800,
  },
  {
    at: 22.0, name: "sylos", step: 4, title: "Sylos light the way.", sub: "Light poles across the site. The ones on the team's way switch on, towards the person.",
    show: {}, look: "way", centre: { x: 1180, y: 470 }, light: 1, move: 2000,
  },
  {
    at: 31.2, name: "way", step: 5, title: "The fastest safe way, through the crowd.", sub: "Planned on the ground people can walk on, and re-planned as the crowd moves.",
    show: { M: { x: 1712, y: 478, s: 0.76, o: 1 } }, look: "medic", centre: { x: 1040, y: 470 }, light: 1, move: 1800,
  },
  {
    at: 38.2, name: "screens", step: 6, title: "The crowd makes space.", sub: "Screens near the incident show which way to move. The phone blinks in the same colour.",
    show: { P: { x: 300, y: 478, s: 0.88, o: 1 }, S: { x: 1205, y: 452, s: 0.86, o: 1 } }, look: "way", centre: { x: 960, y: 470 }, light: 0.14, move: 1800,
  },
  {
    at: 45.6, name: "found", step: 7, title: "Found. Helped. Closed.", sub: "Every step is logged for the organiser.",
    show: { M: { x: 1700, y: 478, s: 0.8, o: 1 }, P: { x: 200, y: 478, s: 0.6, o: 1 } }, look: "caller", centre: { x: 1010, y: 470 }, light: 1, move: 2000,
  },
  { at: 54.4, name: "end", title: "Sylo", sub: "Help finds you.", show: {}, look: "site", centre: { x: 960, y: 540 }, light: 0.28, move: 2400 },
];
const LENGTH = 60;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Taps a real button inside a framed page: a ring where the finger lands, then the click. */
async function tap(frame: HTMLIFrameElement | null, words: string): Promise<boolean> {
  const doc = frame?.contentDocument;
  if (!doc) return false;
  const button = [...doc.querySelectorAll<HTMLElement>("button, a")].find((b) => b.innerText.toLowerCase().includes(words.toLowerCase()));
  if (!button) return false;
  // Bring the button into view inside its own page only. scrollIntoView would also scroll the film's stage.
  const view = doc.scrollingElement;
  const seen = button.getBoundingClientRect();
  const tall = doc.documentElement.clientHeight;
  if (view && (seen.top < 0 || seen.bottom > tall)) view.scrollTop += seen.top + seen.height / 2 - tall / 2;
  const box = button.getBoundingClientRect();
  const ring = doc.createElement("div");
  ring.style.cssText = `position:fixed;left:${box.left + box.width / 2 - 34}px;top:${box.top + box.height / 2 - 34}px;width:68px;height:68px;border-radius:50%;background:rgba(255,255,255,.55);border:3px solid #fff;z-index:99999;pointer-events:none;box-shadow:0 0 0 2px rgba(0,0,0,.35)`;
  doc.body.appendChild(ring);
  ring.animate([{ transform: "scale(1.5)", opacity: 0 }, { transform: "scale(1)", opacity: 1, offset: 0.35 }, { transform: "scale(.8)", opacity: 1, offset: 0.7 }, { transform: "scale(1.6)", opacity: 0 }], { duration: 900, easing: "ease-out" });
  await wait(520);
  button.click();
  setTimeout(() => ring.remove(), 450);
  return true;
}

export default function Trailer() {
  const [phase, setPhase] = useState<"setup" | "ready" | "playing" | "done">("setup");
  const [note, setNote] = useState("Preparing the crowd…");
  const [scene, setScene] = useState(0);
  const [scale, setScale] = useState(1);
  const [medic, setMedic] = useState("/team");
  const refP = useRef<HTMLIFrameElement>(null);
  const refH = useRef<HTMLIFrameElement>(null);
  const refM = useRef<HTMLIFrameElement>(null);
  const refS = useRef<HTMLIFrameElement>(null);
  const [live, setLive] = useState(false); // the framed pages are loaded only once the crowd is ready
  const started = useRef(false);

  // The live state, for the big map and for the words that quote it.
  const [site, setSite] = useState<SiteWithGround | null>(null);
  const { data: state } = usePoll<State>("/api/state");
  const [call, setCall] = useState<Case | null>(null); // the film's one call, kept after it is closed
  const found = state?.cases.find((c) => c.kind === "collapsed") ?? null;
  if (found && (found.id !== call?.id || found.status !== call?.status || found.team !== call?.team)) setCall(found);
  const { data: route } = usePoll<Route>(call && call.status === "assigned" ? `/api/cases/${call.id}/route` : null);
  const team = state?.teams.find((t) => t.id === call?.team) ?? null;
  const placeName = useCallback((id: string | undefined) => site?.places.find((p) => p.id === id)?.name ?? "", [site]);

  useEffect(() => {
    getSite().then(setSite).catch(() => {});
    const fit = () => setScale(Math.min(window.innerWidth / STAGE.w, window.innerHeight / STAGE.h));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  const play = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    setPhase("playing");
    const t0 = performance.now();
    const at = (seconds: number) => wait(Math.max(0, seconds * 1000 - (performance.now() - t0)));

    // The scenes change on the clock.
    SCENES.forEach((s, i) => at(s.at).then(() => setScene(i)));

    // The taps. Each is a real tap on the real page.
    await at(9.6);
    await tap(refP.current, "collapsed");
    // Which team does the backend call nearest? Open that team's page on the second phone.
    await wait(1200);
    const first: State = await fetch("/api/state").then((r) => r.json());
    const opened = first.cases.find((c) => c.status === "open" && c.kind === "collapsed");
    if (opened?.suggested_team) setMedic(`/team/${opened.suggested_team}`);

    await at(19.0);
    await tap(refM.current, "take this case");

    // "With the person" when the team's pin reaches the caller, and at 51.4 s at the latest.
    await at(47.5);
    while (performance.now() - t0 < 51_400) {
      const now: State = await fetch("/api/state").then((r) => r.json());
      const c = now.cases.find((k) => k.id === opened?.id);
      const t = now.teams.find((k) => k.id === c?.team);
      if (c && t && Math.hypot(t.x - c.x, t.y - c.y) < 12) break;
      await wait(300);
    }
    await tap(refM.current, "with the person");
    await at(53.0);
    await tap(refM.current, "closed");

    await at(LENGTH);
    setPhase("done");
    (window as unknown as { __trailerDone?: boolean }).__trailerDone = true;
  }, []);

  // Before the film: an empty site, the main stage's set starting, the caller's zone chosen, no old call on this browser.
  useEffect(() => {
    let alive = true;
    (async () => {
      const query = new URLSearchParams(window.location.search);
      const pre = query.has("pre") ? Number(query.get("pre")) : 45;
      localStorage.removeItem("sylo.case");
      await sim({ action: "reset" });
      await sim({ action: "set_starts", stage: SCREEN_PLACE });
      await sim({ action: "caller_zone", place: CALLER_ZONE });
      for (let left = pre; left > 0 && alive; left--) {
        setNote(`The crowd is gathering at the main stage… ${left}`);
        await wait(1000);
      }
      if (!alive) return;
      setLive(true);
      setNote("Loading the screens…");
      await wait(4000);
      if (!alive) return;
      setPhase("ready");
      (window as unknown as { __trailerReady?: boolean }).__trailerReady = true;
      if (query.has("auto")) play();
    })();
    return () => {
      alive = false;
    };
  }, [play]);

  const on = phase === "playing" || phase === "done";
  const now = SCENES[scene];
  const spot = (d: Device): Spot => (on ? now.show[d] ?? OFF : OFF);

  // ── The camera over the big map ──────────────────────────────────────────
  // The map's own frame in metres, read from its drawing once it is on the page.
  const world = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    if (box) return;
    const timer = setInterval(() => {
      const view = world.current?.querySelector<SVGSVGElement>("svg[viewBox]")?.viewBox.baseVal;
      if (view && view.width > 0) setBox({ x: view.x, y: view.y, w: view.width, h: view.height });
    }, 200);
    return () => clearInterval(timer);
  }, [box]);
  const frame = box ?? { x: 0, y: 0, w: site?.width ?? 1100, h: site?.height ?? 1000 };
  const mapH = (MAP_W * frame.h) / frame.w;
  const base = MAP_W / frame.w; // pixels per metre before the camera zooms

  const field = useMemo(() => {
    const zone = site?.places.find((p) => p.id === CALLER_ZONE);
    return zone ? { x: zone.x + zone.width / 2, y: zone.y + zone.height / 2 } : { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 };
  }, [site, frame.x, frame.y, frame.w, frame.h]);

  // A shot of the whole way holds still: it keeps the way as it was when the shot began (or when the team set off).
  const [held, setHeld] = useState<{ scene: number; from: Point; way: Point[] } | null>(null);
  if (on && now.look === "way" && team && route && route.points.length > 1 && held?.scene !== scene) setHeld({ scene, from: { x: team.x, y: team.y }, way: route.points });
  const from = held?.scene === scene ? held.from : null;
  const way = useMemo(() => (held?.scene === scene ? held.way : []), [held, scene]);
  // The Sylos on that way, from the team to the person, and which of them are still ahead of the team.
  const sylos = useMemo(() => along(site?.poles ?? [], way), [site, way]);
  const ahead = useMemo(() => new Set(along(site?.poles ?? [], route?.points ?? []).map((p) => p.id)), [site, route]);

  // Where the camera points (metres on the plan) and how close it is (pixels per metre on the stage).
  const cam = useMemo(() => {
    const whole = { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2, ppm: Math.min(1700 / frame.w, 900 / frame.h) };
    if (!on) return whole;
    if (now.name === "hook") return { ...whole, ppm: whole.ppm * 1.1 };
    if (now.look === "field") return { ...field, ppm: 3.6 };
    if (now.look === "caller" && call) return { x: call.x, y: call.y, ppm: now.name === "found" ? 5.4 : 4.4 };
    if (now.look === "medic" && team) return { x: team.x, y: team.y, ppm: 4.8 };
    if (now.look === "way" && call && from) {
      const xs = [call.x, from.x, ...way.map((p) => p.x)];
      const ys = [call.y, from.y, ...way.map((p) => p.y)];
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, ppm: Math.max(2, Math.min(5, 1000 / (x1 - x0 + 70), 640 / (y1 - y0 + 70))) };
    }
    if (now.look === "way" && call) return { x: call.x, y: call.y, ppm: 3 };
    return whole;
  }, [on, now, call, team, from, way, field, frame.x, frame.y, frame.w, frame.h]);

  /** A point on the plan, as a point on the stage. */
  const project = (p: Point): Point => ({ x: now.centre.x + (p.x - cam.x) * cam.ppm, y: now.centre.y + (p.y - cam.y) * cam.ppm });
  const zoom = cam.ppm / base;
  const camX = (cam.x - frame.x) * base;
  const camY = (cam.y - frame.y) * base;
  const glide = `${now.move}ms ${now.look === "field" ? "linear" : EASE}`;

  const hex = call ? COLOUR_HEX[call.colour] : "#16c253";
  const eta = route ? minutesText(route.minutes) : call?.minutes != null ? minutesText(call.minutes) : "";

  return (
    <div className="fixed inset-0 overflow-clip bg-[#06080c]" style={{ cursor: phase === "playing" ? "none" : "default" }}>
      <div
        className="absolute left-1/2 top-1/2 overflow-clip bg-[#0b0e14] text-white"
        style={{ width: STAGE.w, height: STAGE.h, marginLeft: -STAGE.w / 2, marginTop: -STAGE.h / 2, transform: `scale(${scale})` }}
      >
        {/* The big map: the app's own drawing on the live state, under a camera */}
        <div
          ref={world}
          className="absolute left-0 top-0"
          style={{
            width: MAP_W,
            height: mapH,
            transformOrigin: "0 0",
            transform: `translate(${now.centre.x - camX * zoom}px, ${now.centre.y - camY * zoom}px) scale(${zoom})`,
            opacity: on ? now.light : 0,
            transition: `transform ${glide}, opacity 1200ms ease`,
            pointerEvents: "none",
          }}
        >
          {site && live ? (
            <SiteMap site={site} state={state} routes={route ? [route] : []} selectedCase={call && call.status !== "closed" ? call.id : null} dotsPer={40} poleReach={POLE_REACH} theme="dark" className="h-full w-full" />
          ) : null}
        </div>

        {/* What the camera is pointing at */}
        {on && now.name === "seen" && call ? (
          <Mark at={now.centre} hex={hex} delay={1500} title="The caller" lines={[placeName(call.place), "Collapsed · critical", `Call ${call.id}`]} side="left" />
        ) : null}
        {on && now.name === "way" && team ? (
          <Mark at={now.centre} hex="#ff5a4d" delay={1300} title={team.name} lines={["Nearest free medic team", eta ? `${eta} to the person` : "On the way"]} side="right" />
        ) : null}
        {on && now.name === "hook2" ? <Spot at={now.centre} /> : null}
        {on && now.name === "sylos" && call && team && from ? (
          <>
            {sylos.map((pole, i) => (
              <Sylo key={pole.id} at={project(pole)} label={pole.label} hex={hex} delay={1800 + i * 330} lit={ahead.has(pole.id)} />
            ))}
            <Tag at={project(call)} hex={hex} text="Caller" move={glide} />
            <Tag at={project(team)} hex="#ff5a4d" text={team.name} move="900ms linear" />
          </>
        ) : null}
        {on && now.name === "found" && call ? (
          <Mark at={now.centre} hex={hex} delay={1500} title={call.status === "assigned" ? "Almost there" : call.status === "with_person" ? "The team is with the person" : "Closed"} lines={[placeName(call.place)]} side="left" />
        ) : null}

        {/* The trip, explained */}
        {on && now.name === "way" ? (
          <Card key="way" title={`${team?.name ?? "Medic"} → ${placeName(call?.place)}`} big={eta} bigNote="to reach the person" accent="#ff5a4d"
            lines={[
              "Only ground people can walk on. Stages and fences are walls.",
              "A dense crowd is slow, so the way goes around it.",
              "Staff-only lanes are open to the team.",
              route ? `Goes in from ${placeName(route.entry)}.` : "The way is checked again every few seconds.",
            ]} />
        ) : null}
        {on && now.name === "sylos" ? (
          <Card key="sylos" title="Sylos · light poles" big={`${sylos.length || ""}`} bigNote={`of ${site?.poles?.length ?? ""} are on this way`} accent={hex}
            lines={[
              "Tall poles with a light on top and a number, all connected to Sylo.",
              "The ones on the team's way switch on, in the colour of the case.",
              "The medic follows the lights. No map to read while running.",
              "The crowd sees where help is coming from.",
              "The poles are the next step. Today the app shows their lights.",
            ]} />
        ) : null}

        {/* The real app, four times */}
        <Framed spot={spot("H")} w={1440} h={860} kind="laptop" label="Admin page">
          {live ? <iframe ref={refH} src="/hub" title="Admin page" className="h-full w-full border-0" /> : null}
        </Framed>
        <Framed spot={spot("S")} w={1280} h={720} kind="wall" label="Stage screen · only on screens near the person">
          {live ? <iframe ref={refS} src={`/screen/${SCREEN_PLACE}?reach=300`} title="Venue screen" className="h-full w-full border-0" /> : null}
        </Framed>
        <Framed spot={spot("P")} w={390} h={844} kind="phone" label="Participant">
          {live ? <iframe ref={refP} src="/" title="Participant page" className="h-full w-full border-0" /> : null}
        </Framed>
        <Framed spot={spot("M")} w={390} h={844} kind="phone" label="Medic">
          {live ? <iframe ref={refM} src={medic} title="Responder page" className="h-full w-full border-0" /> : null}
        </Framed>

        {/* Words */}
        {on ? (
          !now.step ? (
            <div key={scene} className={`absolute inset-0 flex flex-col items-center px-40 text-center ${now.name === "hook2" ? "justify-start pt-[110px]" : "justify-center"}`} style={{ animation: "sylo-in 600ms ease-out both" }}>
              {now.title === "Sylo" ? (
                <div className="flex items-center gap-7">
                  <span className="grid size-[120px] place-items-center rounded-[28px] bg-[#e23d14] text-[84px] font-extrabold leading-none">S</span>
                  <span className="text-[150px] font-extrabold leading-none tracking-tight">Sylo</span>
                </div>
              ) : (
                <div className="text-[108px] font-extrabold leading-[1.05] tracking-tight" style={{ textShadow: "0 4px 30px #0b0e14, 0 0 12px #0b0e14" }}>{now.title}</div>
              )}
              {now.sub ? <div className="mt-9 max-w-[1300px] text-[46px] leading-snug text-[#dfe4ee]" style={{ textShadow: "0 2px 24px #0b0e14" }}>{now.sub}</div> : null}
              {scene === SCENES.length - 1 ? (
                <div className="mt-16 text-[28px] text-[#aab3c5]">HackStage 2026 · The crowd is simulated. Every screen you saw is the live app.</div>
              ) : null}
            </div>
          ) : (
            <div key={scene} className="absolute bottom-0 left-0 right-0 flex items-center gap-8 px-[70px] pb-[30px] pt-[70px]" style={{ animation: "sylo-in 500ms ease-out both", background: "linear-gradient(to top, #0b0e14 58%, transparent)" }}>
              <span className="grid size-[104px] shrink-0 place-items-center rounded-full bg-[#e23d14] text-[62px] font-extrabold leading-none">{now.step}</span>
              <div className="min-w-0">
                <div className="text-[58px] font-extrabold leading-tight tracking-tight">{now.title}</div>
                <div className="text-[32px] leading-snug text-[#c4cbd9]">{now.sub}</div>
              </div>
            </div>
          )
        ) : null}

        {on && now.step ? (
          <div className="absolute right-[70px] top-[26px] flex items-center gap-3 rounded-full bg-[#0b0e14]/80 px-4 py-1.5 text-[24px] text-[#aab3c5]">
            <span className="size-3 rounded-full bg-[#16c253]" /> Live app · simulated crowd
          </div>
        ) : null}

        {/* Before the film */}
        {phase === "setup" || phase === "ready" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-10">
            <div className="text-[44px] text-[#c4cbd9]">{phase === "ready" ? "Ready. Start your screen recording, then press Play." : note}</div>
            {phase === "ready" ? (
              <button data-play onClick={play} className="rounded-3xl bg-[#e23d14] px-16 py-7 text-[52px] font-extrabold">Play the film (60 s)</button>
            ) : null}
          </div>
        ) : null}
      </div>
      <style>{`
        @keyframes sylo-in { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }
        @keyframes sylo-fade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes sylo-pop { from { opacity: 0; transform: scale(.4) } to { opacity: 1; transform: none } }
        @keyframes sylo-ring { from { transform: scale(.55); opacity: 1 } to { transform: scale(1.5); opacity: 0 } }
      `}</style>
    </div>
  );
}

/** The poles near a way, in order from its start to its end. */
function along<T extends Point>(poles: T[], points: Point[]): T[] {
  if (points.length < 2) return [];
  const found: { pole: T; run: number }[] = [];
  for (const pole of poles) {
    let best = Infinity, at = 0, run = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i], b = points[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const t = len === 0 ? 0 : Math.min(1, Math.max(0, ((pole.x - a.x) * (b.x - a.x) + (pole.y - a.y) * (b.y - a.y)) / (len * len)));
      const d = Math.hypot(pole.x - (a.x + (b.x - a.x) * t), pole.y - (a.y + (b.y - a.y) * t));
      if (d < best) { best = d; at = run + len * t; }
      run += len;
    }
    if (best <= POLE_REACH) found.push({ pole, run: at });
  }
  return found.sort((p, q) => p.run - q.run).map((f) => f.pole);
}

/** The opening: the place in the crowd where someone needs help. */
function Spot({ at }: { at: Point }) {
  return (
    <div className="absolute" style={{ left: at.x, top: at.y, animation: "sylo-fade 500ms ease 1500ms both" }}>
      {[0, 0.7].map((d) => (
        <div key={d} className="absolute rounded-full" style={{ left: -110, top: -110, width: 220, height: 220, border: "6px solid #fff", animation: `sylo-ring 1.4s ease-out ${d}s infinite` }} />
      ))}
      <div className="absolute rounded-full bg-white" style={{ left: -13, top: -13, width: 26, height: 26, boxShadow: "0 0 0 5px #0b0e14" }} />
    </div>
  );
}

/** One Sylo on the team's way: a ring around the pole and its number, switched on in turn. */
function Sylo({ at, label, hex, delay, lit }: { at: Point; label: string; hex: string; delay: number; lit: boolean }) {
  return (
    <div className="absolute" style={{ left: at.x, top: at.y, opacity: lit ? 1 : 0.3, transition: "opacity 600ms ease" }}>
      <div style={{ animation: `sylo-pop 450ms ease-out ${delay}ms both` }}>
        <div className="absolute rounded-full" style={{ left: -30, top: -30, width: 60, height: 60, border: `5px solid ${hex}`, boxShadow: "0 0 0 3px #0b0e14, inset 0 0 0 3px #0b0e14" }} />
        <div className="absolute rounded-full" style={{ left: -30, top: -30, width: 60, height: 60, border: `4px solid ${hex}`, animation: `sylo-ring 1.5s ease-out ${delay + 400}ms infinite` }} />
        <div className="absolute -translate-x-1/2 rounded-md bg-[#0b0e14] px-2 text-[22px] font-extrabold leading-[30px]" style={{ top: 36, color: hex, border: `2px solid ${hex}` }}>
          {label}
        </div>
      </div>
    </div>
  );
}

/** A highlight on the map: rings around the spot the camera holds, and a label beside it. */
function Mark({ at, hex, delay, title, lines, side }: { at: Point; hex: string; delay: number; title: string; lines: string[]; side: "left" | "right" }) {
  return (
    <div className="absolute" style={{ left: at.x, top: at.y, animation: `sylo-fade 600ms ease ${delay}ms both` }}>
      {[0, 0.8].map((d) => (
        <div key={d} className="absolute rounded-full" style={{ left: -150, top: -150, width: 300, height: 300, border: `6px solid ${hex}`, animation: `sylo-ring 1.6s ease-out ${d}s infinite` }} />
      ))}
      <div className="absolute rounded-full" style={{ left: -118, top: -118, width: 236, height: 236, border: `5px solid ${hex}`, boxShadow: `0 0 0 3px #0b0e14, inset 0 0 0 3px #0b0e14` }} />
      <div className="absolute h-[5px] w-[70px]" style={{ background: hex, top: -2, ...(side === "left" ? { right: 118 } : { left: 118 }) }} />
      <div
        className="absolute w-[400px] -translate-y-1/2 rounded-2xl bg-[#0b0e14]/95 px-6 py-4"
        style={{ border: `3px solid ${hex}`, ...(side === "left" ? { right: 188 } : { left: 188 }) }}
      >
        <div className="text-[38px] font-extrabold leading-tight" style={{ color: hex }}>{title}</div>
        {lines.filter(Boolean).map((l) => (
          <div key={l} className="text-[26px] leading-snug text-[#dfe4ee]">{l}</div>
        ))}
      </div>
    </div>
  );
}

/** A small name on a moving point of the map. */
function Tag({ at, hex, text, move }: { at: Point; hex: string; text: string; move: string }) {
  return (
    <div className="absolute" style={{ left: at.x, top: at.y, transition: `left ${move}, top ${move}`, animation: "sylo-fade 600ms ease 1500ms both" }}>
      <div className="absolute -translate-x-1/2 whitespace-nowrap rounded-full px-4 py-1 text-[26px] font-extrabold text-black" style={{ background: hex, top: -78, boxShadow: "0 0 0 3px #0b0e14" }}>
        {text}
      </div>
      <div className="absolute h-[26px] w-[4px] -translate-x-1/2" style={{ background: hex, top: -42 }} />
    </div>
  );
}

/** The explanation beside the map: a live number, then one line after another. */
function Card({ title, big, bigNote, lines, accent }: { title: string; big: string; bigNote: string; lines: string[]; accent: string }) {
  return (
    <div className="absolute left-[60px] top-[92px] w-[560px] rounded-3xl bg-[#0b0e14]/92 px-8 py-7" style={{ border: "2px solid #2f3850", animation: "sylo-in 600ms ease-out 500ms both" }}>
      <div className="text-[28px] font-semibold text-[#aab3c5]">{title}</div>
      <div className="mt-1 flex items-baseline gap-4">
        <span className="text-[84px] font-extrabold leading-none tabular-nums" style={{ color: accent }}>{big || "…"}</span>
        <span className="text-[26px] text-[#c4cbd9]">{bigNote}</span>
      </div>
      <div className="mt-5 space-y-3">
        {lines.map((line, i) => (
          <div key={line} className="flex gap-4 text-[27px] leading-snug text-[#eef1f6]" style={{ animation: `sylo-in 500ms ease-out ${1100 + i * 1150}ms both` }}>
            <span className="mt-[13px] size-[12px] shrink-0 rounded-full" style={{ background: accent }} />
            <span>{line}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One device on the stage: the real page inside a phone, a laptop or a stage screen. */
function Framed({ spot, w, h, kind, label, children }: { spot: Spot; w: number; h: number; kind: "phone" | "laptop" | "wall"; label?: string; children: React.ReactNode }) {
  const edge = kind === "phone" ? 13 : kind === "laptop" ? 14 : 16;
  const outerW = w + edge * 2;
  const outerH = h + edge * 2;
  return (
    <div
      className="absolute"
      style={{
        left: spot.x - outerW / 2,
        top: spot.y - outerH / 2,
        width: outerW,
        opacity: spot.o,
        transform: `scale(${spot.s})`,
        transition: `left 900ms ${EASE}, top 900ms ${EASE}, transform 900ms ${EASE}, opacity 700ms ease`,
        pointerEvents: "none",
      }}
    >
      {kind === "wall" ? <Rig width={outerW} /> : null}
      <div
        className="relative overflow-hidden"
        style={{
          width: outerW,
          height: outerH,
          padding: edge,
          borderRadius: kind === "phone" ? 58 : kind === "laptop" ? 22 : 4,
          border: kind === "wall" ? "none" : "2px solid #3a4257",
          background: kind === "wall" ? "#000" : "#11151e",
          boxShadow: kind === "wall" ? "0 0 0 3px #1c2230" : "0 30px 80px rgba(0,0,0,.55)",
        }}
      >
        <div className="h-full w-full overflow-hidden bg-[#0b0e14]" style={{ borderRadius: kind === "phone" ? 46 : kind === "laptop" ? 10 : 0 }}>
          {children}
        </div>
        {/* A stage screen is made of light points and panels: draw both over the page */}
        {kind === "wall" ? (
          <>
            <div className="absolute inset-0" style={{ backgroundImage: "radial-gradient(circle at center, transparent 0 1.7px, rgba(0,0,0,.5) 2.3px)", backgroundSize: "5px 5px" }} />
            <div className="absolute inset-0" style={{ backgroundImage: "linear-gradient(to right, rgba(0,0,0,.55) 0 2px, transparent 2px), linear-gradient(to bottom, rgba(0,0,0,.55) 0 2px, transparent 2px)", backgroundSize: `${outerW / 8}px ${outerH / 4.5}px` }} />
          </>
        ) : null}
      </div>
      {kind === "laptop" ? <div className="mx-auto h-[22px] rounded-b-[18px] bg-[#2a3142]" style={{ width: outerW + 150, marginLeft: -75 }} /> : null}
      {kind === "wall" ? <Heads width={outerW} /> : null}
      {label ? (
        <div className="absolute left-0 right-0 text-center font-semibold text-[#aab3c5]" style={{ top: kind === "wall" ? -128 : -46, fontSize: kind === "laptop" ? 50 : kind === "wall" ? 27 : 26 }}>
          {label}
        </div>
      ) : null}
    </div>
  );
}

/** The truss a stage screen hangs from, with its lamps. */
function Rig({ width }: { width: number }) {
  return (
    <div className="absolute" style={{ left: -70, top: -78, width: width + 140 }}>
      <div className="h-[34px]" style={{ background: "repeating-linear-gradient(60deg, #3a4257 0 4px, transparent 4px 26px), repeating-linear-gradient(-60deg, #3a4257 0 4px, transparent 4px 26px)", borderTop: "5px solid #3a4257", borderBottom: "5px solid #3a4257" }} />
      <div className="flex justify-between px-[90px]">
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="h-[26px] w-[34px] rounded-b-[10px] bg-[#2a3142]" style={{ boxShadow: i % 2 ? "0 10px 22px 2px rgba(255,236,190,.35)" : "none" }} />
        ))}
      </div>
      <div className="absolute left-[40px] top-[34px] h-[900px] w-[16px] bg-[#1c2230]" />
      <div className="absolute right-[40px] top-[34px] h-[900px] w-[16px] bg-[#1c2230]" />
    </div>
  );
}

/** The crowd in front of the screen: heads and a few raised arms, as dark shapes. */
function Heads({ width }: { width: number }) {
  const count = 30;
  return (
    <svg width={width + 140} height={150} viewBox={`0 0 ${width + 140} 150`} className="absolute" style={{ left: -70, top: "auto", marginTop: -34 }}>
      {Array.from({ length: count }, (_, i) => {
        const x = ((i + 0.5) / count) * (width + 140) + (((i * 37) % 11) - 5) * 3;
        const y = 62 + ((i * 53) % 9) * 5;
        const r = 21 + ((i * 29) % 5);
        const arm = i % 7 === 3;
        return (
          <g key={i} fill="#05070b">
            <circle cx={x} cy={y} r={r} />
            <path d={`M${x - r * 1.9},150 Q${x - r * 1.9},${y + r * 0.9} ${x},${y + r * 0.9} Q${x + r * 1.9},${y + r * 0.9} ${x + r * 1.9},150 Z`} />
            {arm ? <rect x={x + r * 1.1} y={y - 58} width={11} height={78} rx={5} transform={`rotate(10 ${x + r * 1.1} ${y})`} /> : null}
            {arm ? <rect x={x + r * 1.1 + 2} y={y - 76} width={17} height={28} rx={3} fill="#c4cbd9" opacity={0.55} transform={`rotate(10 ${x + r * 1.1} ${y})`} /> : null}
          </g>
        );
      })}
    </svg>
  );
}
