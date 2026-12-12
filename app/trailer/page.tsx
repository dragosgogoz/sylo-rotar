"use client";

// The one-minute film of Sylo. Not a mock-up: every device on this page is
// the real app in a frame, talking to the real backend, and this page taps
// the real buttons on a fixed timeline. Open it, press Play, record the screen.
//
//   /trailer          waits for Play
//   /trailer?auto     plays as soon as the crowd is ready (for the recorder)
//   /trailer?pre=20   seconds the crowd gets to gather before the film (default 50)

import { useCallback, useEffect, useRef, useState } from "react";
import type { State } from "@/lib/shapes";
import { sim } from "@/components/api";

const STAGE = { w: 1920, h: 1080 };
const CALLER_ZONE = "main-arena-mid-east";
const SCREEN_PLACE = "main-stage";

type Spot = { x: number; y: number; s: number; o: number; blur?: boolean };
type Device = "P" | "H" | "M" | "S";
const OFF: Spot = { x: 960, y: 455, s: 0.6, o: 0 };

type Scene = {
  at: number; // seconds from the start
  kind: "words" | "step";
  step?: number;
  title: string;
  sub?: string;
  show: Partial<Record<Device, Spot>>;
};

const BACKDROP: Partial<Record<Device, Spot>> = { H: { x: 960, y: 540, s: 1.25, o: 0.16, blur: true } };

const SCENES: Scene[] = [
  { at: 0, kind: "words", title: "150,000 people. One field.", show: BACKDROP },
  { at: 2.7, kind: "words", title: "Someone just collapsed.", sub: "How do they ask for help — and how does help find them?", show: BACKDROP },
  { at: 5.6, kind: "words", title: "Sylo", sub: "The help line for a festival crowd. One tap to ask. The fastest safe way for the team.", show: BACKDROP },
  {
    at: 8.4, kind: "step", step: 1, title: "One tap.",
    sub: "No app, no account. The code on the wristband opens it.",
    show: { P: { x: 560, y: 478, s: 0.9, o: 1 }, H: { x: 1300, y: 455, s: 0.62, o: 0.45 } },
  },
  {
    at: 14.2, kind: "step", step: 2, title: "The control room sees it at once.",
    sub: "A card and a pin on the live map of the crowd.",
    show: { H: { x: 1085, y: 440, s: 0.9, o: 1 }, P: { x: 215, y: 478, s: 0.62, o: 1 } },
  },
  {
    at: 20.6, kind: "step", step: 3, title: "The nearest medic takes the case.",
    sub: "A beep, one tap. A person always decides.",
    show: { M: { x: 1400, y: 478, s: 0.9, o: 1 }, H: { x: 600, y: 455, s: 0.66, o: 0.8 } },
  },
  {
    at: 29.5, kind: "step", step: 4, title: "Sylo plans the way through the crowd.",
    sub: "Over walkable ground, around the dense zones, along staff-only lanes. Every screen follows, live.",
    show: { H: { x: 800, y: 440, s: 0.9, o: 1 }, M: { x: 1690, y: 478, s: 0.8, o: 1 } },
  },
  {
    at: 38.8, kind: "step", step: 5, title: "Easy to find.",
    sub: "The phone blinks in the case's colour. The screens nearby tell the crowd to make space.",
    show: { P: { x: 330, y: 478, s: 0.9, o: 1 }, S: { x: 1215, y: 440, s: 0.9, o: 1 } },
  },
  {
    at: 48.6, kind: "step", step: 6, title: "With the person. Closed.",
    sub: "Every step is logged for the organiser.",
    show: { M: { x: 1400, y: 478, s: 0.9, o: 1 }, P: { x: 985, y: 478, s: 0.7, o: 1 }, H: { x: 440, y: 455, s: 0.5, o: 0.85 } },
  },
  { at: 56.2, kind: "words", title: "Sylo", sub: "Help finds you.", show: BACKDROP },
];
const LENGTH = 60;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Taps a real button inside a framed page: a ring where the finger lands, then the click. */
async function tap(frame: HTMLIFrameElement | null, words: string): Promise<boolean> {
  const doc = frame?.contentDocument;
  if (!doc) return false;
  const button = [...doc.querySelectorAll<HTMLElement>("button, a")].find((b) => b.innerText.toLowerCase().includes(words.toLowerCase()));
  if (!button) return false;
  button.scrollIntoView({ block: "center" });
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

  useEffect(() => {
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
    await at(10.2);
    await tap(refP.current, "collapsed");
    // Which team does the backend call nearest? Open that team's page on the second phone.
    await wait(1200);
    const state: State = await fetch("/api/state").then((r) => r.json());
    const call = state.cases.find((c) => c.status === "open" && c.kind === "collapsed");
    if (call?.suggested_team) setMedic(`/team/${call.suggested_team}`);

    await at(23.4);
    await tap(refM.current, "take this case");

    // "With the person" when the team's pin reaches the caller, and at 53.5 s at the latest.
    await at(49.5);
    while (performance.now() - t0 < 53_500) {
      const now: State = await fetch("/api/state").then((r) => r.json());
      const c = now.cases.find((k) => k.id === call?.id);
      const team = now.teams.find((t) => t.id === c?.team);
      if (c && team && Math.hypot(team.x - c.x, team.y - c.y) < 12) break;
      await wait(300);
    }
    await tap(refM.current, "with the person");
    await at(54.0);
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
      const pre = query.has("pre") ? Number(query.get("pre")) : 50;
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
      await wait(3500);
      if (!alive) return;
      setPhase("ready");
      (window as unknown as { __trailerReady?: boolean }).__trailerReady = true;
      if (query.has("auto")) play();
    })();
    return () => {
      alive = false;
    };
  }, [play]);

  const now = SCENES[scene];
  const spot = (d: Device): Spot => (phase === "playing" || phase === "done" ? now.show[d] ?? OFF : OFF);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0b0e14]" style={{ cursor: phase === "playing" ? "none" : "default" }}>
      <div
        className="absolute left-1/2 top-1/2 text-white"
        style={{ width: STAGE.w, height: STAGE.h, marginLeft: -STAGE.w / 2, marginTop: -STAGE.h / 2, transform: `scale(${scale})` }}
      >
        {/* The real app, four times */}
        <Framed spot={spot("H")} w={1440} h={860} kind="laptop">
          {live ? <iframe ref={refH} src="/hub" title="Admin page" className="h-full w-full border-0" /> : null}
        </Framed>
        <Framed spot={spot("S")} w={1280} h={720} kind="wall" label="Venue screen · beside the main stage">
          {live ? <iframe ref={refS} src={`/screen/${SCREEN_PLACE}`} title="Venue screen" className="h-full w-full border-0" /> : null}
        </Framed>
        <Framed spot={spot("P")} w={390} h={844} kind="phone" label="Participant">
          {live ? <iframe ref={refP} src="/" title="Participant page" className="h-full w-full border-0" /> : null}
        </Framed>
        <Framed spot={spot("M")} w={390} h={844} kind="phone" label="Medic">
          {live ? <iframe ref={refM} src={medic} title="Responder page" className="h-full w-full border-0" /> : null}
        </Framed>

        {/* Words */}
        {phase === "playing" || phase === "done" ? (
          now.kind === "words" ? (
            <div key={scene} className="absolute inset-0 flex flex-col items-center justify-center px-40 text-center" style={{ animation: "sylo-in 600ms ease-out both" }}>
              {now.title === "Sylo" ? (
                <div className="flex items-center gap-7">
                  <span className="grid size-[120px] place-items-center rounded-[28px] bg-[#e23d14] text-[84px] font-extrabold leading-none">S</span>
                  <span className="text-[150px] font-extrabold leading-none tracking-tight">Sylo</span>
                </div>
              ) : (
                <div className="text-[104px] font-extrabold leading-[1.05] tracking-tight">{now.title}</div>
              )}
              {now.sub ? <div className="mt-9 max-w-[1300px] text-[46px] leading-snug text-[#c4cbd9]">{now.sub}</div> : null}
              {scene === SCENES.length - 1 ? (
                <div className="mt-16 text-[28px] text-[#7b869c]">HackStage 2026 · The crowd is simulated. Every screen you saw is the live app.</div>
              ) : null}
            </div>
          ) : (
            <div key={scene} className="absolute bottom-[34px] left-[70px] right-[70px] flex items-center gap-8" style={{ animation: "sylo-in 500ms ease-out both" }}>
              <span className="grid size-[104px] shrink-0 place-items-center rounded-full bg-[#e23d14] text-[62px] font-extrabold leading-none">{now.step}</span>
              <div className="min-w-0">
                <div className="text-[58px] font-extrabold leading-tight tracking-tight">{now.title}</div>
                <div className="text-[32px] leading-snug text-[#c4cbd9]">{now.sub}</div>
              </div>
            </div>
          )
        ) : null}

        {/* The mark, while the devices are on */}
        {(phase === "playing" || phase === "done") && now.kind === "step" ? (
          <div className="absolute right-[70px] top-[26px] flex items-center gap-3 text-[24px] text-[#7b869c]">
            <span className="size-3 rounded-full bg-[#16c253]" /> Live app · simulated crowd
          </div>
        ) : null}

        {/* Before the film */}
        {phase === "setup" || phase === "ready" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-10">
            <div className="text-[44px] text-[#c4cbd9]">{phase === "ready" ? "Ready. Start your screen recording, then press Play." : note}</div>
            {phase === "ready" ? (
              <button onClick={play} className="rounded-3xl bg-[#e23d14] px-16 py-7 text-[52px] font-extrabold">Play the film (60 s)</button>
            ) : null}
          </div>
        ) : null}
      </div>
      <style>{`@keyframes sylo-in { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }`}</style>
    </div>
  );
}

/** One device on the stage: the real page inside a phone, a laptop or a venue screen. */
function Framed({ spot, w, h, kind, label, children }: { spot: Spot; w: number; h: number; kind: "phone" | "laptop" | "wall"; label?: string; children: React.ReactNode }) {
  const edge = kind === "phone" ? 13 : kind === "laptop" ? 14 : 22;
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
        filter: spot.blur ? "blur(7px)" : "none",
        transition: "left 900ms cubic-bezier(.2,.7,.2,1), top 900ms cubic-bezier(.2,.7,.2,1), transform 900ms cubic-bezier(.2,.7,.2,1), opacity 700ms ease",
        pointerEvents: "none",
      }}
    >
      <div
        className="overflow-hidden bg-black"
        style={{
          width: outerW,
          height: outerH,
          padding: edge,
          borderRadius: kind === "phone" ? 58 : kind === "laptop" ? 22 : 6,
          border: kind === "wall" ? "3px solid #2f3850" : "2px solid #3a4257",
          background: kind === "wall" ? "#05070b" : "#11151e",
        }}
      >
        <div className="h-full w-full overflow-hidden bg-[#0b0e14]" style={{ borderRadius: kind === "phone" ? 46 : kind === "laptop" ? 10 : 0 }}>
          {children}
        </div>
      </div>
      {kind === "laptop" ? <div className="mx-auto h-[22px] rounded-b-[18px] bg-[#2a3142]" style={{ width: outerW + 150, marginLeft: -75 }} /> : null}
      {kind === "wall" ? (
        <div className="flex justify-between px-[160px]">
          <div className="h-[70px] w-[26px] bg-[#1c2230]" />
          <div className="h-[70px] w-[26px] bg-[#1c2230]" />
        </div>
      ) : null}
      {label ? (
        <div className="absolute left-0 right-0 text-center text-[26px] font-semibold text-[#aab3c5]" style={{ top: kind === "wall" ? outerH + 78 : -44 }}>
          {label}
        </div>
      ) : null}
    </div>
  );
}
