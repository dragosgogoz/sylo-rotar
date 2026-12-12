"use client";

// The responder's first page: pick which team this phone is.

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Site, State, TeamKind } from "@/lib/shapes";
import { getSite } from "@/components/api";
import { usePoll } from "@/components/usePoll";
import { TEAM } from "@/components/labels";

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
    <div className="min-h-dvh bg-[#0b0e14] text-white">
      <main className="mx-auto w-full max-w-md px-5 pb-10 pt-6">
        <div className="mb-5 flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-[#e23d14] text-lg font-bold">S</span>
          <span className="font-semibold">Sylo Responder</span>
        </div>
        <h1 className="text-2xl font-bold">Which team are you?</h1>
        {!state ? <p className="mt-4 text-[#aab3c5]">{error ?? "Loading the teams…"}</p> : null}
        {TEAM_KINDS.map((kind) => {
          const list = teams.filter((t) => t.kind === kind);
          if (list.length === 0) return null;
          const k = TEAM[kind];
          return (
            <section key={kind} className="mt-6">
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide" style={{ color: k.hex }}>
                <k.Icon className="size-4" aria-hidden /> {k.plural}
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                {list.map((t) => (
                  <Link key={t.id} href={`/team/${t.id}`} className="flex min-h-[76px] flex-col justify-center rounded-xl bg-[#1c2230] px-4 py-2 ring-1 ring-[#2f3850] active:scale-[0.99]">
                    <span className="text-lg font-semibold">{t.name}</span>
                    <span className="text-sm leading-tight text-[#aab3c5]">{placeName(t.place)}</span>
                    <span className="text-sm text-[#aab3c5]">{t.status === "free" ? "Free" : "On a call"}</span>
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
