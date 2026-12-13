"use client";

// The film of Sylo, made of the real app. The control room, the fan's phone
// and the team's phone are the live pages in frames; this page only adds the
// opening and closing cards and starts the "Run demo" story.
//
//   /film        waits for a click
//   /film?auto   starts by itself (for the recorder)

import { useEffect, useRef, useState } from "react";
import type { State } from "@/lib/shapes";
import { usePoll } from "@/components/usePoll";
import { Logo } from "@/components/brand/logo";

const CARDS = [
  { at: 0, big: "150,000 people. One field.", small: "" },
  { at: 3.5, big: "Someone just collapsed.", small: "How do they ask for help, and how does help find them?" },
  { at: 8, big: "Sylo", small: "The help line for a festival crowd. One tap to ask. The fastest way for the team." },
];
const INTRO_S = 12.5;
// After the story: two pictures of the idea on the ground (generated concept images, marked so).
const CONCEPT = [
  { s: 7, img: "/film/trail.jpg", kicker: "The hardware idea", big: "A line of light from the team to the person.", small: "Sylo poles light up along the chosen route, in the colour of the call." },
  { s: 6, img: "/film/found.jpg", kicker: "The result", big: "Found by colour. Helped sooner.", small: "The team does not search. It walks the fastest way and looks for one colour and one code." },
];
const CONCEPT_S = CONCEPT.reduce((sum, c) => sum + c.s, 0);
const CAMERA_S = 8;
const BUILDER_S = 9;
const PHONE = { w: 390, h: 800, scale: 0.43 };

export default function Film() {
  const [started, setStarted] = useState<number | null>(null);
  const [clock, setClock] = useState(0);
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const sawDemo = useRef(false);
  const wrapSeen = useRef<number | null>(null);
  const asked = useRef(false);
  const { data: state } = usePoll<State>(started === null ? null : "/api/state");

  useEffect(() => {
    // Known only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (new URLSearchParams(window.location.search).has("auto")) setStarted(Date.now());
  }, []);

  useEffect(() => {
    if (started === null) return;
    const timer = setInterval(() => setClock((Date.now() - started) / 1000), 200);
    return () => clearInterval(timer);
  }, [started]);

  // The story starts when the opening cards are over.
  useEffect(() => {
    if (started === null || asked.current || clock < INTRO_S - 1.5) return;
    asked.current = true;
    void fetch("/api/demo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "start" }) });
  }, [started, clock]);

  useEffect(() => {
    if (!state) return;
    if (state.demo) sawDemo.current = true;
    else if (sawDemo.current) setEndedAt((was) => was ?? Date.now());
    // The story's last caption stays for a few seconds, then the film moves on to its closing cards.
    if (state.demo?.step === "wrap") {
      if (wrapSeen.current === null) wrapSeen.current = Date.now();
      else if (Date.now() - wrapSeen.current > 7000) setEndedAt((was) => was ?? Date.now());
    }
  }, [state]);

  const intro = started !== null && clock < INTRO_S;
  // After the story: first the event builder (a still of the real page), then the closing card.
  const sinceEnd = endedAt === null || started === null ? null : clock - (endedAt - started) / 1000;
  const conceptAt = sinceEnd === null ? -1 : sinceEnd < CONCEPT[0].s ? 0 : sinceEnd < CONCEPT_S ? 1 : -1;
  const afterConcept = sinceEnd === null ? null : sinceEnd - CONCEPT_S;
  const cameraCard = afterConcept !== null && afterConcept >= 0 && afterConcept < CAMERA_S;
  const builderCard = afterConcept !== null && afterConcept >= CAMERA_S && afterConcept < CAMERA_S + BUILDER_S;
  const ended = afterConcept !== null && afterConcept >= CAMERA_S + BUILDER_S;
  const card = [...CARDS].reverse().find((c) => clock >= c.at) ?? CARDS[0];

  // The phones follow the newest call that has a team; the fan's phone shows that call's beacon.
  const live = (state?.cases ?? []).filter((c) => c.status === "assigned" || c.status === "with_person");
  const shown = live[live.length - 1] ?? null;
  const waiting = (state?.cases ?? []).find((c) => c.status === "open" && c.team_kind) ?? null;
  const fan = shown ?? waiting;
  const fanSrc = fan?.beacon_key ? `/beacon/${fan.id}?k=${fan.beacon_key}` : null;
  const teamSrc = shown?.team ? `/team/${shown.team}` : null;

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#05070b] text-white" style={{ fontFamily: "var(--font-sans, system-ui)" }}>
      <div className="absolute inset-y-0 left-0" style={{ right: 300 }}>
        {started !== null ? <iframe src="/hub" title="Control room" className="h-full w-full border-0" /> : null}
      </div>

      <div className="absolute inset-y-0 right-0 flex w-[300px] flex-col items-center justify-center gap-5 border-l border-white/10 bg-[#080b12]">
        <Phone label="The fan's phone" src={fanSrc} idle="No call" />
        <Phone label="The team's phone" src={teamSrc} idle="No team on the way" />
      </div>

      <div
        className="absolute inset-0 grid place-items-center bg-[#05070b] text-center transition-opacity duration-1000"
        style={{ opacity: intro || started === null ? 1 : 0, pointerEvents: intro || started === null ? "auto" : "none" }}
      >
        {started !== null ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={card.big === "Sylo" ? "/film/pole.jpg" : "/film/before.jpg"} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#05070b] via-[#05070b]/40 to-[#05070b]/70" />
            <div className="absolute right-8 top-8 rounded-full border border-white/30 bg-black/50 px-4 py-1.5 text-xs uppercase tracking-[0.2em] text-white/80">Concept image</div>
          </>
        ) : null}
        {started === null ? (
          <button onClick={() => setStarted(Date.now())} className="rounded-full border border-white/20 px-8 py-4 text-xl">Play the film</button>
        ) : (
          <div key={card.big} className="sylo-pop-in relative px-10">
            {card.big === "Sylo" ? <div className="mb-6 flex justify-center"><Logo className="size-24 rounded-3xl" /></div> : null}
            <div className="text-6xl font-semibold tracking-tight">{card.big}</div>
            {card.small ? <div className="mx-auto mt-6 max-w-3xl text-2xl text-[#aab3c5]">{card.small}</div> : null}
          </div>
        )}
      </div>

      {CONCEPT.map((c, i) => (
        <div key={c.img} className="absolute inset-0 bg-[#05070b] transition-opacity duration-1000" style={{ opacity: conceptAt === i ? 1 : 0, pointerEvents: "none" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={c.img} alt="" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#05070b] via-[#05070b]/30 to-transparent" />
          <div className="absolute right-8 top-8 rounded-full border border-white/30 bg-black/50 px-4 py-1.5 text-xs uppercase tracking-[0.2em] text-white/80">Concept image</div>
          <div className="absolute inset-x-16 bottom-14 text-left">
            <div className="text-sm uppercase tracking-[0.3em] text-[#22c55e]">{c.kicker}</div>
            <div className="mt-3 text-6xl font-semibold tracking-tight">{c.big}</div>
            <div className="mt-3 max-w-4xl text-2xl text-[#cfd6e4]">{c.small}</div>
          </div>
        </div>
      ))}

      <div
        className="absolute inset-0 flex flex-col items-center justify-center gap-7 bg-[#05070b] px-16 text-center transition-opacity duration-1000"
        style={{ opacity: cameraCard ? 1 : 0, pointerEvents: "none" }}
      >
        <div>
          <div className="text-sm uppercase tracking-[0.3em] text-[#22c55e]">Cameras</div>
          <div className="mt-3 text-5xl font-semibold tracking-tight">AI reads the cameras the site already has.</div>
          <div className="mt-3 text-2xl text-[#aab3c5]">How packed is this area, from 1 to 5? The answer goes on the map and changes the routes.</div>
        </div>
        <div className="relative max-h-[60%]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/film/camera.jpg" alt="A camera frame" className="max-h-[560px] rounded-2xl border border-white/10" />
          <div className="absolute bottom-4 left-4 rounded-full border border-[#22c55e] bg-black/70 px-5 py-2 text-xl text-[#5ee08f]">Sylo reads: level 5 of 5 · shoulder to shoulder</div>
        </div>
        <div className="text-sm uppercase tracking-[0.2em] text-[#7b869c]">Camera 1 · stock footage, not this festival · it reads the crowd, not people</div>
      </div>

      <div
        className="absolute inset-0 flex flex-col items-center justify-center gap-7 bg-[#05070b] px-16 text-center transition-opacity duration-1000"
        style={{ opacity: builderCard ? 1 : 0, pointerEvents: "none" }}
      >
        <div>
          <div className="text-sm uppercase tracking-[0.3em] text-[#22c55e]">Ready for any event</div>
          <div className="mt-3 text-5xl font-semibold tracking-tight">Upload the site plan. AI drafts the map.</div>
          <div className="mt-3 text-2xl text-[#aab3c5]">The organiser corrects it, and the whole app runs on the new event.</div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/film/builder.png" alt="The event builder" className="max-h-[62%] rounded-2xl border border-white/10 shadow-2xl" />
        <div className="text-sm uppercase tracking-[0.2em] text-[#7b869c]">Real screen: the event builder</div>
      </div>

      <div
        className="absolute inset-0 grid place-items-center bg-[#05070b] text-center transition-opacity duration-1000"
        style={{ opacity: ended ? 1 : 0, pointerEvents: "none" }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/film/beacon.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-45" />
        <div className="absolute inset-0 bg-[#05070b]/55" />
        <div className="absolute right-8 top-8 rounded-full border border-white/30 bg-black/50 px-4 py-1.5 text-xs uppercase tracking-[0.2em] text-white/80">Concept image</div>
        <div className="relative">
          <div className="mb-6 flex justify-center"><Logo className="size-24 rounded-3xl" /></div>
          <div className="text-6xl font-semibold tracking-tight">Sylo</div>
          <div className="mt-5 text-3xl text-[#aab3c5]">Help finds you.</div>
          <div className="mt-10 text-lg text-[#7b869c]">Every app screen in this film is the real app, running live on a simulated crowd.</div>
        </div>
      </div>
    </div>
  );
}

function Phone({ label, src, idle }: { label: string; src: string | null; idle: string }) {
  const w = PHONE.w * PHONE.scale;
  const h = PHONE.h * PHONE.scale;
  return (
    <div className="text-center">
      <div className="mb-2 text-xs uppercase tracking-[0.18em] text-[#7b869c]">{label}</div>
      <div className="relative overflow-hidden rounded-[26px] border-[5px] border-[#1c2433] bg-[#0b0e14]" style={{ width: w + 10, height: h + 10 }}>
        {src ? (
          <iframe key={src} src={src} title={label} className="border-0" style={{ width: PHONE.w, height: PHONE.h, transform: `scale(${PHONE.scale})`, transformOrigin: "top left" }} />
        ) : (
          <div className="grid h-full place-items-center text-sm text-[#4d5871]">{idle}</div>
        )}
      </div>
    </div>
  );
}
