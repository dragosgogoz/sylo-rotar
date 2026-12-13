"use client";

// The short trailer: under one minute, pictures and real app screens, animated with CSS only.
import { useEffect, useState } from "react";

type Scene = {
  s: number;
  bg?: string;
  concept?: boolean;
  kicker?: string;
  big: string;
  small?: string;
  shots?: { src: string; phone?: boolean }[];
  center?: boolean;
};

const SCENES: Scene[] = [
  { s: 5, bg: "/film/before.jpg", concept: true, center: true, big: "Someone just collapsed.", small: "In a crowd of 150,000, how does help find them?" },
  { s: 5, bg: "/film/pole.jpg", concept: true, center: true, kicker: "HackStage 2026", big: "Sylo", small: "A help line for a festival crowd. Help finds you." },
  { s: 8, kicker: "1 · The fan", big: "Scan the wristband. Tap one button.", small: "The phone turns into a beacon: one colour and one code, so the team knows who to look for.", shots: [{ src: "/film/fan-home.png", phone: true }, { src: "/film/fan-beacon.png", phone: true }] },
  { s: 8, kicker: "2 · The team", big: "The nearest team gets the call.", small: "With the fastest way through the crowd, not the shortest. The way changes when the crowd changes.", shots: [{ src: "/film/team.png", phone: true }] },
  { s: 8, kicker: "3 · The control room", big: "Every call, every team, the live crowd.", small: "One screen for the people who run the event.", shots: [{ src: "/film/hub.jpg" }] },
  { s: 6, kicker: "AI · Cameras", big: "AI reads the cameras the site already has.", small: "How packed is this area, from 1 to 5? It reads the crowd, not people.", shots: [{ src: "/film/camera.jpg" }] },
  { s: 6, kicker: "AI · Any event", big: "Upload the site plan. AI drafts the map.", small: "The organiser corrects it, and the whole app runs on the new site.", shots: [{ src: "/film/builder.png" }] },
  { s: 5, bg: "/film/trail.jpg", concept: true, kicker: "The hardware idea", big: "A line of light from the team to the person." },
  { s: 6, bg: "/film/beacon.jpg", concept: true, center: true, kicker: "In our simulation: 3.4 minutes instead of 8.4", big: "Sylo", small: "Help finds you." },
];

const STARTS = SCENES.reduce<number[]>((a, sc, i) => [...a, i === 0 ? 0 : a[i - 1] + SCENES[i - 1].s], []);

export default function Trailer() {
  const [started, setStarted] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (started === null) return;
    const id = setInterval(() => setNow((Date.now() - started) / 1000), 100);
    return () => clearInterval(id);
  }, [started]);

  let idx = STARTS.findLastIndex((t) => now >= t);
  if (idx < 0) idx = 0;

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#05070b] text-white">
      <style>{`
        @keyframes tr-zoom { from { transform: scale(1.02); } to { transform: scale(1.14); } }
        @keyframes tr-up { from { opacity: 0; transform: translateY(40px); } to { opacity: 1; transform: none; } }
        @keyframes tr-shot { from { opacity: 0; transform: translateY(90px) scale(.94); } to { opacity: 1; transform: none; } }
        @keyframes tr-bar { from { transform: scaleX(0); } to { transform: scaleX(1); } }
        .tr-zoom { animation: tr-zoom 9s ease-out both; }
        .tr-up { animation: tr-up .8s cubic-bezier(.2,.7,.2,1) both; }
        .tr-shot { animation: tr-shot 1s cubic-bezier(.2,.7,.2,1) both; }
      `}</style>

      {started === null ? (
        <button onClick={() => setStarted(Date.now())} className="absolute inset-0 m-auto h-16 w-56 rounded-full bg-[#22c55e] text-xl font-semibold text-black">
          Play trailer
        </button>
      ) : (
        SCENES.map((sc, i) => {
          const on = i === idx;
          if (!on && i !== idx - 1) return null;
          return (
            <div key={i} className="absolute inset-0 transition-opacity duration-700" style={{ opacity: on ? 1 : 0 }}>
              {sc.bg ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={sc.bg} alt="" className="tr-zoom absolute inset-0 h-full w-full object-cover" />
                  <div className={`absolute inset-0 ${sc.center ? "bg-[#05070b]/55" : "bg-gradient-to-t from-[#05070b] via-[#05070b]/30 to-transparent"}`} />
                  {sc.concept ? (
                    <div className="absolute right-8 top-8 rounded-full border border-white/30 bg-black/50 px-4 py-1.5 text-xs uppercase tracking-[0.2em] text-white/80">Concept image</div>
                  ) : null}
                </>
              ) : (
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_40%,#0f2a1c_0%,#05070b_60%)]" />
              )}

              {sc.shots ? (
                <div className="absolute inset-0 flex items-center gap-16 px-24">
                  <div className="w-[42%]">
                    <div className="tr-up text-lg uppercase tracking-[0.3em] text-[#22c55e]">{sc.kicker}</div>
                    <div className="tr-up mt-5 text-6xl font-semibold leading-tight tracking-tight" style={{ animationDelay: ".15s" }}>{sc.big}</div>
                    <div className="tr-up mt-6 text-2xl leading-snug text-[#cfd6e4]" style={{ animationDelay: ".4s" }}>{sc.small}</div>
                    <div className="tr-up mt-8 text-sm uppercase tracking-[0.2em] text-white/50" style={{ animationDelay: ".7s" }}>
                      {sc.shots[0].src.includes("camera") ? "Stock footage, not this festival" : "Real screen from the app"}
                    </div>
                  </div>
                  <div className="flex h-full flex-1 items-center justify-center gap-10">
                    {sc.shots.map((sh, k) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={sh.src}
                        src={sh.src}
                        alt=""
                        className={`tr-shot border border-white/15 ${sh.phone ? "h-[80%] rounded-[36px]" : "max-h-[70%] w-full rounded-2xl object-contain"}`}
                        style={{ animationDelay: `${0.3 + k * 0.5}s` }}
                      />
                    ))}
                  </div>
                </div>
              ) : (
                <div className={sc.center ? "absolute inset-0 flex flex-col items-center justify-center px-16 text-center" : "absolute inset-x-20 bottom-20"}>
                  {sc.kicker ? <div className="tr-up text-lg uppercase tracking-[0.3em] text-[#22c55e]">{sc.kicker}</div> : null}
                  <div className={`tr-up mt-4 font-semibold tracking-tight ${sc.big === "Sylo" ? "text-[11rem] leading-none" : "text-7xl"}`} style={{ animationDelay: ".2s" }}>{sc.big}</div>
                  {sc.small ? <div className="tr-up mt-6 text-3xl text-[#cfd6e4]" style={{ animationDelay: ".6s" }}>{sc.small}</div> : null}
                </div>
              )}

              <div className="absolute inset-x-0 bottom-0 h-1 origin-left bg-[#22c55e]" style={{ animation: `tr-bar ${sc.s}s linear both` }} />
            </div>
          );
        })
      )}
    </div>
  );
}
