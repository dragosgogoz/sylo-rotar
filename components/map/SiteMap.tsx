"use client";

// The one drawing of the site, used by the admin page and the responder page.
// Metres are the drawing's own units (the SVG view box is the site), so
// nothing from the backend needs converting.
//
// Layers, bottom to top: ground, staff lanes, emergency lanes, crowd heat,
// landmarks, crowd dots, warnings, route, teams, cases.

import { useEffect, useId, useMemo, useRef } from "react";
import { DoorOpen, Droplet, Radio, Utensils, type LucideIcon } from "lucide-react";
import type { Place, Point, Route, Site, State } from "@/lib/shapes";
import { COLOUR_HEX, TEAM } from "@/components/labels";

/** The walkable layer: one character per square. '#' blocked, '.' public, 'e' emergency lane, 's' staff only. */
export type Walkable = { cell: number; cols: number; rows: number; grid: string[] };
export type SiteWithGround = Site & { walkable?: Walkable };

type Theme = "light" | "dark";

const PALETTE: { [T in Theme]: { outside: string; ground: string; staff: string; lane: string; stage: string; stageInk: string; ink: string; dot: string; heat: string[] } } = {
  light: {
    outside: "#e3e6ec",
    ground: "#fbfaf5",
    staff: "#cdd5e3",
    lane: "#ffdcae",
    stage: "#1f2430",
    stageInk: "#ffffff",
    ink: "#171b26",
    dot: "rgba(23,27,38,0.55)",
    heat: ["", "#cfe8c9", "#fde272", "#fda94f", "#f4622a", "#c81e1e"],
  },
  dark: {
    outside: "#0b0e14",
    ground: "#242b39",
    staff: "#33405e",
    lane: "#5c4526",
    stage: "#05070b",
    stageInk: "#e8ebf2",
    ink: "#e8ebf2",
    dot: "rgba(232,235,242,0.7)",
    heat: ["", "#22402e", "#8a7a2a", "#b0642a", "#c9481f", "#e02424"],
  },
};

const PLACE_ICON: { [type: string]: { Icon: LucideIcon; hex: string } } = {
  food: { Icon: Utensils, hex: "#b45309" },
  service: { Icon: Droplet, hex: "#0e7490" },
  entrance: { Icon: DoorOpen, hex: "#15803d" },
  hub: { Icon: Radio, hex: "#6d28d9" },
};

/** Fixed offsets inside a circle of radius 1, made once, for spreading the drawn dots around a real one. */
const SPREAD: [number, number][] = (() => {
  const list: [number, number][] = [];
  let seed = 12345;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 4093; i++) {
    const angle = next() * Math.PI * 2;
    const far = Math.sqrt(next());
    list.push([Math.cos(angle) * far, Math.sin(angle) * far]);
  }
  return list;
})();

/**
 * The crowd painted on a canvas: for very many dots (about 100,000), which an
 * SVG path cannot redraw every second. Ten times a second each dot is drawn a
 * little further between its last two positions, so the crowd flows.
 */
function CrowdCanvas({ dots, per, box, colour }: { dots: Point[]; per: number; box: { x: number; y: number; w: number; h: number }; colour: string }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const from = useRef<Point[]>([]);
  const to = useRef<Point[]>([]);
  const since = useRef(0);

  useEffect(() => {
    // Start each move from where the dots are drawn now.
    from.current = to.current.length === dots.length ? to.current : dots;
    to.current = dots;
    since.current = performance.now();
  }, [dots]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const WIDTH = 1500;
    el.width = WIDTH;
    el.height = Math.round((WIDTH * box.h) / box.w);
    const scale = WIDTH / box.w;
    const reach = 34 * scale;
    const paint = () => {
      const a = from.current;
      const b = to.current;
      const t = Math.min(1, (performance.now() - since.current) / 1000);
      ctx.clearRect(0, 0, el.width, el.height);
      ctx.fillStyle = colour;
      for (let i = 0; i < b.length; i++) {
        const x = ((a[i].x + (b[i].x - a[i].x) * t) - box.x) * scale;
        const y = ((a[i].y + (b[i].y - a[i].y) * t) - box.y) * scale;
        ctx.fillRect(x, y, 1.6, 1.6);
        for (let j = 1; j < per; j++) {
          const o = SPREAD[(i * 131 + j * 17) % SPREAD.length];
          ctx.fillRect(x + o[0] * reach, y + o[1] * reach, 1.6, 1.6);
        }
      }
    };
    paint();
    const timer = setInterval(paint, 100);
    return () => clearInterval(timer);
  }, [per, box.x, box.y, box.w, box.h, colour]);

  return <canvas ref={canvas} style={{ width: "100%", height: "100%", display: "block" }} />;
}

const centre = (p: Place) => ({ x: p.x + p.width / 2, y: p.y + p.height / 2 });

/** One SVG path for every square of the grid that passes the test. Runs along a row are joined. */
function squares(w: Walkable, test: (ch: string) => boolean): string {
  let d = "";
  for (let r = 0; r < w.rows; r++) {
    const row = w.grid[r];
    let c = 0;
    while (c < w.cols) {
      if (!test(row[c])) {
        c++;
        continue;
      }
      const start = c;
      while (c < w.cols && test(row[c])) c++;
      d += `M${start * w.cell},${r * w.cell}h${(c - start) * w.cell}v${w.cell}h${-(c - start) * w.cell}z`;
    }
  }
  return d;
}

/** The part of the plan that holds something, so the drawing is not mostly empty edge. */
function frame(site: SiteWithGround): { x: number; y: number; w: number; h: number } {
  const w = site.walkable;
  if (!w) return { x: 0, y: 0, w: site.width, h: site.height };
  let x0 = w.cols, y0 = w.rows, x1 = 0, y1 = 0;
  for (let r = 0; r < w.rows; r++) {
    for (let c = 0; c < w.cols; c++) {
      if (w.grid[r][c] === "#") continue;
      if (c < x0) x0 = c;
      if (c > x1) x1 = c;
      if (r < y0) y0 = r;
      if (r > y1) y1 = r;
    }
  }
  if (x1 < x0) return { x: 0, y: 0, w: site.width, h: site.height };
  const pad = 25;
  const x = Math.max(0, x0 * w.cell - pad);
  const y = Math.max(0, y0 * w.cell - pad);
  return {
    x,
    y,
    w: Math.min(site.width, (x1 + 1) * w.cell + pad) - x,
    h: Math.min(site.height, (y1 + 1) * w.cell + pad) - y,
  };
}

export function SiteMap({
  site,
  state,
  route,
  selectedCase,
  onSelectCase,
  routes,
  onPickPoint,
  marker,
  dotsPer = 5,
  focusTeam,
  theme = "light",
  compact = false,
  follow = false,
  className,
}: {
  site: SiteWithGround;
  state: State | null;
  route?: Route | null;
  selectedCase?: string | null;
  onSelectCase?: (id: string) => void;
  /** More routes to draw, one per case on the way (the admin map). */
  routes?: Route[];
  /** A tap on the map, in metres on the site plan. */
  onPickPoint?: (p: Point) => void;
  /** A chosen spot to mark. */
  marker?: Point | null;
  /** How many small dots to draw for each dot the backend sends. The people are the same; they are only drawn finer. */
  dotsPer?: number;
  /** A team to ring, so a responder finds itself. */
  focusTeam?: string | null;
  theme?: Theme;
  /** For phones: no small icons, thicker route. */
  compact?: boolean;
  /** For a responder on the way: zoom on the route and turn the map so the way ahead points up. */
  follow?: boolean;
  className?: string;
}) {
  const soft = useId().replace(/[^a-zA-Z0-9]/g, "");
  const c = PALETTE[theme];
  const whole = useMemo(() => frame(site), [site]);

  // Follow mode: turn the drawing around the team so the first stretch of the
  // route points up, then frame the whole route.
  const view = useMemo(() => {
    const pts = route?.points ?? [];
    if (!follow || pts.length < 2) return null;
    const p0 = pts[0];
    let ahead = pts[1];
    let walked = 0;
    for (let i = 1; i < pts.length; i++) {
      walked += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      ahead = pts[i];
      if (walked >= 40) break;
    }
    const rot = -90 - (Math.atan2(ahead.y - p0.y, ahead.x - p0.x) * 180) / Math.PI;
    const cos = Math.cos((rot * Math.PI) / 180);
    const sin = Math.sin((rot * Math.PI) / 180);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      const x = p0.x + (p.x - p0.x) * cos - (p.y - p0.y) * sin;
      const y = p0.y + (p.x - p0.x) * sin + (p.y - p0.y) * cos;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const size = Math.max(x1 - x0, y1 - y0, 120) + 90;
    return { rot, cx: p0.x, cy: p0.y, box: { x: (x0 + x1) / 2 - size / 2, y: (y0 + y1) / 2 - size / 2, w: size, h: size } };
  }, [follow, route]);
  const box = view?.box ?? whole;
  /** Keeps a label or an icon upright when the map is turned. */
  const keepUp = (x: number, y: number) => (view ? `rotate(${-view.rot} ${x} ${y})` : undefined);
  const byId = useMemo(() => new Map(site.places.map((p) => [p.id, p])), [site]);

  // The ground never changes, so it is worked out once.
  const ground = useMemo(() => {
    const w = site.walkable;
    if (!w) return null;
    return {
      all: squares(w, (ch) => ch !== "#"),
      staff: squares(w, (ch) => ch === "s"),
      lane: squares(w, (ch) => ch === "e"),
    };
  }, [site]);

  const dots = useMemo(() => {
    if (!state || dotsPer > 10) return ""; // very many dots are painted on a canvas instead (CrowdCanvas)
    let d = "";
    // The extra dots sit around the real one, at a fixed place for each, so they do not flicker.
    // With many dots each (the admin map) they spread wider, so a zone reads as a crowd, not as clumps.
    const reach = dotsPer > 10 ? 34 : 14;
    state.dots.forEach((p, i) => {
      d += `M${p.x.toFixed(1)},${p.y.toFixed(1)}h0`;
      for (let j = 1; j < dotsPer; j++) {
        const [ox, oy] = SPREAD[(i * 131 + j * 17) % SPREAD.length];
        d += `M${(p.x + ox * reach).toFixed(1)},${(p.y + oy * reach).toFixed(1)}h0`;
      }
    });
    return d;
  }, [state, dotsPer]);
  const manyDots = dotsPer > 10;

  const u = Math.max(box.w, box.h) / 100; // one hundredth of the drawing: sizes follow the site, not the screen
  // "Too tight" reports are drawn as one count per place, not as a pin each.
  const cases = (state?.cases ?? []).filter((k) => k.status !== "closed" && k.kind !== "tight");
  const tight = new Map<string, number>();
  for (const k of state?.cases ?? []) {
    if (k.kind === "tight" && k.status !== "closed") tight.set(k.place, (tight.get(k.place) ?? 0) + 1);
  }
  const allRoutes = [...(routes ?? []).filter((r) => r.case !== route?.case), ...(route ? [route] : [])];
  const routeHex = (r: Route) => {
    const k = cases.find((one) => one.id === r.case);
    return k ? COLOUR_HEX[k.colour] : "#e23d14";
  };

  function pick(e: React.MouseEvent<SVGSVGElement>) {
    if (!onPickPoint) return;
    const svg = e.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    onPickPoint({ x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10 });
  }

  return (
    <svg
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      className={className}
      style={{ background: c.outside, display: "block", cursor: onPickPoint ? "crosshair" : undefined }}
      onClick={onPickPoint ? pick : undefined}
      role="img"
      aria-label={`Map of ${site.name}`}
    >
      <defs>
        {/* Blur, then cut the edge sharp again: the 10 m squares melt into rounded ground. */}
        <filter id={soft} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation="7" />
          <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -11" />
        </filter>
        <filter id={`${soft}heat`} x="-5%" y="-5%" width="110%" height="110%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
      </defs>

      <g transform={view ? `rotate(${view.rot} ${view.cx} ${view.cy})` : undefined}>

      {/* Ground */}
      {ground ? (
        <>
          <path d={ground.all} fill={c.ground} filter={`url(#${soft})`} />
          <path d={ground.staff} fill={c.staff} filter={`url(#${soft})`} />
          <path d={ground.lane} fill={c.lane} filter={`url(#${soft})`} opacity={0.9} />
        </>
      ) : (
        <g filter={`url(#${soft})`}>
          {site.paths.map((path, i) => {
            const a = byId.get(path.from);
            const b = byId.get(path.to);
            if (!a || !b) return null;
            const A = centre(a);
            const B = centre(b);
            return (
              <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} strokeLinecap="round"
                stroke={path.use === "service" ? c.staff : path.use === "emergency" ? c.lane : c.ground}
                strokeWidth={Math.max(path.width, 14)} />
            );
          })}
          {site.places.filter((p) => p.type !== "stage").map((p) => (
            <rect key={p.id} x={p.x - 6} y={p.y - 6} width={p.width + 12} height={p.height + 12}
              fill={p.type === "backstage" || p.type === "gate" || p.type === "hub" ? c.staff : c.ground} />
          ))}
        </g>
      )}

      {/* Crowd heat: fields always, other public places only when they fill up.
          A light blur lets neighbouring zones run into each other, like heat, not boxes. */}
      <g filter={`url(#${soft}heat)`}>
      {site.places.map((p) => {
        const level = state?.level[p.id] ?? 1;
        if (p.type === "arena") {
          return <rect key={p.id} x={p.x} y={p.y} width={p.width} height={p.height} rx={u * 0.5} fill={c.heat[level]} style={{ transition: "fill 1.2s ease" }} />;
        }
        if (level >= 3 && p.type !== "stage" && p.type !== "backstage" && p.type !== "gate") {
          return <rect key={p.id} x={p.x} y={p.y} width={p.width} height={p.height} rx={u * 0.8} fill={c.heat[level]} opacity={0.75} style={{ transition: "fill 1.2s ease" }} />;
        }
        return null;
      })}
      </g>

      {/* Landmarks */}
      {site.places.map((p) => {
        const m = centre(p);
        if (p.type === "stage") {
          const size = Math.min(u * 1.5, p.height * 0.42, (p.width / p.name.length) * 1.7);
          const upright = p.height > p.width * 1.5;
          return (
            <g key={p.id}>
              <title>{p.name}</title>
              <rect x={p.x} y={p.y} width={p.width} height={p.height} rx={u * 0.4} fill={c.stage} stroke={theme === "dark" ? "#3a4257" : "none"} strokeWidth={u * 0.1} />
              <text x={m.x} y={m.y} fill={c.stageInk} fontWeight={700} textAnchor="middle" dominantBaseline="central"
                fontSize={upright ? Math.min(u * 1.5, p.width * 0.42, (p.height / p.name.length) * 1.7) : size}
                transform={keepUp(m.x, m.y) ?? (upright ? `rotate(-90 ${m.x} ${m.y})` : undefined)}>
                {p.name}
              </text>
            </g>
          );
        }
        if (p.type === "medical" || p.type === "security") {
          // The post itself: a quiet mark. The team standing on it is drawn above, larger.
          return (
            <g key={p.id}>
              <title>{p.name}</title>
              <circle cx={m.x} cy={m.y} r={u * 0.55} fill="none" stroke={p.type === "medical" ? TEAM.medic.hex : TEAM.security.hex} strokeWidth={u * 0.16} opacity={0.7} />
            </g>
          );
        }
        const mark = PLACE_ICON[p.type];
        if (!mark) return null;
        const isEntrance = p.type === "entrance";
        if (compact && !isEntrance) return null;
        const r = isEntrance ? u * 1.25 : u * 0.9;
        return (
          <g key={p.id} transform={keepUp(m.x, m.y)}>
            <title>{p.name}</title>
            <circle cx={m.x} cy={m.y} r={r} fill={mark.hex} opacity={isEntrance ? 1 : 0.85} />
            <mark.Icon x={m.x - r * 0.6} y={m.y - r * 0.6} width={r * 1.2} height={r * 1.2} color="#fff" strokeWidth={2.4} />
            {isEntrance && !compact ? (
              <text x={m.x} y={m.y + r + u * 1.3} fill={c.ink} fontSize={u * 1.15} fontWeight={600} textAnchor="middle">
                {p.name}
              </text>
            ) : null}
          </g>
        );
      })}

      {/* The crowd: every dot in one path */}
      {/* On a laptop the dots glide between the backend's seconds (where the browser can do it); on a phone they step, to save the battery. */}
      {manyDots && state ? (
        <foreignObject x={box.x} y={box.y} width={box.w} height={box.h} pointerEvents="none">
          <CrowdCanvas dots={state.dots} per={dotsPer} box={box} colour={c.dot} />
        </foreignObject>
      ) : null}
      <path
        d={dots}
        style={compact || manyDots || !dots ? undefined : ({ d: `path("${dots}")`, transition: "d 1s linear" } as React.CSSProperties)}
        stroke={c.dot}
        strokeWidth={u * (manyDots ? 0.13 : dotsPer > 1 ? 0.3 : 0.42)}
        strokeLinecap={manyDots ? "square" : "round"}
        fill="none"
      />

      {/* Warnings */}
      {state?.warnings.map((w) => {
        const p = byId.get(w.place);
        if (!p) return null;
        const m = centre(p);
        const r = Math.max(p.width, p.height) / 2 + u * 0.8;
        return (
          <g key={w.place} pointerEvents="none">
            <circle cx={m.x} cy={m.y} r={r} fill="none" stroke="#e02424" strokeWidth={u * 0.3} strokeDasharray={`${u} ${u * 0.6}`} />
          </g>
        );
      })}

      {/* "Too tight" reports: one count per place */}
      {[...tight.entries()].map(([place, count]) => {
        const p = byId.get(place);
        if (!p) return null;
        const m = centre(p);
        const r = u * 1.2;
        return (
          <g key={place} pointerEvents="none" transform={keepUp(m.x, m.y)}>
            <title>{`${count} "too tight" report${count === 1 ? "" : "s"} from ${p.name}`}</title>
            <circle cx={m.x} cy={m.y} r={r} fill={count >= 3 ? "#b91c1c" : "#fff"} stroke={count >= 3 ? "#fff" : "#b91c1c"} strokeWidth={u * 0.22} />
            <text x={m.x} y={m.y} fill={count >= 3 ? "#fff" : "#b91c1c"} fontSize={r * 1.05} fontWeight={800} textAnchor="middle" dominantBaseline="central">
              {count > 99 ? "99+" : count}
            </text>
          </g>
        );
      })}

      {/* The route */}
      {allRoutes.filter((r) => r.points.length > 1).map((r) => (
        <g key={r.case} pointerEvents="none" fill="none" strokeLinejoin="round" strokeLinecap="round">
          <polyline points={r.points.map((p) => `${p.x},${p.y}`).join(" ")} stroke={theme === "dark" ? "#000" : "#fff"} strokeWidth={u * (compact ? 1.5 : 1.1)} opacity={0.9} />
          <polyline points={r.points.map((p) => `${p.x},${p.y}`).join(" ")} stroke={routeHex(r)} strokeWidth={u * (compact ? 0.9 : 0.6)} strokeDasharray={`${u * 1.6} ${u * 1.1}`}>
            <animate attributeName="stroke-dashoffset" from={u * 2.7} to="0" dur="0.9s" repeatCount="indefinite" />
          </polyline>
        </g>
      ))}

      {/* A chosen spot */}
      {marker ? (
        <g pointerEvents="none">
          <circle cx={marker.x} cy={marker.y} r={u * 2.4} fill="none" stroke="#fff" strokeWidth={u * 0.35} />
          <circle cx={marker.x} cy={marker.y} r={u * 0.9} fill="#e23d14" stroke="#fff" strokeWidth={u * 0.3} />
        </g>
      ) : null}

      {/* Teams */}
      {state?.teams.map((t) => {
        const kind = TEAM[t.kind];
        const free = t.status === "free";
        const r = u * (compact ? 1.3 : 1.05);
        return (
          // The team glides to its new position instead of jumping there each second.
          <g key={t.id} style={{ transform: `translate(${t.x}px, ${t.y}px)`, transition: "transform 1s linear" }}>
            <g transform={view ? `rotate(${-view.rot})` : undefined}>
              <title>{`${t.name}: ${free ? "free" : "on a case"}`}</title>
              {focusTeam === t.id ? <circle r={r * 1.9} fill="none" stroke={kind.hex} strokeWidth={u * 0.25} /> : null}
              <circle r={r} fill={free ? kind.hex : "#fff"} stroke={free ? "#fff" : kind.hex} strokeWidth={u * 0.22} />
              <kind.Icon x={-r * 0.62} y={-r * 0.62} width={r * 1.24} height={r * 1.24} color={free ? "#fff" : kind.hex} strokeWidth={2.4} />
            </g>
          </g>
        );
      })}

      {/* Cases: a pin in the case's colour. The ring breathes slowly; it is not a strobe. */}
      {cases.map((k) => {
        const hex = COLOUR_HEX[k.colour];
        const r = u * (compact ? 1.4 : 1.15);
        const picked = selectedCase === k.id;
        return (
          <g key={k.id} onClick={onSelectCase ? () => onSelectCase(k.id) : undefined} style={{ cursor: onSelectCase ? "pointer" : "default" }}>
            <title>{`${k.id}: ${k.kind}`}</title>
            {k.status !== "with_person" ? (
              <circle cx={k.x} cy={k.y} r={r} fill="none" stroke={hex} strokeWidth={u * 0.3}>
                <animate attributeName="r" values={`${r};${r * 2.6}`} dur="1.8s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.9;0" dur="1.8s" repeatCount="indefinite" />
              </circle>
            ) : null}
            {picked ? <circle cx={k.x} cy={k.y} r={r * 1.7} fill="none" stroke={c.ink} strokeWidth={u * 0.22} /> : null}
            <circle cx={k.x} cy={k.y} r={r} fill={hex} stroke="#fff" strokeWidth={u * 0.28} />
            <text x={k.x} y={k.y} fill="#fff" fontSize={r * 1.15} fontWeight={800} textAnchor="middle" dominantBaseline="central">
              {k.urgency === 1 ? "!" : ""}
            </text>
          </g>
        );
      })}
      </g>
    </svg>
  );
}
