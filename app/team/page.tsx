"use client";

// The responder's first page: pick which team this phone is.

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Site, State, TeamKind } from "@/lib/shapes";
import { getSite } from "@/components/api";
import { usePoll } from "@/components/usePoll";
import { TEAM } from "@/components/labels";

const GLASS = "border border-white/[0.09] bg-[#10141d]/75 shadow-[0_8px_32px_rgba(0,0,0,0.35)] backdrop-blur-xl";
const TEAM_KINDS: TeamKind[] = ["medic", "security", "steward"];

export default function Teams() {
  const { data: state, error } = usePoll<State>("/api/state", 3000);
  const teams = state?.teams ?? [];
  // The post each team stands on, so a tester can pick a team by where it is.
  const [site, setSite] = useState<Site | null>(null);
  useEffect(() => {
    getSite().then(setSite).catch(() => {});
  }, []);
  const placeName = (id: string) => site?.places.find((p) => p.id === id)?.name ?? "";

  return (
    <div className="relative min-h-dvh overflow-hidden bg-[#070a10] text-white">
      {/* A faint survey grid and a glow, the same ground as the control room. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.5]"
        style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)", backgroundSize: "44px 44px" }} />
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 size-[520px] -translate-x-1/2 rounded-full bg-[#e23d14]/[0.12] blur-3xl" />
      <main className="relative mx-auto w-full max-w-md px-4 pb-10 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <div className={`mb-7 inline-flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-4 ${GLASS}`}>
          <span className="grid size-8 place-items-center rounded-full bg-[#e23d14] text-base font-bold">S</span>
          <span className="text-sm font-semibold">Sylo Responder</span>
        </div>
        <h1 className="text-[28px] font-bold leading-tight tracking-tight">Which team are you?</h1>
        <p className="mt-1 text-[15px] text-[#9aa5ba]">Pick your callsign. This phone then follows that team.</p>
        {!state ? <p className="mt-6 text-[#9aa5ba]">{error ?? "Loading the teams…"}</p> : null}
        {TEAM_KINDS.map((kind) => {
          const list = teams.filter((t) => t.kind === kind);
          if (list.length === 0) return null;
          const k = TEAM[kind];
          return (
            <section key={kind} className="mt-7">
              <h2 className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#9aa5ba]">
                <span className="size-2 rounded-full" style={{ background: k.hex }} /> {k.plural}
                <span className="ml-auto tabular-nums normal-case tracking-normal">{list.filter((t) => t.status === "free").length} of {list.length} free</span>
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                {list.map((t) => (
                  <Link key={t.id} href={`/team/${t.id}`}
                    className={`flex min-h-[84px] flex-col justify-center rounded-2xl px-4 py-2.5 transition-transform duration-150 active:scale-[0.97] ${GLASS}`}>
                    <span className="flex items-center gap-2">
                      <span className="text-lg font-semibold leading-tight">{t.name}</span>
                      <span className={`ml-auto size-2 rounded-full ${t.status === "free" ? "bg-[#34d27b]" : "bg-[#ffb020]"}`} aria-hidden />
                    </span>
                    <span className="mt-0.5 truncate text-sm leading-tight text-[#9aa5ba]">{placeName(t.place)}</span>
                    <span className={`mt-0.5 text-xs font-medium ${t.status === "free" ? "text-[#34d27b]" : "text-[#ffb020]"}`}>{t.status === "free" ? "Free" : "On a call"}</span>
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
      </main>
    </div>
  );
}
