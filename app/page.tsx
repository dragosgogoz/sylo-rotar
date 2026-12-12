"use client";

// The participant page ("Sylo Help"): what the wristband code opens.
// Dark, one hand, no account. One tap sends the call. Then the page shows the
// backend's own message, and blinks in the case's colour so the team can find
// the phone in the crowd.
//
// This page never asks for /api/state: that answer holds everyone's calls.

import { useEffect, useRef, useState } from "react";
import { Flashlight, Phone } from "lucide-react";
import type { CaseKind, Colour, FanView, Place } from "@/lib/shapes";
import { CASE_KINDS } from "@/lib/shapes";
import { usePoll } from "@/components/usePoll";
import { getSite, openCase, setBlink, setStatus } from "@/components/api";
import { COLOUR_HEX, KIND } from "@/components/labels";

const DEVICE_KEY = "sylo.device";
const CASE_KEY = "sylo.case";

/** Half a blink: the screen is on for this long, then off for this long. 1.5 blinks a second, never faster. */
const HALF_BLINK_MS = 333;

const WAITING_LINES: { [K in CaseKind]?: string[] } = {
  collapsed: ["Stay with the person.", "If they are not breathing, call 112 now.", "Make space around them."],
  hurt: ["Stay with the person.", "Keep them still and calm.", "Make space around them."],
};

function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = `d-${crypto.randomUUID()}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

export default function Participant() {
  // null until the browser's storage has been read, so the buttons do not flash before a kept call.
  const [ready, setReady] = useState(false);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [sending, setSending] = useState<CaseKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Test mode (the address ends in ?test): pick where the caller stands.
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [place, setPlace] = useState("");

  useEffect(() => {
    // Read once, after the page is in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCaseId(localStorage.getItem(CASE_KEY));
    setReady(true);
    if (new URLSearchParams(window.location.search).has("test")) {
      getSite()
        .then((site) => setPlaces(site.places.filter((p) => p.type === "arena" || p.type === "junction" || p.type === "food" || p.type === "service")))
        .catch(() => {});
    }
  }, []);

  const { data: view, error } = usePoll<FanView>(caseId ? `/api/cases/${caseId}` : null);

  function forget() {
    localStorage.removeItem(CASE_KEY);
    setCaseId(null);
  }

  async function ask(kind: CaseKind) {
    setSending(kind);
    setProblem(null);
    const answer = await openCase(kind, deviceId(), place || undefined);
    setSending(null);
    if (!answer.ok) {
      setProblem(answer.error);
      return;
    }
    localStorage.setItem(CASE_KEY, answer.data.id);
    setCaseId(answer.data.id);
  }

  if (!ready) return <Shell />;

  if (!caseId) {
    return (
      <Shell>
        <h1 className="text-2xl font-bold leading-tight">Need help?</h1>
        <p className="mt-1 text-[#aab3c5]">One tap. A festival team comes to you.</p>
        {places ? (
          <label className="mt-4 block rounded-xl bg-[#1c2230] px-4 py-3 text-sm ring-1 ring-[#ffb020]">
            <span className="font-semibold text-[#ffb020]">Test mode: where are you?</span>
            <select value={place} onChange={(e) => setPlace(e.target.value)} className="mt-2 min-h-[44px] w-full rounded-lg bg-[#0b0e14] px-3 text-base text-white">
              <option value="">Let the control page decide</option>
              {places.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="mt-5 flex flex-col gap-3">
          {CASE_KINDS.map((kind) => {
            const k = KIND[kind];
            const urgent = kind === "collapsed";
            return (
              <button
                key={kind}
                disabled={sending !== null}
                onClick={() => ask(kind)}
                className={`flex min-h-[68px] items-center gap-4 rounded-2xl px-4 text-left text-lg font-semibold active:scale-[0.99] disabled:opacity-60 ${
                  urgent ? "bg-[#e23d14] text-white" : "bg-[#1c2230] text-white ring-1 ring-[#2f3850]"
                }`}
              >
                <k.Icon className="size-7 shrink-0" aria-hidden />
                <span className="leading-snug">{sending === kind ? "Sending…" : k.button}</span>
              </button>
            );
          })}
        </div>
        {problem ? <p className="mt-4 rounded-xl bg-[#3b1212] px-4 py-3 text-[#ffb4b4]">{problem}</p> : null}
        <a href="tel:112" className="mt-6 flex items-center justify-center gap-2 text-[#aab3c5] underline">
          <Phone className="size-4" aria-hidden /> In danger of life: call 112
        </a>
      </Shell>
    );
  }

  // The call is not on the server any more (a reset): start again.
  if (!view && error && !error.startsWith("No connection")) {
    return (
      <Shell>
        <p className="mt-10 text-xl">This call is no longer open.</p>
        <BigButton onClick={forget}>Ask for help</BigButton>
      </Shell>
    );
  }

  if (!view) {
    return (
      <Shell>
        <p className="mt-10 text-xl">{error ?? "Sending your call…"}</p>
      </Shell>
    );
  }

  return <Status view={view} offline={error} onForget={forget} />;
}

function Status({ view, offline, onForget }: { view: FanView; offline: string | null; onForget: () => void }) {
  const c = view.case;
  const hex = COLOUR_HEX[c.colour];
  const blinking = c.status === "assigned" && c.blink;
  const lit = useBlink(blinking);
  const flash = useFlash(blinking, lit);
  const lines = c.status === "open" || c.status === "assigned" ? WAITING_LINES[c.kind] : undefined;
  // Cancelling takes two taps, so a pocket cannot do it.
  const [sure, setSure] = useState(false);
  const [cancelWords, setCancelWords] = useState<string | null>(null);

  async function cancel() {
    const answer = await setStatus(c.id, "closed", "Cancelled by the caller");
    if (answer.ok) onForget();
    else setCancelWords(answer.error);
  }

  if (c.status === "closed") {
    return (
      <Shell>
        <p className="mt-10 text-2xl font-semibold leading-snug">{view.message}</p>
        <BigButton onClick={onForget}>Ask for help again</BigButton>
      </Shell>
    );
  }

  return (
    <div
      className="flex min-h-dvh flex-col px-5 pb-8 pt-6"
      style={{ background: blinking && lit ? hex : "#0b0e14", color: blinking && lit ? "#000" : "#fff" }}
    >
      <div className="flex items-center justify-between text-sm opacity-80">
        <span>{KIND[c.kind].short}</span>
        <span className="font-mono">{c.id}</span>
      </div>

      <p className="mt-8 text-[1.9rem] font-bold leading-tight">{view.message}</p>
      {view.team_name ? <p className="mt-3 text-lg opacity-90">{view.team_name}</p> : null}
      {blinking ? <p className="mt-2 text-lg font-semibold">Your screen is blinking {colourWord(c.colour)} so the team can see you.</p> : null}

      {c.kind === "collapsed" ? (
        <a href="tel:112" className="mt-6 flex min-h-[64px] items-center justify-center gap-3 rounded-2xl bg-white text-xl font-bold text-[#b91c1c]">
          <Phone className="size-6" aria-hidden /> Call 112
        </a>
      ) : null}

      {lines ? (
        <ul className="mt-6 space-y-1.5 text-lg">
          {lines.map((line) => (
            <li key={line} className="flex gap-2"><span aria-hidden>·</span>{line}</li>
          ))}
        </ul>
      ) : null}

      <div className="mt-auto space-y-3 pt-8">
        {c.status === "assigned" && !c.blink ? (
          <button onClick={() => setBlink(c.id, true)} className="min-h-[56px] w-full rounded-2xl bg-[#1c2230] px-4 text-lg font-semibold text-white ring-1 ring-[#2f3850]">
            Let the team find me by my screen
          </button>
        ) : null}
        {c.status === "assigned" && c.blink && c.kind === "unsafe" ? (
          <button onClick={() => setBlink(c.id, false)} className="min-h-[56px] w-full rounded-2xl bg-black/80 px-4 text-lg font-semibold text-white">
            Stop blinking
          </button>
        ) : null}
        {blinking && flash.offered ? (
          <button onClick={flash.toggle} className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-black/80 px-4 text-lg font-semibold text-white">
            <Flashlight className="size-5" aria-hidden /> {flash.on ? "Turn my flash off" : "Use my flash too"}
          </button>
        ) : null}
        {flash.note ? <p className="text-center text-sm opacity-80">{flash.note}</p> : null}
        {offline ? <p className="text-center text-sm opacity-80">{offline}</p> : null}
        {cancelWords ? <p className="text-center text-sm opacity-80">{cancelWords}</p> : null}
        {c.status === "with_person" ? null : sure ? (
          <div className="flex gap-3">
            <button onClick={cancel} className="min-h-[52px] flex-1 rounded-2xl bg-black/80 px-3 text-base font-semibold text-white ring-1 ring-white/40">
              Yes, cancel my call
            </button>
            <button onClick={() => setSure(false)} className="min-h-[52px] flex-1 rounded-2xl bg-white px-3 text-base font-semibold text-black">
              Keep it
            </button>
          </div>
        ) : (
          <button onClick={() => setSure(true)} className="min-h-[44px] w-full text-base underline opacity-80">
            I don&apos;t need help any more
          </button>
        )}
      </div>
    </div>
  );
}

const colourWord = (c: Colour) => c;

/** True and false in turn while blinking, and the screen is kept awake. */
function useBlink(active: boolean): boolean {
  const [lit, setLit] = useState(true);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setLit((v) => !v), HALF_BLINK_MS);
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    return () => {
      clearInterval(timer);
      lock?.release().catch(() => {});
    };
  }, [active]);
  return lit;
}

/**
 * The phone's light, blinking with the screen. It needs a secure (https)
 * address, the camera's permission, and a phone that lets a web page switch
 * the light: Android Chrome does. Where it cannot, the screen blinks alone.
 */
function useFlash(active: boolean, lit: boolean) {
  const track = useRef<MediaStreamTrack | null>(null);
  const [on, setOn] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [offered, setOffered] = useState(false);

  useEffect(() => {
    // Known only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOffered(window.isSecureContext && !!navigator.mediaDevices?.getUserMedia);
  }, []);

  function stop() {
    track.current?.stop();
    track.current = null;
    setOn(false);
  }

  async function toggle() {
    if (on) return stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const t = stream.getVideoTracks()[0];
      const can = (t.getCapabilities?.() ?? {}) as { torch?: boolean };
      if (!can.torch) {
        t.stop();
        setNote("This phone does not let a web page use the flash. Your screen is enough.");
        setOffered(false);
        return;
      }
      track.current = t;
      setOn(true);
      setNote(null);
    } catch {
      setNote("The flash needs the camera's permission.");
    }
  }

  // Follow the screen.
  useEffect(() => {
    if (!on || !track.current) return;
    track.current.applyConstraints({ advanced: [{ torch: active && lit } as MediaTrackConstraintSet] }).catch(() => {});
  }, [on, active, lit]);

  // The light goes off when the blinking ends or the page closes.
  useEffect(() => {
    if (!active && track.current) {
      track.current.stop();
      track.current = null;
      setOn(false);
    }
  }, [active]);
  useEffect(() => () => track.current?.stop(), []);

  return { offered, on, note, toggle };
}

function Shell({ children }: { children?: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[#0b0e14] text-white">
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-8 pt-6">
        <div className="mb-5 flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-[#e23d14] text-lg font-bold">S</span>
          <span className="font-semibold">Sylo Help</span>
        </div>
        {children}
      </main>
    </div>
  );
}

function BigButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="mt-8 min-h-[64px] w-full rounded-2xl bg-[#e23d14] px-4 text-xl font-bold text-white">
      {children}
    </button>
  );
}
