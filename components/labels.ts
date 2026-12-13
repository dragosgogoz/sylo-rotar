// The words, icons and colours for case kinds, team kinds and statuses,
// in one place so the three pages say the same thing.

import {
  Bandage,
  Cross,
  Flag,
  HeartPulse,
  MessageCircle,
  Search,
  Shield,
  ShieldAlert,
  Flame,
  Eye,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { CaseKind, CaseStatus, Colour, TeamKind } from "@/lib/shapes";

export const KIND: { [K in CaseKind]: { button: string; short: string; Icon: LucideIcon } } = {
  collapsed: { button: "Someone collapsed or can't breathe", short: "Collapsed / not breathing", Icon: HeartPulse },
  hurt: { button: "Someone is hurt or sick", short: "Hurt or sick", Icon: Bandage },
  unsafe: { button: "I feel unsafe", short: "Feels unsafe", Icon: ShieldAlert },
  danger: { button: "Fire or danger", short: "Fire or danger", Icon: Flame },
  tight: { button: "It's too tight here", short: "Too tight here", Icon: Users },
  lost: { button: "I'm lost / I lost someone", short: "Lost / lost someone", Icon: Search },
  report: { button: "Report something", short: "Report", Icon: Eye },
  other: { button: "Something else", short: "Something else", Icon: MessageCircle },
};

export const TEAM: { [K in TeamKind]: { label: string; plural: string; hex: string; Icon: LucideIcon } } = {
  medic: { label: "Medic", plural: "Medics", hex: "#d92d20", Icon: Cross },
  security: { label: "Security", plural: "Security", hex: "#1d4ed8", Icon: Shield },
  steward: { label: "Steward", plural: "Stewards", hex: "#0f766e", Icon: Flag },
};

export const STATUS: { [S in CaseStatus]: string } = {
  open: "Waiting",
  assigned: "Team on the way",
  with_person: "Team with the person",
  closed: "Closed",
};

/** The case colours as real colours. Bright, so a blinking screen is seen across a crowd. */
export const COLOUR_HEX: { [C in Colour]: string } = {
  green: "#16c253",
  blue: "#2f6bff",
  magenta: "#e0189f",
  orange: "#ff7a00",
  cyan: "#12c8e0",
  yellow: "#ffd60a",
  violet: "#8b5cf6",
  white: "#f4f6fb",
};

export const URGENCY: { [U in 1 | 2 | 3]: string } = { 1: "Critical", 2: "Urgent", 3: "Low" };

/** "3 min ago", "just now". */
export function ago(fromIso: string, nowIso: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(nowIso) - Date.parse(fromIso)) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  return `${Math.floor(seconds / 60)} min ago`;
}

/** 3.2 → "3 min", 0.4 → "under 1 min". */
export function minutesText(minutes: number | null): string {
  if (minutes === null) return "";
  if (minutes < 1) return "under 1 min";
  return `${Math.round(minutes)} min`;
}
