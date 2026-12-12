"use client";

// A venue screen ("Sylo Screen"): the big screens beside a stage, a bar or a
// gate. It belongs to the organiser, so it may read the live state. Most of
// the time it shows the festival's own content. When someone near it has
// collapsed or is hurt, it tells the crowd around it to make space, in the
// colour of that person's blinking phone.
//
// It says the zone, never the person. Calls of the kind "I feel unsafe" are
// never shown. The light is a slow pulse, once every two seconds, never a strobe.

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { Case, Place, Site, State } from "@/lib/shapes";
import { getSite } from "@/components/api";
import { usePoll } from "@/components/usePoll";
import { COLOUR_HEX } from "@/components/labels";

/** Metres from a point to the nearest edge of a place; 0 inside it. */
function metresTo(place: Place, x: number, y: number): number {
  const dx = Math.max(place.x - x, 0, x - (place.x + place.width));
  const dy = Math.max(place.y - y, 0, y - (place.y + place.height));
  return Math.hypot(dx, dy);
}

export default function VenueScreen() {
  const { id } = useParams<{ id: string }>();
  const [reach, setReach] = useState(200); // metres around the screen that count as "near"; ?reach=150 changes it
  const [site, setSite] = useState<Site | null>(null);
  const { data: state } = usePoll<State>("/api/state");

  useEffect(() => {
    getSite().then(setSite).catch(() => {});
    const asked = Number(new URLSearchParams(window.location.search).get("reach"));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (asked > 0) setReach(asked);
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
  const zone = alert ? site?.places.find((p) => p.id === alert.place)?.name ?? "" : "";

  if (!alert) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center bg-[#0b0e14] text-white">
        <div className="text-[2.2vw] font-semibold uppercase tracking-[0.3em] text-[#aab3c5]">Now at</div>
        <div className="mt-[1vw] text-center text-[7vw] font-extrabold leading-none">{here?.name ?? "…"}</div>
        <div className="mt-[3vw] text-[2vw] text-[#aab3c5]">
          Need help? Scan the code on your wristband.
        </div>
      </div>
    );
  }

  const hex = COLOUR_HEX[alert.colour];
  return (
    <div className="relative flex h-dvh flex-col justify-center overflow-hidden bg-black px-[5vw] text-white">
      <style>{`@keyframes sylo-screen-pulse { 0%, 100% { opacity: 0.25 } 50% { opacity: 1 } }`}</style>
      <div className="absolute inset-0" style={{ background: hex, animation: "sylo-screen-pulse 2s ease-in-out infinite" }} />
      <div className="absolute inset-[1.6vw] bg-black/80" />
      <div className="relative">
        <div className="inline-block px-[1.4vw] py-[0.5vw] text-[2.3vw] font-extrabold uppercase tracking-[0.18em] text-black" style={{ background: hex }}>
          Medical help is on the way
        </div>
        <div className="mt-[1.6vw] text-[7.2vw] font-extrabold uppercase leading-[0.95]">Someone near you needs help</div>
        <div className="mt-[1.6vw] text-[4.4vw] font-bold leading-tight" style={{ color: hex }}>
          Make space. Let the team through.
        </div>
        <div className="mt-[1.8vw] text-[2.6vw] text-white/85">
          {zone}
          {alert.blink ? <> · look for the <b style={{ color: hex }}>{alert.colour}</b> phone</> : null}
        </div>
      </div>
    </div>
  );
}
