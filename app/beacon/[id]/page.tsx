"use client";

// A friend's phone as a second beacon. Opened from the QR or the link on the
// caller's screen: /beacon/<case id>?k=<key>. It shows the same colour, the
// same words and the same match code while the team is on its way, and
// nothing else about the call.

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Flashlight } from "lucide-react";
import type { BeaconView } from "@/lib/shapes";
import { usePoll } from "@/components/usePoll";
import { BeaconSign, useBeacon, useMorseTorch } from "@/components/participant/beacon";

export default function FriendBeacon() {
  const { id } = useParams<{ id: string }>();
  // The key is in the address; the phone's own random id only lets the caller's screen count the phones.
  const [ask, setAsk] = useState<string | null>(null);
  useEffect(() => {
    const key = new URLSearchParams(window.location.search).get("k") ?? "";
    let viewer = sessionStorage.getItem("sylo.viewer");
    if (!viewer) {
      viewer = `v-${crypto.randomUUID()}`;
      sessionStorage.setItem("sylo.viewer", viewer);
    }
    // Known only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAsk(`/api/cases/${encodeURIComponent(id)}/beacon?k=${encodeURIComponent(key)}&v=${encodeURIComponent(viewer)}`);
  }, [id]);

  const { data: view, error } = usePoll<BeaconView>(ask);
  const on = !!view && view.status === "assigned" && view.blink;
  const frame = useBeacon(on, view?.team_kind ?? null);
  const torch = useMorseTorch(on);

  if (!view) {
    return (
      <Quiet>
        {error && !error.startsWith("No connection") ? "This beacon link is not valid, or the call has ended." : error ?? "Opening the beacon…"}
      </Quiet>
    );
  }
  if (view.status === "with_person") return <Quiet title="Thank you, the team has arrived.">You can close this page.</Quiet>;
  if (view.status === "closed") return <Quiet title="Thank you. This call is closed.">You can close this page.</Quiet>;
  if (view.status === "open") return <Quiet title="Waiting for a team.">Keep this page open. Your screen will start signalling when a team is on its way.</Quiet>;
  if (!on) return <Quiet title="The beacon is off for this call.">Keep this page open in case your friend turns it on.</Quiet>;

  return (
    <div className="flex min-h-dvh flex-col bg-[#05070b] text-white">
      <BeaconSign colour={view.colour} code={view.code} frame={frame} className="flex-1" />
      <div className="space-y-2 px-5 pb-6 pt-4 text-center">
        <p className="font-semibold">You are helping the team find your friend. Hold the phone up, screen out.</p>
        {torch.offered ? (
          <button onClick={torch.toggle} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1c2230] px-4 text-lg font-semibold ring-1 ring-[#2f3850]">
            <Flashlight className="size-5" aria-hidden /> {torch.on ? "Turn the flashlight off" : "Flash HELP with my flashlight"}
          </button>
        ) : null}
        {torch.note ? <p className="text-sm text-[#aab3c5]">{torch.note}</p> : null}
        {error ? <p className="text-sm text-[#ffb020]">{error}</p> : null}
      </div>
    </div>
  );
}

function Quiet({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[#0b0e14] text-white">
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-8 pt-6">
        <div className="mb-5 flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-[#e23d14] text-lg font-bold">S</span>
          <span className="font-semibold">Sylo Beacon</span>
        </div>
        {title ? <p className="mt-10 text-2xl font-bold leading-snug">{title}</p> : null}
        <p className={`text-lg text-[#aab3c5] ${title ? "mt-3" : "mt-10"}`}>{children}</p>
      </main>
    </div>
  );
}
