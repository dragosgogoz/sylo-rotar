"use client";

// A small, dismissible hint to keep Sylo on the phone's Home Screen, so help
// is one tap away without scanning the wristband again. It does not change
// what the phone allows a web page to do.

import { useEffect, useState } from "react";
import { Smartphone, X } from "lucide-react";
import { isApplePhone } from "@/components/participant/beacon";

const DISMISSED_KEY = "sylo.homehint";

type InstallEvent = Event & { prompt: () => Promise<void> };

/** What the phone allows: already installed, an iPhone (manual steps), or Android's own install prompt. */
export function useInstall() {
  const [standalone, setStandalone] = useState(false);
  const [apple, setApple] = useState(false);
  const [install, setInstall] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    // Known only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setApple(isApplePhone());
    setStandalone(
      window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
    );
    // Android Chrome offers its own install prompt; keep it for our button.
    const offer = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallEvent);
    };
    const done = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", offer);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  return { standalone, apple, install, installed };
}

export function HomeScreenHint() {
  const [dismissed, setDismissed] = useState(true);
  const { standalone, apple, install, installed } = useInstall();

  useEffect(() => {
    // Known only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDismissed(localStorage.getItem(DISMISSED_KEY) === "1");
  }, []);

  const show = !dismissed && !standalone && !installed;

  if (!show) return null;

  function dismiss() {
    localStorage.setItem(DISMISSED_KEY, "1");
    setDismissed(true);
  }

  return (
    <div className="mt-6 rounded-2xl bg-[#141a26] p-4 ring-1 ring-[#2f3850]">
      <div className="flex items-start gap-3">
        <Smartphone className="mt-0.5 size-5 shrink-0 text-[#aab3c5]" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Add Sylo to your Home Screen</p>
          {apple ? (
            <p className="mt-1 text-sm leading-relaxed text-[#aab3c5]">
              Tap <span className="font-semibold text-white">Share</span>, then <span className="font-semibold text-white">Add to Home Screen</span>. Help is then one tap away, without scanning again.
              It does not unlock the flashlight: on iPhone your screen is the signal.
            </p>
          ) : install ? (
            <p className="mt-1 text-sm leading-relaxed text-[#aab3c5]">Help is then one tap away, without scanning again.</p>
          ) : (
            <p className="mt-1 text-sm leading-relaxed text-[#aab3c5]">
              Open the browser menu, then <span className="font-semibold text-white">Add to Home screen</span>. Help is then one tap away, without scanning again.
            </p>
          )}
          {install ? (
            <button
              onClick={() => install.prompt().catch(() => {})}
              className="mt-3 min-h-[44px] rounded-xl bg-white px-4 text-sm font-bold text-black"
            >
              Install
            </button>
          ) : null}
        </div>
        <button onClick={dismiss} aria-label="Hide this hint" className="-mr-1 -mt-1 grid size-9 shrink-0 place-items-center rounded-lg text-[#aab3c5]">
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
