// The shared shapes. They mirror the contract at the end of docs/FRONTEND.md
// and docs/BACKEND.md. Change the contract first, in both files, then this.

export type PlaceType =
  | "stage"
  | "arena"
  | "junction"
  | "entrance"
  | "gate"
  | "food"
  | "service"
  | "medical"
  | "security"
  | "backstage"
  | "hub";

export type PathUse = "public" | "emergency" | "service";

export type Place = {
  id: string;
  name: string;
  type: PlaceType;
  /** Metres. x and y are the top-left corner. */
  x: number;
  y: number;
  width: number;
  height: number;
};

export type Path = {
  from: string;
  to: string;
  use: PathUse;
  /** Metres. */
  width: number;
};

export type Site = {
  name: string;
  width: number;
  height: number;
  places: Place[];
  paths: Path[];
  /** The ground, square by square. The route is searched over it; without it the route is a straight line. */
  walkable?: Walkable;
  /** The public screens that can show a message to the people near them. */
  screens?: Screen[];
};

export type Walkable = {
  /** Metres per square. */
  cell: number;
  cols: number;
  rows: number;
  key: { [char: string]: string };
  /** `rows` strings of `cols` characters, grid[row][col]: "#" blocked, "." public ground, "e" emergency lane, "s" staff only. */
  grid: string[];
};

/** The crowd as the screens get it. Squares are numbered row * cols + col, like the walkable ground. */
export type CrowdState = {
  /** Metres per square. */
  cell: number;
  cols: number;
  rows: number;
  /** The people on each square, packed: see lib/pack.ts. */
  people: string;
  /** Everyone on the site now. */
  total: number;
};

export type CaseKind = "collapsed" | "hurt" | "unsafe" | "danger" | "tight" | "lost" | "report" | "other";
export type TeamKind = "medic" | "security" | "steward";
export type Colour = "green" | "blue" | "magenta" | "orange" | "cyan" | "yellow" | "violet" | "white";
export type CaseStatus = "open" | "assigned" | "with_person" | "closed";
export type Level = 1 | 2 | 3 | 4 | 5;

export type Case = {
  id: string;
  kind: CaseKind;
  /** null: the case stays with the hub. */
  team_kind: TeamKind | null;
  /** 1 is the most urgent. */
  urgency: 1 | 2 | 3;
  x: number;
  y: number;
  place: string;
  note: string;
  colour: Colour;
  blink: boolean;
  status: CaseStatus;
  suggested_team: string | null;
  team: string | null;
  minutes: number | null;
  opened_at: string;
  assigned_at: string | null;
  with_person_at: string | null;
  closed_at: string | null;
  /** The code of the wristband that called, if the page was opened from one. A code, never a name. */
  wristband: string | null;
  /** True when this wristband's earlier calls were closed as false alarms. */
  flagged: boolean;
  /** The match code shown on the caller's screen and the team's: the colour's letter and the case number, "G-14". */
  code: string;
  /** Opens the beacon page for this case on a friend's phone. Not a secret from the hub or the team. */
  beacon_key: string;
};

export type Team = {
  id: string;
  name: string;
  kind: TeamKind;
  x: number;
  y: number;
  place: string;
  status: "free" | "busy";
  case: string | null;
};

export type Point = { x: number; y: number };

export type Warning = { place: string; level: number; reports: number; since: string };

export type State = {
  now: string;
  cases: Case[];
  teams: Team[];
  /** The simulated crowd: how many people stand on each square of the ground. */
  crowd: CrowdState;
  level: { [placeId: string]: Level };
  warnings: Warning[];
  /** The cameras and what the model last read from each. A reading in use has already set `level` for its places. */
  cameras: CameraView[];
  /** The control room's fixed story, while it plays; null or absent otherwise. */
  demo?: DemoView | null;
  /** The site's screens and what each shows now. Absent on a site without screens. */
  screens?: ScreenView[];
};

/** The step of the demo's story that is on now. */
export type DemoView = { step: string; label: string; started_at: string; number: number; of: number };

/** A public screen on the site. */
export type Screen = { id: string; label: string; x: number; y: number };

/** What a screen shows now. An empty message means its usual festival content. */
export type ScreenView = { id: string; message: string; tone: "none" | "crowd" | "medical" };

/** One camera, as the screens see it. The reading is an estimate from a vision model, not a head count. */
export type CameraView = {
  id: string;
  name: string;
  /** The places it watches. */
  places: string[];
  /** The clip that stands in for the live picture. */
  clip: string;
  /** Where the picture is from, in words for the screen. */
  source: string;
  /** A frame is being read now. */
  busy: boolean;
  /** Why the last frame could not be read, or null. */
  error: string | null;
  reading: {
    level: Level;
    people_per_m2: string;
    confidence: "low" | "medium" | "high";
    reason: string;
    at: string;
    /** How long the model took, in milliseconds. */
    took_ms: number;
    /** True while the reading is young enough to set the level of its places. */
    in_use: boolean;
  } | null;
};

export type NewCase = {
  kind: CaseKind;
  device: string;
  x?: number;
  y?: number;
  place?: string;
  /** The wristband's code, from the QR on it. */
  wristband?: string;
  /** A short line from the caller ("I lost someone"). */
  note?: string;
};

export type FanView = {
  case: Case;
  team_name: string | null;
  message: string;
  /** Friends' phones showing this case's beacon in the last ten seconds. */
  friends: number;
};

/** All a friend's phone is told about a case: enough to blink, nothing about the person. */
export type BeaconView = {
  colour: Colour;
  code: string;
  status: CaseStatus;
  team_kind: TeamKind | null;
  blink: boolean;
};

export type Route = {
  case: string;
  team: string;
  stops: string[];
  entry: string;
  zone: string;
  metres_in: number;
  minutes: number;
  points: Point[];
  changed_because: string | null;
};

export type SimAction =
  | { action: "set_starts"; stage: string }
  | { action: "set_ends"; stage: string }
  | { action: "surge"; place: string }
  | { action: "caller_zone"; place: string }
  | { action: "reset" };

export type ApiError = { error: string };

export const CASE_KINDS: CaseKind[] = ["collapsed", "hurt", "unsafe", "danger", "tight", "lost", "report", "other"];

/** What each button means. The backend applies it; the frontend only sends the kind. */
export const KIND_RULES: {
  [K in CaseKind]: { team_kind: TeamKind | null; urgency: 1 | 2 | 3; blink: boolean };
} = {
  collapsed: { team_kind: "medic", urgency: 1, blink: true },
  hurt: { team_kind: "medic", urgency: 2, blink: true },
  unsafe: { team_kind: "security", urgency: 2, blink: false },
  // Fire, smoke, something fallen: security goes at once. No blinking screen: the caller should move away, not wait there.
  danger: { team_kind: "security", urgency: 1, blink: false },
  tight: { team_kind: null, urgency: 3, blink: false },
  lost: { team_kind: "steward", urgency: 3, blink: true },
  // Something seen (theft, dealing, a weapon): quietly to the control room, which decides whether a team goes.
  // Nothing on the caller's screen gives them away.
  report: { team_kind: null, urgency: 3, blink: false },
  other: { team_kind: null, urgency: 3, blink: false },
};
