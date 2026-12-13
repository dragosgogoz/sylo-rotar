// The demo's script: one fixed story the control room plays by itself, so the
// presenter can talk instead of clicking. Plain code and a clock; what each
// step does to the app is handed in, so the order can be tested without it.

export type DemoStepId = "calm" | "set" | "camera" | "call" | "send" | "change" | "arrive" | "found" | "fire" | "fire-change" | "lost" | "lost-change" | "report" | "wrap" | "end";

export type DemoStep = {
  id: DemoStepId;
  /** The line the control room shows while this step is on. */
  label: string;
  /** Seconds after the start, for the steps that go by the clock. */
  at: number;
};

/**
 * The story. "arrive" comes when the team reaches the person, or at its time
 * here at the latest; the steps after it keep their distance from it.
 */
export const DEMO_STEPS: DemoStep[] = [
  { id: "calm", at: 0, label: "A calm evening. 60,000 people on site." },
  { id: "set", at: 5, label: "The headline set starts. The front fills." },
  { id: "camera", at: 20, label: "Camera 1 confirms: shoulder to shoulder." },
  { id: "call", at: 27, label: "A fan taps one button." },
  { id: "send", at: 33, label: "The nearest free medic gets the fastest way, not the shortest." },
  { id: "change", at: 38, label: "The crowd moved. Sylo changes the way." },
  { id: "arrive", at: 95, label: "The medic is with the person." },
  { id: "found", at: 101, label: "Found by colour and match code." },
  { id: "fire", at: 108, label: "Fire at the east market. Security goes, not a medic." },
  { id: "fire-change", at: 114, label: "A crowd gathers on the way. Sylo sends security round it." },
  { id: "lost", at: 124, label: "A lost friend at the north food court. A steward goes; the medics stay free." },
  { id: "lost-change", at: 130, label: "The lane ahead fills up. The steward's way changes while walking." },
  { id: "report", at: 140, label: "A report. No team is sent: the control room decides." },
  { id: "wrap", at: 148, label: "Every call has its own colour, its own team, its own live way." },
  { id: "end", at: 175, label: "" },
];

/** What the script may do to the app. Each returns quickly and never throws for a step that cannot happen. */
export type DemoActions = {
  reset(): void;
  setStarts(): void;
  cameraReads(): void;
  /** Opens the call; gives its id, or null if it could not be opened. */
  openCall(): string | null;
  /** Sends the suggested team, unless the presenter already sent one. */
  send(caseId: string): void;
  /** Packs a zone on the team's way, so the way may change. */
  packTheWay(caseId: string): void;
  /** True while the team's way has just been changed because of the crowd. */
  wayChanged(caseId: string): boolean;
  /** True once the team stands by the person. */
  arrived(caseId: string): boolean;
  withPerson(caseId: string): void;
  close(caseId: string): void;
  /** Opens one more call of this kind somewhere else on the site and sends its team, if that kind gets one. */
  another(kind: "danger" | "lost" | "report"): string | null;
};

export type DemoRun = {
  /** When it started, in milliseconds. */
  started: number;
  /** How many steps have been played. */
  played: number;
  case: string | null;
  /** When the team reached the person, in milliseconds; null before. */
  arrived_at: number | null;
  /** True once the team's way really changed. Until then that step's line is not shown: the story never claims it. */
  changed: boolean;
  /** The later calls of the story, by the step that opened them. */
  others: { [step: string]: string | null };
  /** The later "way changed" steps that really happened. */
  changes: string[];
  /** The later calls whose team has reached the person. */
  reached: string[];
};

export function startDemo(now: number): DemoRun {
  return { started: now, played: 0, case: null, arrived_at: null, changed: false, others: {}, changes: [], reached: [] };
}

function index(id: DemoStepId): number {
  return DEMO_STEPS.findIndex((s) => s.id === id);
}

/** When a step is due, in milliseconds. The steps after the arrival follow the arrival, not the clock alone. */
function dueAt(run: DemoRun, i: number): number {
  const step = DEMO_STEPS[i];
  const arrive = DEMO_STEPS[index("arrive")];
  if (i > index("arrive") && run.arrived_at !== null) return run.arrived_at + (step.at - arrive.at) * 1000;
  return run.started + step.at * 1000;
}

function play(run: DemoRun, step: DemoStep, now: number, actions: DemoActions) {
  if (step.id === "calm") actions.reset();
  if (step.id === "set") actions.setStarts();
  if (step.id === "camera") actions.cameraReads();
  if (step.id === "call") run.case = actions.openCall();
  if (step.id === "fire") run.others.fire = actions.another("danger");
  if (step.id === "lost") run.others.lost = actions.another("lost");
  if (step.id === "report") actions.another("report");
  const other = step.id === "fire-change" ? run.others.fire : step.id === "lost-change" ? run.others.lost : null;
  if (other) actions.packTheWay(other);
  if (step.id === "end") {
    // The story leaves no call behind with a team that nobody will ever move.
    for (const id of Object.values(run.others)) {
      if (!id) continue;
      actions.withPerson(id);
      actions.close(id);
    }
  }
  if (!run.case) return;
  if (step.id === "send") actions.send(run.case);
  if (step.id === "change") actions.packTheWay(run.case);
  if (step.id === "arrive") {
    actions.withPerson(run.case);
    run.arrived_at = now;
  }
  if (step.id === "found") actions.close(run.case);
}

/**
 * Brings the story up to now. Call it as often as you like: each step is
 * played once, in order. Gives false once the story is over.
 */
export function tickDemo(run: DemoRun, now: number, actions: DemoActions): boolean {
  while (run.played < DEMO_STEPS.length) {
    const step = DEMO_STEPS[run.played];
    // The team may reach the person before the clock says so.
    const early = step.id === "arrive" && run.case !== null && run.played > index("send") && actions.arrived(run.case);
    if (!early && now < dueAt(run, run.played)) break;
    play(run, step, now, actions);
    run.played += 1;
  }
  // Between the packing and the arrival, watch for the way to change.
  if (!run.changed && run.case && run.played === index("change") + 1 && actions.wayChanged(run.case)) run.changed = true;
  // A later call's team that reaches its person says so, as the team's phone would.
  for (const id of Object.values(run.others)) {
    if (id && !run.reached.includes(id) && actions.arrived(id)) {
      actions.withPerson(id);
      run.reached.push(id);
    }
  }
  // The same for the later calls, each until its team arrives.
  for (const [change, opener] of [["fire-change", "fire"], ["lost-change", "lost"]] as const) {
    const id = run.others[opener];
    if (id && run.played > index(change) && !run.changes.includes(change) && actions.wayChanged(id)) run.changes.push(change);
  }
  return run.played < DEMO_STEPS.length;
}

/** The step that is on now, for the screens; null before the first and after the last. */
export function demoView(run: DemoRun | null): { step: DemoStepId; label: string; started_at: string; number: number; of: number } | null {
  if (!run || run.played === 0 || run.played >= DEMO_STEPS.length) return null;
  let i = run.played - 1;
  // A way that did not change is not announced: the line before it stays.
  if (DEMO_STEPS[i].id === "change" && !run.changed) i -= 1;
  if ((DEMO_STEPS[i].id === "fire-change" || DEMO_STEPS[i].id === "lost-change") && !run.changes.includes(DEMO_STEPS[i].id)) i -= 1;
  const step = DEMO_STEPS[i];
  return { step: step.id, label: step.label, started_at: new Date(run.started).toISOString(), number: i + 1, of: DEMO_STEPS.length - 1 };
}
