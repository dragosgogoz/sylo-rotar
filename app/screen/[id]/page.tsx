"use client";

// A venue screen ("Sylo Screen"): the big screens beside a stage, a bar or a
// gate. It belongs to the organiser, so it may read the live state. Most of
// the time it shows the festival's own content. When someone near it has
// collapsed or is hurt, it takes over and shows the crowd around it what to
// do: which side the person is on, how far, and a picture of the corridor to
// open for the team. All in the colour of that person's blinking phone.
//
// It says the zone, never the person. Calls of the kind "I feel unsafe" are
// never shown. The light is a slow pulse, once every two seconds, never a strobe.
//
//   /screen/main-stage            a screen at that place
//   ?reach=150                    metres around the screen that count as "near" (default 200)
//   ?faces=n|s|e|w                the way the screen faces on the plan (default n: up)

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { BriefcaseMedical, ChevronsLeft, ChevronsRight, ChevronsUp, PersonStanding } from "lucide-react";
import type { Case, Place, Site, State } from "@/lib/shapes";
import { getSite } from "@/components/api";
import { usePoll } from "@/components/usePoll";
import { COLOUR_HEX } from "@/components/labels";

type Facing = "n" | "s" | "e" | "w";

/** Metres from a point to the nearest edge of a place; 0 inside it. */
function metresTo(place: Place, x: number, y: number): number {
  const dx = Math.max(place.x - x, 0, x - (place.x + place.width));
  const dy = Math.max(place.y - y, 0, y - (place.y + place.height));
  return Math.hypot(dx, dy);
}

/**
 * Which side the person is on for someone looking at the screen. A screen that
 * faces north (up on the plan) is watched by people who look south, so east
 * (larger x) is on their left.
 */
function sideOf(place: Place, faces: Facing, x: number, y: number): "left" | "right" | "ahead" {
  const cx = place.x + place.width / 2;
  const cy = place.y + place.height / 2;
  // How far the person is to the viewer's right.
  const across = faces === "n" ? cx - x : faces === "s" ? x - cx : faces === "e" ? y - cy : cy - y;
  const span = (faces === "n" || faces === "s" ? place.width : place.height) / 2;
  if (Math.abs(across) < span * 0.25) return "ahead";
  return across > 0 ? "right" : "left";
}

export default function VenueScreen() {
  const { id } = useParams<{ id: string }>();
  const [reach, setReach] = useState(200);
  const [faces, setFaces] = useState<Facing>("n");
  const [site, setSite] = useState<Site | null>(null);
  const { data: state } = usePoll<State>("/api/state");

  useEffect(() => {
    getSite().then(setSite).catch(() => {});
    const query = new URLSearchParams(window.location.search);
    const asked = Number(query.get("reach"));
    const way = query.get("faces");
    // Known only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (asked > 0) setReach(asked);
    if (way === "n" || way === "s" || way === "e" || way === "w") setFaces(way);
  }, []);

  const here = site?.places.find((p) => p.id === id) ?? null;
  const near: (Case & { metres: number })[] = here
    ? (state?.cases ?? [])
        .filter((c) => (c.kind === "collapsed" || c.kind === "hurt") && (c.status === "open" || c.status === "assigned"))
        .map((c) => ({ ...c, metres: metresTo(here, c.x, c.y) }))
        .filter((c) => c.metres <= reach)
        .sort((a, b) => a.urgency - b.urgency || a.metres - b.metres)
    : [];
  const alert = near[0] ?? null;

  if (!alert || !here) return <Idle name={here?.name ?? ""} />;

  const hex = COLOUR_HEX[alert.colour];
  const zone = site?.places.find((p) => p.id === alert.place)?.name ?? "";
  const side = sideOf(here, faces, alert.x, alert.y);
  const metres = Math.max(10, Math.round(alert.metres / 10) * 10);
  const Arrow = side === "left" ? ChevronsLeft : side === "right" ? ChevronsRight : ChevronsUp;
  const where = side === "ahead" ? `${metres} m in front of this screen` : `${metres} m to your ${side}`;

  return (
    <div className="relative h-dvh overflow-hidden bg-black text-white">
      <style>{`
        @keyframes sylo-pulse { 0%, 100% { opacity: .3 } 50% { opacity: 1 } }
        @keyframes sylo-run-left { from { transform: translateX(22%); opacity: 0 } 30% { opacity: 1 } to { transform: translateX(-22%); opacity: 0 } }
        @keyframes sylo-run-right { from { transform: translateX(-22%); opacity: 0 } 30% { opacity: 1 } to { transform: translateX(22%); opacity: 0 } }
        @keyframes sylo-run-up { from { transform: translateY(22%); opacity: 0 } 30% { opacity: 1 } to { transform: translateY(-22%); opacity: 0 } }
        @keyframes sylo-part-left { 0%, 12% { transform: translateX(0) } 45%, 100% { transform: translateX(-2.6vw) } }
        @keyframes sylo-part-right { 0%, 12% { transform: translateX(0) } 45%, 100% { transform: translateX(2.6vw) } }
        @keyframes sylo-through { 0%, 40% { transform: translateY(9vw); opacity: 0 } 55% { opacity: 1 } 100% { transform: translateY(-9vw); opacity: 1 } }
      `}</style>

      {/* The frame of light, in the colour of the person's phone */}
      <div className="absolute inset-0" style={{ background: hex, animation: "sylo-pulse 2s ease-in-out infinite" }} />
      <div className="absolute inset-[1.3vw] bg-[#05070b]" />

      {/* The top band */}
      <div className="absolute inset-x-[1.3vw] top-[1.3vw] flex h-[7.5vw] items-center gap-[1.4vw] px-[2.4vw] text-black" style={{ background: hex }}>
        <BriefcaseMedical className="size-[4.4vw]" strokeWidth={2.4} aria-hidden />
        <span className="text-[3.5vw] font-extrabold uppercase tracking-[0.12em]">Medical team coming through</span>
      </div>

      <div className="absolute inset-x-[1.3vw] bottom-[1.3vw] top-[8.8vw] flex">
        {/* What to do, and where */}
        <div className="flex w-[60%] flex-col justify-center pl-[3.4vw]">
          <div className="text-[10.6vw] font-extrabold uppercase leading-[0.88] tracking-tight">Make space</div>
          <div className="mt-[1.4vw] text-[3.4vw] font-bold leading-tight text-white/90">Someone near you needs help.</div>
          <div className="mt-[2vw] flex items-center gap-[1.6vw]">
            <div className="relative h-[8vw] w-[11vw] shrink-0 overflow-hidden rounded-[0.8vw]" style={{ background: hex }}>
              <Arrow
                className="absolute inset-0 m-auto size-[8vw] text-black"
                strokeWidth={2.6}
                style={{ animation: `${side === "left" ? "sylo-run-left" : side === "right" ? "sylo-run-right" : "sylo-run-up"} 1.4s linear infinite` }}
                aria-hidden
              />
            </div>
            <div>
              <div className="text-[4.4vw] font-extrabold leading-none" style={{ color: hex }}>{where}</div>
              <div className="mt-[0.7vw] text-[2.5vw] text-white/80">{zone}</div>
            </div>
          </div>
        </div>

        {/* The picture: the crowd opens a corridor and the team walks through */}
        <div className="relative flex w-[40%] flex-col items-center justify-center">
          <div className="relative flex h-[24vw] w-[30vw] items-center justify-center overflow-hidden rounded-[1.2vw] bg-white/[0.06]">
            {[0, 1, 2].map((row) => (
              <div key={row} className="absolute flex w-full items-center justify-center" style={{ top: `${1.4 + row * 7.3}vw` }}>
                <div className="flex" style={{ animation: "sylo-part-left 3.2s ease-in-out infinite" }}>
                  {[0, 1, 2].map((i) => <PersonStanding key={i} className="size-[4.6vw] text-white/85" strokeWidth={2.2} aria-hidden />)}
                </div>
                <div className="w-[1.2vw]" />
                <div className="flex" style={{ animation: "sylo-part-right 3.2s ease-in-out infinite" }}>
                  {[0, 1, 2].map((i) => <PersonStanding key={i} className="size-[4.6vw] text-white/85" strokeWidth={2.2} aria-hidden />)}
                </div>
              </div>
            ))}
            <div className="absolute grid size-[5.4vw] place-items-center rounded-full text-black" style={{ background: hex, animation: "sylo-through 3.2s ease-in-out infinite" }}>
              <BriefcaseMedical className="size-[3.4vw]" strokeWidth={2.4} aria-hidden />
            </div>
          </div>
          <div className="mt-[1.2vw] text-center text-[2.3vw] font-semibold text-white/85">
            Open a corridor · follow the <span style={{ color: hex }}>{alert.colour}</span> lights
          </div>
        </div>
      </div>
    </div>
  );
}

/** The screen on a quiet night: the festival's own content, with a small reminder of the help line. */
function Idle({ name }: { name: string }) {
  return (
    <div className="relative flex h-dvh flex-col justify-between overflow-hidden bg-[#0b0e14] p-[3vw] text-white">
      <style>{`@keyframes sylo-bar { 0%, 100% { transform: scaleY(.25) } 50% { transform: scaleY(1) } }`}</style>
      <div className="flex items-center justify-between text-[2vw] font-semibold uppercase tracking-[0.3em] text-[#aab3c5]">
        <span>Live now</span>
        <span className="flex items-center gap-[0.8vw] normal-case tracking-normal">
          <span className="grid size-[3vw] place-items-center rounded-[0.6vw] bg-[#e23d14] text-[2vw] font-extrabold text-white">S</span>
          Need help? Scan your wristband.
        </span>
      </div>
      <div>
        <div className="text-[9.5vw] font-extrabold uppercase leading-[0.9] tracking-tight">{name || "…"}</div>
        <div className="mt-[2.4vw] flex h-[9vw] items-end gap-[0.7vw]">
          {Array.from({ length: 34 }, (_, i) => (
            <div
              key={i}
              className="h-full w-[1.9vw] origin-bottom bg-[#e23d14]"
              style={{ animation: `sylo-bar ${0.7 + ((i * 37) % 9) / 10}s ease-in-out ${((i * 53) % 10) / 10}s infinite`, opacity: 0.55 + ((i * 29) % 5) / 11 }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
