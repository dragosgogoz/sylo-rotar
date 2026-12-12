// The words, icons and colours for case kinds, team kinds and statuses,
// in one place so the three pages say the same thing.

import {
  Bandage,
  BriefcaseMedical,
  HeartPulse,
  MessageCircle,
  Search,
  Shield,
  ShieldAlert,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { CaseKind, CaseStatus, Colour, TeamKind } from "@/lib/shapes";

export const KIND: { [K in CaseKind]: { button: string; short: string; Icon: LucideIcon } } = {
  collapsed: { button: "Someone collapsed or can't breathe", short: "Collapsed / not breathing", Icon: HeartPulse },
  hurt: { button: "Someone is hurt or sick", short: "Hurt or sick", Icon: Bandage },
  unsafe: { button: "I feel unsafe", short: "Feels unsafe", Icon: ShieldAlert },
  tight: { button: "It's too tight here", short: "Too tight here", Icon: Users },
  lost: { button: "I'm lost / I lost someone", short: "Lost / lost someone", Icon: Search },
  other: { button: "Something else", short: "Something else", Icon: MessageCircle },
};

export const TEAM: { [K in TeamKind]: { label: string; plural: string; hex: string; Icon: LucideIcon } } = {
  medic: { label: "Medic", plural: "Medics", hex: "#d92d20", Icon: BriefcaseMedical },
  security: { label: "Security", plural: "Security", hex: "#1d4ed8", Icon: Shield },
  steward: { label: "Steward", plural: "Stewards", hex: "#0f766e", Icon: UserRound },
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
