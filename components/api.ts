// Calls to the backend's addresses. Each gives the answer, or the backend's
// own plain words when it refuses (400, 404, 409).

import type { Case, CaseKind, SimAction, Site } from "@/lib/shapes";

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

/**
 * `at` is for tests only: the caller's spot, in metres on the site plan. Without it the backend decides.
 * `more` carries the wristband's code and the caller's own short line, when there is one.
 */
export const openCase = (kind: CaseKind, device: string, at?: { x: number; y: number }, more?: { wristband?: string; note?: string }) =>
  send<Case>("/api/cases", {
    kind,
    device,
    ...(at ? { x: at.x, y: at.y } : {}),
    ...(more?.wristband ? { wristband: more.wristband } : {}),
    ...(more?.note ? { note: more.note } : {}),
  });

/** The crowd's test actions: start or end a set, pack a place, reset everything. */
export const sim = (body: SimAction) => send<{ ok: true }>("/api/sim", body);

/** Starts or stops the control room's fixed story. */
export const demo = (action: "start" | "stop") => send<{ ok: true }>("/api/demo", { action });

export const assignCase = (id: string, team: string) => send<Case>(`/api/cases/${id}/assign`, { team });

export const setStatus = (id: string, status: "with_person" | "closed", note?: string, falseAlarm?: boolean) =>
  send<Case>(`/api/cases/${id}/status`, { status, ...(note ? { note } : {}), ...(falseAlarm ? { false_alarm: true } : {}) });

export const setBlink = (id: string, on: boolean) => send<Case>(`/api/cases/${id}/blink`, { on });
