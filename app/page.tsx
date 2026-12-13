"use client";

// The participant page ("Sylo Help"): what the wristband code opens.
// Dark, one hand, no account. One tap sends the call. Then the page shows where
// the call stands, the match code the team will ask for, and, while a team is
// on its way, a beacon in the case's colour so the team can find the phone in
// the crowd.
//
// This page never asks for /api/state: that answer holds everyone's calls.

import { Logo } from "@/components/brand/logo";
import { useEffect, useState } from "react";
import { Check, ChevronLeft, Flashlight, Maximize2, Phone, ShieldCheck, Users, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { Case, CaseKind, FanView, Point } from "@/lib/shapes";
import { CASE_KINDS } from "@/lib/shapes";
import { usePoll } from "@/components/usePoll";
import { getSite, openCase, setBlink, setStatus } from "@/components/api";
import { COLOUR_HEX, KIND, minutesText, TEAM } from "@/components/labels";
import { SiteMap, type SiteWithGround } from "@/components/map/SiteMap";
import { placeAt } from "@/components/steps";
import { BeaconSign, useBeacon, useMorseTorch } from "@/components/participant/beacon";
import { HomeScreenHint } from "@/components/participant/home-hint";
import { WristbandLinked } from "@/components/participant/welcome";

const DEVICE_KEY = "sylo.device";
const CASE_KEY = "sylo.case";
const WRISTBAND_KEY = "sylo.wristband";
/** The wristband code this phone has already been shown the "linked" step for. */
const WELCOMED_KEY = "sylo.welcomed";

/**
 * What to do while waiting, for each button. Kept generic and safe on
 * purpose: this page does not give medical instructions.
 */
const WAITING_LINES: { [K in CaseKind]?: string[] } = {
  collapsed: ["Stay with the person.", "Make space around them.", "If you know CPR and they are not breathing, start it."],
  hurt: ["Stay with the person.", "Keep them still and calm.", "Make space around them."],
  tight: ["Move toward the edge of the crowd, away from the front of the stage."],
  lost: ["Stay where you are if it is safe. It is easier to find someone who is not moving."],
  unsafe: ["Stay near other people and in the light if you can."],
  danger: ["Move away from it now, and take the people near you along.", "Do not go back for your things."],
  report: ["Do not step in yourself. The control room has your report and where you are."],
};

/** One more tap that tells the team what to expect. */
const QUESTIONS: { [K in "lost" | "danger" | "report"]: { title: string; why: string; options: string[] } } = {
  lost: { title: "Which one is it?", why: "So the steward knows who to look for.", options: ["I am lost", "I lost someone"] },
  danger: {
    title: "What do you see?",
    why: "Security and the control room are told at once. If lives are in danger, also call 112.",
    options: ["Fire or smoke", "Something fell or is about to fall", "A fence or barrier gave way", "Another danger"],
  },
  report: {
    title: "What did you see?",
    why: "It goes quietly to the control room. Nothing on your screen shows that you reported it.",
    options: ["A fight", "Theft or pickpocketing", "Someone selling drugs", "A weapon", "Something else"],
  },
};

function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = `d-${crypto.randomUUID()}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

/**
 * The wristband's code. The QR on a wristband opens /?w=<code>; the code is
 * kept on the phone with the device id, so a later visit without the QR is
 * still the same wristband. In this demo the codes are invented: nothing
 * checks them against a ticketing system, and no name is ever stored.
 */
function readWristband(): { code: string | null; welcome: "linked" | "changed" | null } {
  const before = localStorage.getItem(WRISTBAND_KEY);
  const scanned = new URLSearchParams(window.location.search).get("w")?.trim().toUpperCase();
  if (scanned && /^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(scanned) && scanned.length >= 4 && scanned.length <= 24) {
    localStorage.setItem(WRISTBAND_KEY, scanned);
    // The "linked" step is shown once per wristband on this phone.
    // Judged by the last wristband this phone was welcomed for, so reading twice gives the same answer.
    const last = localStorage.getItem(WELCOMED_KEY);
    return { code: scanned, welcome: last === scanned ? null : last ? "changed" : "linked" };
  }
  return { code: before, welcome: null };
}

export default function Participant() {
  // null until the browser's storage has been read, so the buttons do not flash before a kept call.
  const [ready, setReady] = useState(false);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [wristband, setWristband] = useState<string | null>(null);
  // The "wristband linked" step, the first time this phone opens a wristband's code.
  const [welcome, setWelcome] = useState<"linked" | "changed" | null>(null);
  const [sending, setSending] = useState<CaseKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // "I'm lost / I lost someone" asks one more thing before it sends.
  const [asking, setAsking] = useState<"lost" | "danger" | "report" | null>(null);
  // Test mode (the address ends in ?test): pick where the caller stands.
  const [testSite, setTestSite] = useState<SiteWithGround | null>(null);
  const [spot, setSpot] = useState<Point | null>(null);
  const [spotWords, setSpotWords] = useState<string | null>(null);

  function pickSpot(p: Point) {
    if (!testSite) return;
    // Only ground the public can walk on: '.' or an emergency lane.
    const w = testSite.walkable;
    const cell = w ? w.grid[Math.floor(p.y / w.cell)]?.[Math.floor(p.x / w.cell)] : ".";
    if (cell !== "." && cell !== "e") {
      setSpotWords("The public cannot stand there. Tap the light ground.");
      return;
    }
    setSpot(p);
    setSpotWords(null);
  }

  useEffect(() => {
    // Read once, after the page is in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCaseId(localStorage.getItem(CASE_KEY));
    const band = readWristband();
    setWristband(band.code);
    setWelcome(band.welcome);
    setReady(true);
    if (new URLSearchParams(window.location.search).has("test")) {
      getSite().then(setTestSite).catch(() => {});
    }
  }, []);

  const { data: view, error } = usePoll<FanView>(caseId ? `/api/cases/${caseId}` : null);

  function forget() {
    localStorage.removeItem(CASE_KEY);
    setCaseId(null);
  }

  async function ask(kind: CaseKind, note?: string) {
    setSending(kind);
    setProblem(null);
    const answer = await openCase(kind, deviceId(), spot ?? undefined, { wristband: wristband ?? undefined, note });
    setSending(null);
    if (!answer.ok) {
      setProblem(answer.error);
      return;
    }
    setAsking(null);
    localStorage.setItem(CASE_KEY, answer.data.id);
    setCaseId(answer.data.id);
  }

  if (!ready) return <Shell />;

  function welcomed() {
    if (wristband) localStorage.setItem(WELCOMED_KEY, wristband);
    setWelcome(null);
  }

  // An open call always comes first; so does anyone who taps "I need help now".
  if (!caseId && welcome && wristband) {
    return (
      <Shell>
        <WristbandLinked code={wristband} changed={welcome === "changed"} onContinue={welcomed} onHelp={welcomed} />
      </Shell>
    );
  }

  if (!caseId && asking) {
    const q = QUESTIONS[asking];
    return (
      <Shell>
        <button onClick={() => setAsking(null)} className="-ml-1 flex min-h-[44px] items-center gap-1 text-[#aab3c5]">
          <ChevronLeft className="size-5" aria-hidden /> Back
        </button>
        <h1 className="mt-2 text-2xl font-bold leading-tight">{q.title}</h1>
        <p className="mt-1 text-[#aab3c5]">{q.why}</p>
        <div className="mt-5 flex flex-col gap-3">
          {q.options.map((one) => ({ words: one, note: one })).map((one) => (
            <button
              key={one.note}
              disabled={sending !== null}
              onClick={() => ask(asking, one.note)}
              className="min-h-[68px] rounded-2xl bg-[#1c2230] px-4 text-left text-lg font-semibold text-white ring-1 ring-[#2f3850] active:scale-[0.99] disabled:opacity-60"
            >
              {sending ? "Sending…" : one.words}
            </button>
          ))}
        </div>
        {problem ? <p className="mt-4 rounded-xl bg-[#3b1212] px-4 py-3 text-[#ffb4b4]">{problem}</p> : null}
      </Shell>
    );
  }

  if (!caseId) {
    return (
      <Shell>
        <h1 className="text-2xl font-bold leading-tight">Need help?</h1>
        <p className="mt-1 text-[#aab3c5]">One tap. A festival team comes to you.</p>
        {testSite ? (
          <div className="mt-4 rounded-xl bg-[#1c2230] p-3 ring-1 ring-[#ffb020]">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold text-[#ffb020]">Test mode: tap the map where you are</span>
              {spot ? <button className="underline" onClick={() => setSpot(null)}>Clear</button> : null}
            </div>
            <div className="mt-2 overflow-hidden rounded-lg">
              <SiteMap site={testSite} state={null} theme="dark" compact onPickPoint={pickSpot} marker={spot} className="aspect-square w-full" />
            </div>
            <p className="mt-2 text-sm text-[#aab3c5]">
              {spotWords ?? (spot ? `You are in ${placeAt(testSite, spot)?.name ?? "open ground"}. Now pick what you need.` : "No spot picked: the control page decides where you are.")}
            </p>
          </div>
        ) : null}
        <div className="mt-5 flex flex-col gap-3">
          {CASE_KINDS.map((kind) => {
            const k = KIND[kind];
            const urgent = kind === "collapsed";
            return (
              <button
                key={kind}
                disabled={sending !== null}
                onClick={() => (kind === "lost" || kind === "danger" || kind === "report" ? setAsking(kind) : ask(kind))}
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
        {wristband ? (
          <div className="mt-5 flex items-start gap-3 text-sm leading-relaxed text-[#aab3c5]">
            <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
            <p>
              <span className="font-mono font-semibold text-white">Wristband {wristband}</span>
              <br />
              This wristband is registered to its owner. Misuse can lead to removal from the festival.
            </p>
          </div>
        ) : null}
        <a href="tel:112" className="mt-6 flex items-center justify-center gap-2 text-[#aab3c5] underline">
          <Phone className="size-4" aria-hidden /> In danger of life: call 112
        </a>
        {wristband ? null : <HomeScreenHint />}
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
  const beaconOn = c.status === "assigned" && c.blink;
  const frame = useBeacon(beaconOn, c.team_kind);
  const torch = useMorseTorch(beaconOn);
  const lines = c.status === "open" || c.status === "assigned" ? WAITING_LINES[c.kind] : undefined;
  // The sign can fill the whole screen, for holding the phone up.
  const [full, setFull] = useState(false);
  const [friend, setFriend] = useState(false);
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

  if (beaconOn && full) {
    return (
      <button onClick={() => setFull(false)} className="fixed inset-0 z-50 block w-full" aria-label="Leave full screen">
        <BeaconSign colour={c.colour} code={c.code} frame={frame} className="h-dvh" />
        <span className="absolute inset-x-0 bottom-6 text-center text-sm font-semibold" style={{ color: frame.lit ? "#000" : "#fff", opacity: 0.75 }}>
          Hold the phone up, screen out. Tap to go back.
        </span>
      </button>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[#0b0e14] text-white">
      {beaconOn ? (
        <button onClick={() => setFull(true)} className="relative block w-full" aria-label="Fill the screen with the beacon">
          <BeaconSign colour={c.colour} code={c.code} frame={frame} className="h-[46dvh] min-h-[280px]" />
          <span className="absolute right-3 top-3 flex items-center gap-1.5 rounded-lg bg-black/70 px-2.5 py-1.5 text-xs font-semibold text-white">
            <Maximize2 className="size-3.5" aria-hidden /> Fill the screen
          </span>
        </button>
      ) : null}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pb-8 pt-5">
        <div className="flex items-center justify-between text-sm text-[#aab3c5]">
          <span>{KIND[c.kind].short}</span>
          <span className="font-mono">{c.id}</span>
        </div>

        <p className={`font-bold leading-tight ${beaconOn ? "mt-3 text-xl" : "mt-6 text-[1.75rem]"}`}>{view.message}</p>
        {view.team_name ? (
          <p className="mt-2 text-lg text-[#d5dbe8]">
            {view.team_name}
            {c.status === "assigned" && c.minutes !== null ? ` · about ${minutesText(c.minutes)}` : ""}
          </p>
        ) : null}
        {beaconOn ? (
          <p className="mt-2 flex items-center gap-2 font-semibold" style={{ color: hex }}>
            <Users className="size-5" aria-hidden />
            {view.friends > 0 ? `${view.friends + 1} phones are signalling ${c.colour}.` : `Your screen is signalling ${c.colour}. Hold it up, screen out.`}
          </p>
        ) : null}

        {!beaconOn ? (
          <div className="mt-5 flex items-center gap-4 rounded-2xl bg-[#141a26] px-4 py-3 ring-1 ring-[#2f3850]">
            <span className="shrink-0 whitespace-nowrap font-mono text-5xl font-black leading-none tabular-nums" style={{ color: hex }}>{c.code}</span>
            <span className="text-sm leading-snug text-[#aab3c5]">Your match code. The team will ask for it, so they know it is you.</span>
          </div>
        ) : null}

        <Progress c={c} />

        {c.kind === "collapsed" ? (
          <a href="tel:112" className="mt-5 flex min-h-[64px] items-center justify-center gap-3 rounded-2xl bg-white text-xl font-bold text-[#b91c1c]">
            <Phone className="size-6" aria-hidden /> Call 112
          </a>
        ) : null}

        {lines ? (
          <ul className="mt-5 space-y-1.5 text-lg">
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
          {beaconOn && torch.offered ? (
            <button onClick={torch.toggle} className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1c2230] px-4 text-lg font-semibold text-white ring-1 ring-[#2f3850]">
              <Flashlight className="size-5" aria-hidden /> {torch.on ? "Turn the flashlight off" : "Flash HELP with my flashlight"}
            </button>
          ) : null}
          {beaconOn && torch.on ? <p className="text-center text-sm text-[#aab3c5]">Your flashlight is spelling HELP in Morse code.</p> : null}
          {beaconOn && torch.apple ? (
            <p className="text-center text-sm text-[#aab3c5]">iPhone does not let a web page use the flashlight. Hold your screen up instead.</p>
          ) : null}
          {torch.note ? <p className="text-center text-sm text-[#aab3c5]">{torch.note}</p> : null}
          {beaconOn ? (
            <button onClick={() => setFriend(true)} className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1c2230] px-4 text-lg font-semibold text-white ring-1 ring-[#2f3850]">
              <Users className="size-5" aria-hidden /> Add a friend&apos;s phone
            </button>
          ) : null}
          {beaconOn && c.kind === "unsafe" ? (
            <button onClick={() => setBlink(c.id, false)} className="min-h-[56px] w-full rounded-2xl bg-[#1c2230] px-4 text-lg font-semibold text-white ring-1 ring-[#2f3850]">
              Stop signalling
            </button>
          ) : null}
          {offline ? <p className="text-center text-sm text-[#ffb020]">{offline}</p> : null}
          {cancelWords ? <p className="text-center text-sm text-[#ffb4b4]">{cancelWords}</p> : null}
          {c.status === "with_person" ? null : sure ? (
            <div className="flex gap-3">
              <button onClick={cancel} className="min-h-[52px] flex-1 rounded-2xl bg-[#1c2230] px-3 text-base font-semibold text-white ring-1 ring-white/40">
                Yes, cancel my call
              </button>
              <button onClick={() => setSure(false)} className="min-h-[52px] flex-1 rounded-2xl bg-white px-3 text-base font-semibold text-black">
                Keep it
              </button>
            </div>
          ) : (
            <button onClick={() => setSure(true)} className="min-h-[44px] w-full text-base text-[#aab3c5] underline">
              I don&apos;t need help any more
            </button>
          )}
        </div>
      </main>

      {friend ? <FriendSheet c={c} onClose={() => setFriend(false)} /> : null}
    </div>
  );
}

/** Where the call stands, one line a step. Only what the server has confirmed is ticked. */
function Progress({ c }: { c: Case }) {
  const sent = true; // this page only exists once the server answered with the case
  const assigned = c.status === "assigned" || c.status === "with_person";
  const here = c.status === "with_person";
  const team = c.team_kind ? TEAM[c.team_kind].label.toLowerCase() : null;
  const steps = [
    { done: sent, words: "Call sent" },
    { done: sent, words: "The control room has it" },
    { done: assigned, words: team ? `A ${team} team is assigned` : "A team is assigned", now: !assigned },
    { done: here, words: assigned && !here ? "The team is on its way to you" : "The team is with you", now: assigned && !here },
  ];
  // A report with no kind of team ("too tight", "something else") may be handled from the
  // control room alone, so it does not promise a team until one is really assigned.
  const shown = c.team_kind || assigned ? steps : steps.slice(0, 2);
  return (
    <ol className="mt-5 space-y-2">
      {shown.map((step) => (
        <li key={step.words} className={`flex items-center gap-3 ${step.done ? "text-white" : step.now ? "text-[#d5dbe8]" : "text-[#6b7690]"}`}>
          <span className={`grid size-6 shrink-0 place-items-center rounded-full ${step.done ? "bg-[#16c253] text-black" : "ring-1 ring-current"}`}>
            {step.done ? <Check className="size-4" aria-hidden /> : step.now ? <span className="size-2 animate-pulse rounded-full bg-current" /> : null}
          </span>
          <span className={step.done || step.now ? "font-medium" : ""}>{step.words}{step.now ? "…" : ""}</span>
        </li>
      ))}
    </ol>
  );
}

/** The code and the link that turn a friend's phone into a second beacon. */
function FriendSheet({ c, onClose }: { c: Case; onClose: () => void }) {
  const url = `${window.location.origin}/beacon/${c.id}?k=${encodeURIComponent(c.beacon_key)}`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/70" onClick={onClose}>
      <div className="mx-auto w-full max-w-md rounded-t-3xl bg-[#141a26] px-5 pb-8 pt-5 ring-1 ring-[#2f3850]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xl font-bold">Add a friend&apos;s phone</p>
            <p className="mt-1 text-sm leading-relaxed text-[#aab3c5]">
              Your friend scans this with their camera. Their screen signals in the same colour, so the team sees you from further away. It shows nothing else about your call.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#1c2230]">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="mt-4 flex justify-center">
          <div className="rounded-2xl bg-white p-3"><QRCodeSVG value={url} size={200} marginSize={1} /></div>
        </div>
        <button
          onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true)).catch(() => {})}
          className="mt-4 w-full break-all rounded-xl bg-[#1c2230] px-3 py-3 text-left font-mono text-xs text-[#d5dbe8] ring-1 ring-[#2f3850]"
        >
          {url.replace(/^https?:\/\//, "")}
          <span className="mt-1 block font-sans text-sm font-semibold text-white">{copied ? "Link copied" : "Tap to copy the link"}</span>
        </button>
      </div>
    </div>
  );
}

function Shell({ children }: { children?: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-[#0b0e14] text-white">
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-8 pt-6">
        <div className="mb-5 flex items-center gap-2.5">
          <Logo className="size-8 rounded-lg" />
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
