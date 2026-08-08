/**
 * The floor-plan signature (T078/T079, generalised in T081).
 *
 * The landing page is a building you walk down, so the drawing had to be a real
 * drawing rather than a decorative grid: wall weights that differ between
 * envelope and partition, door swings, window symbols cut into the exterior
 * wall, stair treads, and light spilling out of each window onto the sheet —
 * the "golden hour" of the direction, in plan.
 *
 * It renders as inline SVG from a plan spec, with no client JavaScript at all.
 * The draw-then-light sequence is CSS (`app/globals.css`, `@keyframes
 * plan-draw` / `plan-light`), which means it costs nothing in the bundle, never
 * blocks hydration, and turns itself off under `prefers-reduced-motion` where
 * the base styles are already the finished drawing.
 *
 * Every delay is passed as `--d` in milliseconds so a single stylesheet rule
 * can stagger an arbitrary plan.
 *
 * It lives in `shared/` rather than `marketing/` because it is the product's
 * signature and not the landing page's: the two literal demo-world plans stay
 * in `components/features/marketing/plans.ts`, and the dashboard's property
 * cards draw a plan generated from a property's real rooms or units
 * (`components/features/properties/property-plan.ts`).
 */

export type PlanTone = "brass" | "cedar";

type Side = "top" | "bottom" | "left" | "right";

export interface PlanRoom {
  label: string;
  meta?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Suppress the label — corridors are drawn, not named. */
  quiet?: boolean;
  /** Set the label up the room, the way a narrow room is annotated. */
  vertical?: boolean;
  /**
   * Room key. The landing page's rail stops carry the same numeral, so
   * descending the page is descending the drawing rather than reading captions
   * beside it.
   */
  mark?: string;
}

export interface PlanWindow {
  side: Side;
  /** Start of the opening, measured along the wall. */
  x: number;
  y: number;
  len: number;
}

export interface PlanDoor {
  /** Hinge point. The leaf swings from the hinge to `rotate` degrees. */
  x: number;
  y: number;
  r: number;
  rotate: number;
}

export interface PlanStair {
  x: number;
  y: number;
  w: number;
  h: number;
  treads: number;
}

export interface PlanWall {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /**
   * A party wall between two dwellings. Drawn at envelope weight, because that
   * is what it is: two buildings' outer walls sharing one line. DESIGN.md
   * ("Shapes") names this as part of the line-weight vocabulary.
   */
  party?: boolean;
}

export interface Plan {
  width: number;
  height: number;
  envelope: { x: number; y: number; w: number; h: number };
  /** Interior partitions, already broken where doorways sit. */
  walls: PlanWall[];
  doors: PlanDoor[];
  windows: PlanWindow[];
  rooms: PlanRoom[];
  stairs?: PlanStair[];
}

/**
 * How the light throws.
 *
 * Not one uniform wedge per opening: the page's own golden-hour gradient rakes
 * in from the top right, so the openings facing it throw far and bright and the
 * ones facing away barely throw at all. Each opening is then divided into panes
 * with a mullion between them, and the divisions fan as they travel — the way
 * light from a lamp inside a room actually falls across the ground outside.
 */
const RAKE: Record<Side, { depth: number; opacity: number }> = {
  top: { depth: 54, opacity: 1 },
  right: { depth: 50, opacity: 0.92 },
  // The away-facing sides are all but extinguished. A house throwing light
  // equally from every opening at golden hour is decoration wearing a rake;
  // one direction, committed, is light.
  left: { depth: 20, opacity: 0.16 },
  bottom: { depth: 14, opacity: 0.08 },
};

/**
 * How much the throw widens by the time it reaches its far edge. Generous on
 * purpose: a narrow fan turns the mullion divisions into a row of teeth rather
 * than one broad pool of light with a shadow through it.
 */
const FAN = 1.8;
/** Mullion width at the wall, in plan units. */
const MULLION = 3;

interface Pane {
  points: string;
  side: Side;
}

function windowPanes(opening: PlanWindow): Pane[] {
  const { side, x, y, len } = opening;
  const { depth } = RAKE[side];
  const count = len >= 68 ? 3 : 2;
  const paneLen = (len - MULLION * (count - 1)) / count;
  const centre = len / 2;

  const panes: Pane[] = [];
  for (let i = 0; i < count; i += 1) {
    const near0 = i * (paneLen + MULLION);
    const near1 = near0 + paneLen;
    const far0 = centre + (near0 - centre) * FAN;
    const far1 = centre + (near1 - centre) * FAN;

    let points: string;
    switch (side) {
      case "top":
        points = `${x + near0},${y} ${x + near1},${y} ${x + far1},${y - depth} ${x + far0},${y - depth}`;
        break;
      case "bottom":
        points = `${x + near0},${y} ${x + near1},${y} ${x + far1},${y + depth} ${x + far0},${y + depth}`;
        break;
      case "left":
        points = `${x},${y + near0} ${x},${y + near1} ${x - depth},${y + far1} ${x - depth},${y + far0}`;
        break;
      case "right":
        points = `${x},${y + near0} ${x},${y + near1} ${x + depth},${y + far1} ${x + depth},${y + far0}`;
        break;
    }
    panes.push({ points, side });
  }
  return panes;
}

/** The window symbol itself: the wall is cut away, one thin pane drawn across. */
function windowGeometry({ side, x, y, len }: PlanWindow) {
  const horizontal = side === "top" || side === "bottom";
  return horizontal
    ? { x1: x, y1: y, x2: x + len, y2: y }
    : { x1: x, y1: y, x2: x, y2: y + len };
}

const GLOW_GRADIENTS: Record<Side, { x1: number; y1: number; x2: number; y2: number }> = {
  top: { x1: 0, y1: 1, x2: 0, y2: 0 },
  bottom: { x1: 0, y1: 0, x2: 0, y2: 1 },
  left: { x1: 1, y1: 0, x2: 0, y2: 0 },
  right: { x1: 0, y1: 0, x2: 1, y2: 0 },
};

export interface FloorPlanProps {
  plan: Plan;
  /** Unique per instance — SVG gradient ids are document-global. */
  id: string;
  tone?: PlanTone;
  /** What a screen reader is told the drawing shows. */
  label: string;
  /** Shift the whole sequence later, for a plan further down the page. */
  delay?: number;
  /** Same house after dark: drawn in plaster on cedar, lit rooms warmer. */
  night?: boolean;
  /**
   * A key plan rather than the moment: no light, no entrance. The lit,
   * self-drawing treatment is spent exactly twice on a page — the hero at
   * golden hour and the close after dark — so it stays a moment.
   */
  quiet?: boolean;
  className?: string;
}

export function FloorPlan({
  plan,
  id,
  tone = "brass",
  label,
  delay = 0,
  night = false,
  quiet = false,
  className,
}: FloorPlanProps) {
  const { envelope } = plan;

  // The sequence: envelope, then partitions, then openings, then the lights.
  const partitionsAt = delay + 420;
  const openingsAt = partitionsAt + plan.walls.length * 55 + 120;
  const lightsAt = openingsAt + 380;

  return (
    <svg
      viewBox={`0 0 ${plan.width} ${plan.height}`}
      role="img"
      aria-label={label}
      className={quiet ? `plan-quiet ${className ?? ""}` : className}
      style={
        {
          // Rental mode stays green, but a green warmed toward brass — a cool
          // grey-green beside the home plan's cream would read as exactly the
          // proptech chill this palette exists to refuse.
          "--plan-tone":
            tone === "cedar"
              ? "color-mix(in oklab, var(--color-cedar) 84%, var(--color-brass))"
              : "var(--color-brass)",
          // Cedar is a dark, modestly saturated green: laid on thin it washes
          // out to grey, which reads as the absence of a mode rather than a
          // mode. It goes on at 36% and keeps only a sixth of brass in it —
          // enough to stay warm, not enough to stop being green.
          ...(tone === "cedar" && !night
            ? {
                "--plan-floor-fill":
                  "color-mix(in oklab, color-mix(in oklab, var(--color-cedar) 84%, var(--color-brass)) 36%, transparent)",
              }
            : {}),
          ...(night
            ? {
                "--plan-ink": "var(--color-plaster)",
                "--plan-ground": "var(--color-cedar)",
                // Lamplight lifts toward plaster with a brass cast. Brass laid
                // straight onto cedar — floor or throw — composites to olive,
                // which is not a colour in this palette and not a colour light
                // has ever been.
                "--plan-glow":
                  "color-mix(in oklab, var(--color-plaster) 52%, var(--color-brass))",
                "--plan-floor-fill":
                  "color-mix(in oklab, color-mix(in oklab, var(--color-plaster) 52%, var(--color-brass)) 40%, transparent)",
              }
            : {}),
        } as React.CSSProperties
      }
    >
      <defs>
        {(Object.keys(GLOW_GRADIENTS) as Side[]).map((side) => {
          const g = GLOW_GRADIENTS[side];
          return (
            <linearGradient
              key={side}
              id={`${id}-glow-${side}`}
              x1={g.x1}
              y1={g.y1}
              x2={g.x2}
              y2={g.y2}
            >
              {/* Light is warm whichever mode the floor is tinted in — the
                  tone belongs to the property, the golden hour does not. */}
              <stop
                offset="0%"
                stopColor="var(--plan-glow, var(--color-brass))"
                stopOpacity="0.42"
              />
              <stop
                offset="100%"
                stopColor="var(--plan-glow, var(--color-brass))"
                stopOpacity="0"
              />
            </linearGradient>
          );
        })}
      </defs>

      {/* Light first, so it sits under the drawing rather than over it. */}
      {quiet ? null : (
        <g className="plan-glows">
          {plan.windows.map((opening, i) => (
            <g
              key={`glow-${i}`}
              className="plan-light-spill"
              opacity={RAKE[opening.side].opacity}
              style={{ "--d": lightsAt + i * 90 } as React.CSSProperties}
            >
              {windowPanes(opening).map((pane, p) => (
                <polygon
                  key={p}
                  points={pane.points}
                  fill={`url(#${id}-glow-${pane.side})`}
                />
              ))}
            </g>
          ))}
        </g>
      )}

      <g className="plan-rooms">
        {plan.rooms.map((room, i) => (
          <rect
            key={`room-${i}-${room.label}`}
            className="plan-floor"
            x={room.x}
            y={room.y}
            width={room.w}
            height={room.h}
            style={{ "--d": lightsAt + i * 110 } as React.CSSProperties}
          />
        ))}
      </g>

      {/* Envelope: the heavy line. Drawn first and drawn whole. */}
      <rect
        className="plan-stroke plan-envelope"
        x={envelope.x}
        y={envelope.y}
        width={envelope.w}
        height={envelope.h}
        pathLength={1}
        style={{ "--d": delay, "--dur": "1100ms" } as React.CSSProperties}
      />

      <g className="plan-partitions">
        {plan.walls.map((wall, i) => (
          <line
            key={`wall-${i}`}
            className={
              wall.party
                ? "plan-stroke plan-party"
                : "plan-stroke plan-partition"
            }
            x1={wall.x1}
            y1={wall.y1}
            x2={wall.x2}
            y2={wall.y2}
            pathLength={1}
            style={{ "--d": partitionsAt + i * 55 } as React.CSSProperties}
          />
        ))}
      </g>

      <g className="plan-openings">
        {plan.windows.map((w, i) => {
          const { x1, y1, x2, y2 } = windowGeometry(w);
          return (
            <g key={`win-${i}`}>
              {/* Cut the wall away, then draw the pane across the gap. */}
              <line
                className="plan-window-cut"
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                style={{ "--d": openingsAt + i * 40 } as React.CSSProperties}
              />
              <line
                className="plan-stroke plan-window"
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                pathLength={1}
                style={{ "--d": openingsAt + i * 40 } as React.CSSProperties}
              />
            </g>
          );
        })}

        {plan.doors.map((door, i) => (
          <path
            key={`door-${i}`}
            className="plan-stroke plan-door"
            d={`M 0 0 L ${door.r} 0 M ${door.r} 0 A ${door.r} ${door.r} 0 0 1 0 ${door.r}`}
            transform={`translate(${door.x} ${door.y}) rotate(${door.rotate})`}
            pathLength={1}
            style={{ "--d": openingsAt + i * 70 } as React.CSSProperties}
          />
        ))}

        {plan.stairs?.map((stair, i) => (
          <g key={`stair-${i}`}>
            {Array.from({ length: stair.treads }, (_, t) => {
              const y = stair.y + (stair.h / stair.treads) * t;
              return (
                <line
                  key={t}
                  className="plan-stroke plan-tread"
                  x1={stair.x}
                  y1={y}
                  x2={stair.x + stair.w}
                  y2={y}
                  pathLength={1}
                  style={
                    { "--d": openingsAt + 120 + t * 60 } as React.CSSProperties
                  }
                />
              );
            })}
          </g>
        ))}
      </g>

      {/* Keys belong to the hero plan alone. Repeating the stop numerals on a
          key plan further down would have them point at two drawings at once,
          which is exactly the ambiguity the keys exist to remove. */}
      <g className="plan-keys">
        {(quiet ? [] : plan.rooms).map((room, i) =>
          room.mark ? (
            (() => {
              // Top-left corner, the way a drawing keys a room — except in a
              // narrow room, where the corner belongs to the vertical label.
              const kx = room.vertical ? room.x + room.w / 2 : room.x + 24;
              const ky = room.y + 24;
              return (
                <g
                  key={`key-${i}-${room.label}`}
                  style={
                    { "--d": lightsAt + 240 + i * 110 } as React.CSSProperties
                  }
                >
                  <circle
                    className="plan-key-ring"
                    cx={kx}
                    cy={ky}
                    r={13}
                  />
                  <text
                    className="plan-key-text"
                    x={kx}
                    y={ky + 6}
                    textAnchor="middle"
                  >
                    {room.mark}
                  </text>
                </g>
              );
            })()
          ) : null,
        )}
      </g>

      <g className="plan-labels">
        {plan.rooms.map((room, i) => {
          if (room.quiet) return null;
          const cx = room.vertical ? room.x + 16 : room.x + room.w / 2;
          const cy = room.vertical
            ? room.y + room.h / 2
            : room.y + room.h / 2 + (room.meta ? -4 : 6);
          return (
            <text
              key={`label-${i}-${room.label}`}
              className="plan-label"
              x={cx}
              y={cy}
              textAnchor="middle"
              transform={room.vertical ? `rotate(-90 ${cx} ${cy})` : undefined}
              style={{ "--d": lightsAt + 160 + i * 110 } as React.CSSProperties}
            >
              {room.label}
              {room.meta ? (
                <tspan className="plan-meta" x={cx} dy="22">
                  {room.meta}
                </tspan>
              ) : null}
            </text>
          );
        })}
      </g>
    </svg>
  );
}
