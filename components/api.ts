// Calls to the backend's addresses. Each gives the answer, or the backend's
// own plain words when it refuses (400, 404, 409).

import type { Case, CaseKind, Site } from "@/lib/shapes";

export type Answer<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

async function send<T>(url: string, body: object): Promise<Answer<T>> {
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const answer = await r.json();
    if (r.ok) return { ok: true, data: answer as T };
    return { ok: false, status: r.status, error: answer?.error ?? `The server answered ${r.status}.` };
  } catch {
    return { ok: false, status: 0, error: "No connection. Try again." };
  }
}

export async function getSite(): Promise<Site> {
  const r = await fetch("/api/site");
  return r.json();
}

/** `place` is for tests only: it puts the caller in that place. Without it the backend decides. */
export const openCase = (kind: CaseKind, device: string, place?: string) =>
  send<Case>("/api/cases", place ? { kind, device, place } : { kind, device });

export const assignCase = (id: string, team: string) => send<Case>(`/api/cases/${id}/assign`, { team });

export const setStatus = (id: string, status: "with_person" | "closed", note?: string) =>
  send<Case>(`/api/cases/${id}/status`, note ? { status, note } : { status });

export const setBlink = (id: string, on: boolean) => send<Case>(`/api/cases/${id}/blink`, { on });
