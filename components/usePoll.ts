"use client";

import { useEffect, useState } from "react";

/**
 * Asks an address again and again (once a second by default) and gives the
 * last good answer. A failed call keeps the old answer, so a screen does not
 * go blank when the network drops for a moment. Pass null to ask nothing.
 */
export function usePoll<T>(url: string | null, everyMs = 1000): { data: T | null; error: string | null } {
  // The answer is kept with the address it came from, so an old answer is never shown for a new address.
  const [got, setGot] = useState<{ url: string; data: T | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!url) return;
    let live = true;
    const setData = (data: T | null) => setGot((old) => ({ url, data, error: old?.url === url ? old.error : null }));
    const setError = (error: string | null) => setGot((old) => ({ url, data: old?.url === url ? old.data : null, error }));
    const load = async () => {
      try {
        const r = await fetch(url, { cache: "no-store" });
        const body = await r.json();
        if (!live) return;
        if (r.ok) {
          setData(body as T);
          setError(null);
        } else {
          setError(body?.error ?? `The server answered ${r.status}.`);
          if (r.status === 404) setData(null);
        }
      } catch {
        if (live) setError("No connection. Trying again.");
      }
    };
    load();
    const timer = setInterval(load, everyMs);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [url, everyMs]);

  if (!url || got?.url !== url) return { data: null, error: null };
  return { data: got.data, error: got.error };
}
