"use client";

// The beacon: how a phone makes its holder easy to find in a crowd.
// The screen flashes slowly in the case's colour, then holds the colour and
// shows large words for the people around ("MEDIC COMING", "MAKE SPACE") with
// the match code the team is looking for. Used by the caller's page and by a
// friend's phone that joined through the beacon link.

import { useEffect, useRef, useState } from "react";
import type { Colour, TeamKind } from "@/lib/shapes";
import { COLOUR_HEX } from "@/components/labels";

/**
 * One beat. The screen changes at most once a beat, so it flashes 1.25 times
 * a second at the fastest. Never go under 250 ms: fast flashing can cause
 * seizures.
 */
export const BEAT_MS = 400;
/** A round: six beats of flashing, then eight beats of steady colour with the words. */
const FLASH_BEATS = 6;
const SIGN_BEATS = 8;

const SIGN_WORDS: { [K in TeamKind]: [string, string] } = {
  medic: ["MEDIC COMING", "MAKE SPACE"],
  security: ["SECURITY COMING", "MAKE SPACE"],
  steward: ["HELP IS COMING", "MAKE SPACE"],
};

export type BeaconFrame = {
  /** True while the screen shows the colour, false while it is dark. */
  lit: boolean;
  /** The words for the people around, or null during the flashing. */
  words: string | null;
};

/** Steps through the round while active, and keeps the screen awake. */
export function useBeacon(active: boolean, teamKind: TeamKind | null): BeaconFrame {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setBeat((b) => b + 1), BEAT_MS);
    return () => clearInterval(timer);
  }, [active]);
  useWakeLock(active);

  if (!active) return { lit: false, words: null };
  const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const round = Math.floor(beat / (FLASH_BEATS + SIGN_BEATS));
  const at = beat % (FLASH_BEATS + SIGN_BEATS);
  const pair = SIGN_WORDS[teamKind ?? "steward"];
  // Someone who asked their phone for less motion gets the steady colour and the words, with no flashing.
  if (still) return { lit: true, words: pair[Math.floor(beat / SIGN_BEATS) % 2] };
  if (at < FLASH_BEATS) return { lit: at % 2 === 0, words: null };
  return { lit: true, words: pair[round % 2] };
}

type Lock = { release: () => Promise<void> };
type WakeNavigator = Navigator & { wakeLock?: { request: (type: "screen") => Promise<Lock> } };

/** Keeps the screen on while active, where the browser can. The lock is lost when the page is hidden, so it is asked for again on return. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let lock: Lock | null = null;
    let gone = false;
    const ask = () => {
      (navigator as WakeNavigator).wakeLock?.request("screen").then((l) => {
        if (gone) l.release().catch(() => {});
        else lock = l;
      }).catch(() => {});
    };
    const back = () => {
      if (document.visibilityState === "visible") ask();
    };
    ask();
    document.addEventListener("visibilitychange", back);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", back);
      lock?.release().catch(() => {});
    };
  }, [active]);
}

/** The top of the screen while a team is on its way: the colour, the words for the crowd, and the match code. */
export function BeaconSign({ colour, code, frame, className = "" }: { colour: Colour; code: string; frame: BeaconFrame; className?: string }) {
  const hex = COLOUR_HEX[colour];
  return (
    <div
      className={`flex flex-col items-center justify-center px-4 text-center ${className}`}
      style={{ background: frame.lit ? hex : "#05070b", color: frame.lit ? "#000" : hex, transition: "background-color 120ms linear, color 120ms linear" }}
      aria-label={`Beacon in ${colour}, match code ${code}`}
    >
      <div className="min-h-[2.4em] text-[clamp(2.2rem,11vw,3.6rem)] font-black uppercase leading-[1.05] tracking-tight">
        {frame.words ?? ""}
      </div>
      <div className="mt-3 whitespace-nowrap font-mono text-[clamp(3.5rem,22vw,7.5rem)] font-black leading-none tabular-nums">{code}</div>
      <div className="mt-2 text-sm font-semibold uppercase tracking-[0.2em] opacity-80">Match code</div>
    </div>
  );
}

// ---- The flashlight ----

const UNIT_MS = 300; // a dot. On and off at this pace is under two flashes a second.
const MORSE: { [letter: string]: string } = { H: "....", E: ".", L: ".-..", P: ".--." };

/** "HELP" in Morse as [light on?, milliseconds] steps, ending with a long pause before it repeats. */
export function morseHelp(): [boolean, number][] {
  const steps: [boolean, number][] = [];
  const letters = "HELP".split("");
  letters.forEach((letter, li) => {
    MORSE[letter].split("").forEach((mark, mi, marks) => {
      steps.push([true, mark === "." ? UNIT_MS : UNIT_MS * 3]);
      if (mi < marks.length - 1) steps.push([false, UNIT_MS]);
    });
    steps.push([false, li < letters.length - 1 ? UNIT_MS * 3 : UNIT_MS * 10]);
  });
  return steps;
}

/** True on an iPhone or iPad, where no web page may switch the flashlight. */
export function isApplePhone(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/**
 * The phone's light, spelling HELP in Morse while active. It needs a secure
 * (https) address, the camera's permission and a phone that lets a web page
 * switch the light: Android Chrome does, iPhones do not. `offered` is false
 * wherever it cannot work, so no dead button is shown.
 */
export function useMorseTorch(active: boolean) {
  const track = useRef<MediaStreamTrack | null>(null);
  const [on, setOn] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [offered, setOffered] = useState(false);
  const [apple, setApple] = useState(false);

  useEffect(() => {
    // Known only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setApple(isApplePhone());
    setOffered(!isApplePhone() && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia);
  }, []);

  function stop() {
    track.current?.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] }).catch(() => {});
    track.current?.stop();
    track.current = null;
    setOn(false);
  }

  async function start(quiet: boolean) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const t = stream.getVideoTracks()[0];
      const can = (t.getCapabilities?.() ?? {}) as { torch?: boolean };
      if (!can.torch) {
        t.stop();
        setOffered(false);
        setNote(quiet ? null : "This phone does not let a web page use the flashlight. Hold your screen up instead.");
        return;
      }
      track.current = t;
      setOn(true);
      setNote(null);
    } catch {
      setNote(quiet ? null : "The flashlight needs the camera's permission.");
    }
  }

  function toggle() {
    if (on) stop();
    else start(false);
  }

  // The light starts by itself with the beacon, once. If the phone says no, the screen signals alone.
  const tried = useRef(false);
  const begin = useRef(start);
  useEffect(() => {
    begin.current = start;
  });
  useEffect(() => {
    if (!active || !offered || tried.current) return;
    tried.current = true;
    begin.current(true);
  }, [active, offered]);

  // Spell the word, again and again.
  useEffect(() => {
    if (!on || !active) return;
    const steps = morseHelp();
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const [light, ms] = steps[i % steps.length];
      track.current?.applyConstraints({ advanced: [{ torch: light } as MediaTrackConstraintSet] }).catch(() => {});
      i += 1;
      timer = setTimeout(next, ms);
    };
    next();
    return () => {
      clearTimeout(timer);
      track.current?.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] }).catch(() => {});
    };
  }, [on, active]);

  // The light goes off when the beacon ends or the page closes.
  useEffect(() => {
    if (!active && track.current) {
      track.current.stop();
      track.current = null;
      setOn(false);
    }
  }, [active]);
  useEffect(() => () => track.current?.stop(), []);

  return { offered, apple, on, note, toggle };
}
