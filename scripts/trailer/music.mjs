// The film's music, made from scratch as numbers: pad, bass, plucked notes, kick and hats.
// 100 beats a minute, A minor (Am F C G), ends on C major. Writes a 60.5 s stereo WAV.
import { writeFileSync } from "node:fs";
const SR = 44100, LEN = 60.5, N = Math.floor(SR * LEN);
const L = new Float32Array(N), R = new Float32Array(N);
const BEAT = 0.6, BAR = 2.4;
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const CH = [[45, [57, 60, 64, 71]], [41, [57, 60, 65, 72]], [48, [55, 60, 64, 72]], [43, [55, 59, 62, 71]]]; // root, notes
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function add(t0, dur, fn, pan = 0) {
  const a = Math.max(0, Math.floor(t0 * SR)), b = Math.min(N, Math.floor((t0 + dur) * SR));
  const gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
  for (let i = a; i < b; i++) { const v = fn((i - a) / SR); L[i] += v * gl; R[i] += v * gr; }
}
const TAU = Math.PI * 2;
const pad = (t0, dur, m, g, pan) => { const f = hz(m); add(t0, dur, (t) => { const e = Math.min(1, t / 0.7) * Math.min(1, (dur - t) / 0.7); return g * e * (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 1.006 * t) + 0.3 * Math.sin(TAU * f * 2 * t + 0.4) + 0.12 * Math.sin(TAU * f * 3 * t)); }, pan); };
const bass = (t0, dur, m, g) => { const f = hz(m - 12); add(t0, dur, (t) => g * Math.min(1, t / 0.01) * Math.exp(-t * 2.2) * (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * 2 * f * t))); };
const pluck = (t0, m, g, pan) => { const f = hz(m); add(t0, 0.9, (t) => g * Math.min(1, t / 0.004) * Math.exp(-t * 6) * (Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * 2 * f * t) * Math.exp(-t * 9) + 0.15 * Math.sin(TAU * 3 * f * t) * Math.exp(-t * 14)), pan); };
const kick = (t0, g) => add(t0, 0.35, (t) => g * Math.exp(-t * 11) * Math.sin(TAU * (48 * t + (110 / 28) * (1 - Math.exp(-t * 28)))));
const hat = (t0, g, pan) => { let p = 0; add(t0, 0.06, (t) => { const n = rnd(); const v = n - p; p = n; return g * Math.exp(-t * 70) * v; }, pan); };
const clap = (t0, g) => { let p = 0; add(t0, 0.16, (t) => { const n = rnd(); p = p * 0.55 + n * 0.45; return g * Math.exp(-t * 26) * (n - p); }); };
const ping = (t0, m, g) => { const f = hz(m); add(t0, 1.4, (t) => g * Math.exp(-t * 3.2) * (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 1.5 * t)), 0.2); };

const END = 54.4;
for (let bar = 0; bar * BAR < END; bar++) {
  const t = bar * BAR, [root, notes] = CH[bar % 4];
  const len = Math.min(BAR + 0.5, END - t + 0.5);
  notes.forEach((m, i) => pad(t, len, m - 12, t < 9.6 ? 0.05 : 0.04, i % 2 ? 0.5 : -0.5));
  pad(t, len, root, 0.07, 0);
  if (t < 9.6) { kick(t, 0.5); kick(t + 0.42, 0.32); }                       // a heartbeat
  if (t >= 9.6) for (const b of [0, 1.5, 2.5, 3.5]) bass(t + b * BEAT, 0.8, root, 0.3);
  if (t >= 9.6) for (let s = 0; s < 8; s++) { const up = t >= 38.4 ? 12 : 0; pluck(t + s * BEAT / 2, notes[[0, 1, 2, 3, 2, 1, 2, 3][s]] + up, t >= 19.2 ? 0.1 : 0.07, s % 2 ? 0.6 : -0.6); }
  if (t >= 19.2) for (let b = 0; b < 4; b++) { kick(t + b * BEAT, 0.62); hat(t + (b + 0.5) * BEAT, 0.16, 0.3); }
  if (t >= 28.8) for (let s = 0; s < 8; s++) hat(t + s * BEAT / 2 + BEAT / 4, 0.07, -0.3);
  if (t >= 38.4) { clap(t + BEAT, 0.3); clap(t + 3 * BEAT, 0.3); }
}
// The moments of the film: the tap, the medic takes it, with the person, closed.
ping(10.15, 76, 0.16); ping(19.55, 79, 0.14); ping(53.55, 84, 0.14);
// The end: one long C major chord.
for (const [m, pan] of [[36, 0], [48, -0.4], [55, 0.4], [60, -0.5], [64, 0.5], [67, 0], [72, 0.2]]) { const f = hz(m); add(END, LEN - END, (t) => 0.075 * Math.min(1, t / 0.05) * Math.exp(-t * 0.45) * (Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * f * 1.004 * t) + 0.25 * Math.sin(TAU * 2 * f * t))); }
kick(END, 0.7);
// A soft echo, then level, fades, and a limit.
const D = Math.floor(0.45 * SR);
for (let i = D; i < N; i++) { L[i] += 0.22 * R[i - D]; R[i] += 0.22 * L[i - D]; }
let peak = 0; for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { const t = i / SR; const fade = Math.min(1, t / 1.5) * Math.min(1, (LEN - t) / 2.5); const g = (0.85 / peak) * fade; buf.writeInt16LE(Math.round(Math.tanh(L[i] * g * 1.3) / Math.tanh(1.3) * 32000), 44 + i * 4); buf.writeInt16LE(Math.round(Math.tanh(R[i] * g * 1.3) / Math.tanh(1.3) * 32000), 46 + i * 4); }
writeFileSync(process.argv[2], buf); console.log("music", LEN, "s, peak before level", peak.toFixed(2));
