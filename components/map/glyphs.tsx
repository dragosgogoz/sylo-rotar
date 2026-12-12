// The map's own small signs. One family: drawn on a 24 × 24 grid, the same
// round stroke everywhere, no fills except where a dot is the sign. They are
// plain SVG paths, so they sit inside the map's drawing at any size.

export type GlyphName =
  | "medical"
  | "security"
  | "steward"
  | "entrance"
  | "food"
  | "water"
  | "music"
  | "venue"
  | "hub"
  | "crowd"
  | "camera"
  | "screen"
  | "alert";

const PATHS: { [G in GlyphName]: { d: string; dots?: [number, number, number][] } } = {
  // A cross with square ends reads as "medical" at 8 px.
  medical: { d: "M12 5.5v13M5.5 12h13" },
  security: { d: "M12 3.5l6.5 2.6v5.2c0 4.2-2.7 7.4-6.5 9.2-3.8-1.8-6.5-5-6.5-9.2V6.1z" },
  steward: { d: "M6.5 20.5v-16M6.5 5h10.5l-2.6 3.9 2.6 3.9H6.5" },
  // A gate post and an arrow going through it.
  entrance: { d: "M17.5 4v16M4 12h9.5M10 8.2l3.8 3.8-3.8 3.8" },
  food: { d: "M7.5 3.5v17M5 3.5v4.2a2.5 2.5 0 0 0 5 0V3.5M16.5 20.5v-7.2c-2.2-1.1-2.6-6.300 0-9.8z" },
  water: { d: "M12 3.8c3 3.700 5.800 6.600 5.800 10.200a5.800 5.800 0 0 1-11.600 0c0-3.600 2.800-6.500 5.800-10.200z" },
  music: { d: "M9.200 17.500V6.200l9.300-2v11.300", dots: [[6.900, 17.500, 2.300], [16.200, 15.500, 2.300]] },
  // A place with something on: a small diamond.
  venue: { d: "M12 4.200l7.800 7.800-7.800 7.800-7.800-7.800z" },
  hub: { d: "M7.200 7.200a6.800 6.800 0 0 0 0 9.600M16.800 7.200a6.800 6.800 0 0 1 0 9.600M12 14.300v6.200", dots: [[12, 12, 2.100]] },
  crowd: { d: "M3.800 19.500c0-3 2.200-4.800 5-4.800s5 1.800 5 4.800M15.200 14.900c2.800-.300 5 1.500 5 4.600", dots: [[8.800, 8.700, 2.900], [16.400, 9.600, 2.300]] },
  camera: { d: "M4 8.500h10.500v7H4zM14.500 10.800l5.500-2.600v7.600l-5.500-2.600M8 15.500v4.500" },
  screen: { d: "M4 6h16v10H4zM9 20h6M12 16v4" },
  alert: { d: "M12 4.200l8.600 15H3.400zM12 10v4.300", dots: [[12, 16.800, 0.700]] },
};

/** A sign centred on (x, y), `size` map units across. */
export function Glyph({ name, x, y, size, colour, weight = 2 }: { name: GlyphName; x: number; y: number; size: number; colour: string; weight?: number }) {
  const g = PATHS[name];
  const k = size / 24;
  return (
    <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${k})`} fill="none" stroke={colour} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round">
      <path d={g.d} />
      {g.dots?.map(([cx, cy, r], i) => <circle key={i} cx={cx} cy={cy} r={r} fill={r < 1 ? colour : "none"} />)}
    </g>
  );
}
