"use client";

// The step a phone sees the first time it opens a wristband's code: the
// wristband is linked, what Sylo does, and how to keep it on the Home Screen.
// The motion only moves things: nothing starts invisible, so a phone that
// pauses animations still shows the whole page.
// It never stands between a person and help: "I need help now" skips it.

import { useState } from "react";
import { Check, Hand, MapPin, PlusSquare, ScanLine, Share, ShieldCheck, Smartphone } from "lucide-react";
import { useInstall } from "@/components/participant/home-hint";

/** "BP-7K2M-91" is shown as "BP-••••-91": enough to recognise, not enough to copy. */
export function maskWristband(code: string): string {
  const parts = code.split("-");
  if (parts.length >= 3) return [parts[0], ...parts.slice(1, -1).map((p) => "•".repeat(p.length)), parts[parts.length - 1]].join("-");
  if (code.length <= 4) return code;
  return code.slice(0, 2) + "•".repeat(code.length - 4) + code.slice(-2);
}

const POINTS = [
  { Icon: Hand, words: "One tap asks for help. No account, no forms." },
  { Icon: MapPin, words: "The nearest team gets your location in the festival." },
  { Icon: Smartphone, words: "Your screen shows a colour, so the team finds you in the crowd." },
];

/**
 * Before the link: the person checks that the code on the screen is the one
 * printed on their own wristband. Someone who scanned another person's
 * wristband to help them goes straight to the buttons, and the call then
 * belongs to that wristband.
 */
function ConfirmWristband({ code, onMine, onHelp }: { code: string; onMine: () => void; onHelp: () => void }) {
  const [notMine, setNotMine] = useState(false);
  const ending = code.split("-").pop() ?? code.slice(-2);
  return (
    <div className="flex min-h-[calc(100dvh-7.5rem)] flex-col">
      <div className="flex flex-col items-center pt-6 text-center">
        <span className="grid size-16 place-items-center rounded-full bg-[#1c2230] ring-1 ring-[#2f3850]">
          <ScanLine className="size-8" aria-hidden />
        </span>
        <h1 className="mt-4 text-2xl font-bold leading-tight">{notMine ? "Not your wristband" : "Is this your wristband?"}</h1>
        <p className="mt-3 rounded-full bg-[#141a26] px-4 py-1.5 font-mono text-lg font-semibold tracking-wider ring-1 ring-[#2f3850]">{maskWristband(code)}</p>
        {notMine ? (
          <p className="mt-4 leading-relaxed text-[#cfd6e4]">
            To link your own phone, scan the code on your own wristband. If you scanned this one to help the person wearing it, go on: the call will be made for them.
          </p>
        ) : (
          <p className="mt-4 leading-relaxed text-[#cfd6e4]">
            Look at the code printed on your wristband. It should end in <span className="font-mono font-semibold text-white">{ending}</span>.
          </p>
        )}
      </div>
      <div className="mt-auto pb-2 pt-6">
        {notMine ? (
          <button onClick={onHelp} className="min-h-[56px] w-full rounded-2xl bg-white text-lg font-bold text-black active:scale-[0.99]">Get help for this person</button>
        ) : (
          <>
            <button onClick={onMine} className="min-h-[56px] w-full rounded-2xl bg-white text-lg font-bold text-black active:scale-[0.99]">Yes, this is mine</button>
            <button onClick={() => setNotMine(true)} className="mt-2 min-h-[52px] w-full rounded-2xl bg-[#1c2230] text-base font-semibold text-white ring-1 ring-[#3b4664]">No, it is someone else&apos;s</button>
          </>
        )}
        <button onClick={onHelp} className="mt-2 min-h-[48px] w-full text-[15px] font-semibold text-[#ff8a66] underline underline-offset-4">I need help now</button>
      </div>
    </div>
  );
}

export function WristbandLinked({ code, changed, onContinue, onHelp }: { code: string; changed: boolean; onContinue: () => void; onHelp: () => void }) {
  const { standalone, apple, install, installed } = useInstall();
  const [confirmed, setConfirmed] = useState(false);
  if (!confirmed) return <ConfirmWristband code={code} onMine={() => setConfirmed(true)} onHelp={onHelp} />;

  return (
    <div className="flex min-h-[calc(100dvh-7.5rem)] flex-col">
      <style>{`
        @keyframes sylo-link-pop { from { transform: scale(0.6) } to { transform: scale(1) } }
        @keyframes sylo-link-ring { from { transform: scale(0.8); opacity: 0.5 } to { transform: scale(1.9); opacity: 0 } }
        @keyframes sylo-link-rise { from { transform: translateY(10px) } to { transform: none } }
        .sylo-link-pop { animation: sylo-link-pop 420ms cubic-bezier(.2,.9,.3,1.2) both }
        .sylo-link-ring { animation: sylo-link-ring 1100ms ease-out 250ms }
        .sylo-link-rise { animation: sylo-link-rise 420ms ease-out both }
        @media (prefers-reduced-motion: reduce) {
          .sylo-link-pop, .sylo-link-ring, .sylo-link-rise { animation: none }
          .sylo-link-ring { opacity: 0 }
        }
      `}</style>

      <div className="flex flex-col items-center pt-2 text-center">
        <div className="relative grid size-16 place-items-center">
          <span className="sylo-link-ring absolute inset-0 rounded-full opacity-0 ring-2 ring-[#22c55e]" aria-hidden />
          <span className="sylo-link-pop grid size-16 place-items-center rounded-full bg-[#22c55e] text-[#04130a]">
            <Check className="size-9" strokeWidth={3} aria-hidden />
          </span>
        </div>
        <h1 className="sylo-link-rise mt-4 text-2xl font-bold leading-tight" style={{ animationDelay: "200ms" }}>
          {changed ? "Wristband changed" : "Wristband linked"}
        </h1>
        <p className="sylo-link-rise mt-2 rounded-full bg-[#141a26] px-4 py-1.5 font-mono text-lg font-semibold tracking-wider ring-1 ring-[#2f3850]" style={{ animationDelay: "260ms" }}>
          {maskWristband(code)}
        </p>
        <p className="sylo-link-rise mt-4 leading-relaxed text-[#cfd6e4]" style={{ animationDelay: "320ms" }}>
          This phone is now linked to your wristband. If you ever need help, one tap is enough.
        </p>
      </div>

      <ul className="sylo-link-rise mt-5 flex flex-col gap-3" style={{ animationDelay: "400ms" }}>
        {POINTS.map(({ Icon, words }) => (
          <li key={words} className="flex items-start gap-3 text-[15px] leading-snug text-[#cfd6e4]">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#1c2230] ring-1 ring-[#2f3850]">
              <Icon className="size-4 text-white" aria-hidden />
            </span>
            <span className="pt-1">{words}</span>
          </li>
        ))}
      </ul>

      {standalone || installed ? null : (
        <div className="sylo-link-rise mt-5 rounded-2xl bg-[#141a26] p-4 ring-1 ring-[#2f3850]" style={{ animationDelay: "480ms" }}>
          <p className="font-semibold">Keep Sylo one tap away</p>
          <p className="mt-1 text-sm text-[#aab3c5]">Add it to your Home Screen, so you never need to scan again.</p>
          {apple ? (
            <ol className="mt-3 flex flex-col gap-2 text-sm">
              <li className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#1c2230] ring-1 ring-[#2f3850]"><Share className="size-4" aria-hidden /></span>
                <span>1. Tap <span className="font-semibold text-white">Share</span> in the browser bar</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#1c2230] ring-1 ring-[#2f3850]"><PlusSquare className="size-4" aria-hidden /></span>
                <span>2. Choose <span className="font-semibold text-white">Add to Home Screen</span></span>
              </li>
            </ol>
          ) : install ? (
            <button onClick={() => install.prompt().catch(() => {})} className="mt-3 min-h-[44px] rounded-xl bg-[#1c2230] px-4 text-sm font-bold text-white ring-1 ring-[#3b4664]">
              Install Sylo
            </button>
          ) : (
            <p className="mt-3 text-sm text-[#cfd6e4]">
              Open the browser menu, then choose <span className="font-semibold text-white">Add to Home screen</span>.
            </p>
          )}
        </div>
      )}

      <div className="mb-4 mt-4 flex items-start gap-3 text-sm leading-relaxed text-[#aab3c5]">
        <ShieldCheck className="mt-0.5 size-5 shrink-0" aria-hidden />
        <p>This wristband is registered to its owner. Misuse can lead to removal from the festival.</p>
      </div>

      <div className="sticky bottom-0 -mx-5 mt-auto bg-gradient-to-t from-[#0b0e14] from-70% to-transparent px-5 pb-2 pt-6">
        <button onClick={onContinue} className="min-h-[56px] w-full rounded-2xl bg-white text-lg font-bold text-black active:scale-[0.99]">
          Continue
        </button>
        <button onClick={onHelp} className="mt-2 min-h-[48px] w-full text-[15px] font-semibold text-[#ff8a66] underline underline-offset-4">
          I need help now
        </button>
      </div>
    </div>
  );
}
