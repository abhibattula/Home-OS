/**
 * A floor plan drawn from what a property actually has (T081).
 *
 * The landing page draws two hand-authored plans, because it is describing two
 * specific buildings the demo world contains. The dashboard cannot do that: it
 * has to draw *your* property, and all it truthfully knows is how many rooms
 * (Home mode) or units (Rental mode) you have recorded. So that is exactly what
 * the drawing says, and nothing more.
 *
 * The honesty rules this generator holds to:
 *
 *   * **The count is the drawing.** N rooms produce N cells. Two properties
 *     with six rooms each draw alike, and that is correct — the drawing is
 *     reporting a fact, not inventing an architecture.
 *   * **No rooms yet is an empty envelope**, not a placeholder illustration and
 *     not a failure: a building with a door and windows and nothing inside it,
 *     which is precisely the state of a property nobody has described yet.
 *   * **A card plan carries no lettering.** DESIGN.md sets the drawing's
 *     lettering in plan units, so a 19-unit room label renders at about 10px on
 *     a 330px card. Below legibility, a label is noise pretending to be
 *     information; the room names live in real type on the card instead.
 *   * **A cell too small for a symbol does not get one.** Windows need 78 plan
 *     units of wall to sit in, door swings need a 110-unit cell. Smaller cells
 *     get a plain opening. This is the drafting convention and it is also what
 *     keeps a twelve-room plan from turning into a thicket at card size.
 *   * **In Rental mode every interior wall is a party wall**, drawn at envelope
 *     weight and never broken: units do not connect to each other. Each unit
 *     gets its own entrance on the outside wall it touches. That difference is
 *     the whole point the two modes are making.
 *
 * The output is a `Plan`, so it renders through the same `FloorPlan` component
 * as the landing page with the same CSS, the same line weights, and the same
 * reduced-motion behaviour. Nothing here is a second drawing system.
 */
import type {
  Plan,
  PlanDoor,
  PlanRoom,
  PlanWall,
  PlanWindow,
  PlanTone,
} from "@/components/features/shared/FloorPlan";

/** Wide rather than square: a card plan is a band across the top of a card. */
const WIDTH = 600;
const HEIGHT = 320;
/** Room for the envelope's 7-unit stroke and a window cut to sit clear. */
const MARGIN = 22;

const ENVELOPE = {
  x: MARGIN,
  y: MARGIN,
  w: WIDTH - MARGIN * 2,
  h: HEIGHT - MARGIN * 2,
};

/** Below this a window has no wall to sit in. */
const MIN_WINDOW_RUN = 78;
/** Below this a door swing is a scribble rather than a symbol. */
const MIN_DOOR_CELL = 110;

/**
 * Band depths. Not equal thirds: a plan whose rows are identical reads as a
 * spreadsheet, and the ground floor of a house is deeper than the floor above.
 */
const ROW_WEIGHTS: Record<number, number[]> = {
  1: [1],
  2: [0.54, 0.46],
  3: [0.37, 0.33, 0.3],
  4: [0.29, 0.26, 0.23, 0.22],
};

/**
 * Cell widths within a band, cycled from a fixed sequence and offset by the
 * band index so no two bands divide the same way. Deterministic: the same
 * property always draws the same plan.
 */
const CELL_WEIGHTS = [1.14, 0.92, 1.04, 0.9];

/** How many cells sit in each band, fullest band first. */
function bands(count: number): number[] {
  if (count <= 2) return [count];
  const rows = count <= 6 ? 2 : count <= 12 ? 3 : 4;
  const base = Math.floor(count / rows);
  const extra = count % rows;
  return Array.from({ length: rows }, (_, i) => base + (i < extra ? 1 : 0));
}

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
  col: number;
  firstCol: boolean;
  lastCol: boolean;
  firstRow: boolean;
  lastRow: boolean;
}

function layout(count: number): Cell[] {
  const rowCounts = bands(count);
  const weights = ROW_WEIGHTS[rowCounts.length] ?? ROW_WEIGHTS[1];
  const cells: Cell[] = [];

  let y = ENVELOPE.y;
  rowCounts.forEach((cols, row) => {
    const h =
      row === rowCounts.length - 1
        ? ENVELOPE.y + ENVELOPE.h - y // absorb the rounding into the last band
        : Math.round(ENVELOPE.h * weights[row]);

    const raw = Array.from(
      { length: cols },
      (_, col) => CELL_WEIGHTS[(col + row) % CELL_WEIGHTS.length],
    );
    const total = raw.reduce((sum, w) => sum + w, 0);

    let x = ENVELOPE.x;
    for (let col = 0; col < cols; col += 1) {
      const w =
        col === cols - 1
          ? ENVELOPE.x + ENVELOPE.w - x
          : Math.round((ENVELOPE.w * raw[col]) / total);
      cells.push({
        x,
        y,
        w,
        h,
        row,
        col,
        firstCol: col === 0,
        lastCol: col === cols - 1,
        firstRow: row === 0,
        lastRow: row === rowCounts.length - 1,
      });
      x += w;
    }
    y += h;
  });

  return cells;
}

/**
 * A window centred on a cell's run of an exterior wall.
 *
 * `reserved` is the stretch of that run a door already occupies, measured in
 * the same axis. A window is not cut through a doorway, so the opening is
 * centred in whichever side of the reservation has more wall left; if neither
 * side has enough, the wall stays solid. The door wins, because a dwelling
 * needs a way in more than it needs a view.
 */
function windowOn(
  side: PlanWindow["side"],
  runStart: number,
  runLength: number,
  wallCoordinate: number,
  reserved?: [number, number],
): PlanWindow | null {
  let start = runStart;
  let length = runLength;

  if (reserved) {
    const before: [number, number] = [runStart, reserved[0]];
    const after: [number, number] = [reserved[1], runStart + runLength];
    const [from, to] =
      before[1] - before[0] >= after[1] - after[0] ? before : after;
    start = from;
    length = to - from;
  }

  if (length < MIN_WINDOW_RUN) return null;
  const len = Math.min(78, Math.max(34, Math.round(length * 0.44)));
  const at = Math.round(start + (length - len) / 2);
  return side === "top" || side === "bottom"
    ? { side, x: at, y: wallCoordinate, len }
    : { side, x: wallCoordinate, y: at, len };
}

/**
 * An entrance on an exterior wall, and the stretch of wall it takes up.
 *
 * The swing quadrant always has to land *inside* the dwelling, which is what
 * fixes both the hinge corner and the rotation: the leaf sweeps from the wall
 * into the room, so a door on the top wall hinges at the right-hand end of the
 * run and swings down-left, and one on the bottom wall hinges at the left-hand
 * end and swings up-right. Getting this wrong is how a plan ends up with a door
 * arc hanging outside the building.
 */
function entrance(
  side: PlanWindow["side"],
  cell: Cell,
  wallCoordinate: number,
): { door: PlanDoor; reserved: [number, number] } {
  // A door is not hard against the corner of a room; it is set in from it.
  const clear = 24;
  const r = Math.max(
    16,
    Math.min(34, Math.round(Math.min(cell.w, cell.h) * 0.3)),
  );

  switch (side) {
    case "bottom": {
      const x = cell.x + clear;
      return {
        door: { x, y: wallCoordinate, r, rotate: 270 },
        reserved: [x, x + r],
      };
    }
    case "top": {
      const x = cell.x + cell.w - clear;
      return {
        door: { x, y: wallCoordinate, r, rotate: 90 },
        reserved: [x - r, x],
      };
    }
    case "left": {
      const y = cell.y + clear;
      return {
        door: { x: wallCoordinate, y, r, rotate: 0 },
        reserved: [y, y + r],
      };
    }
    case "right": {
      const y = cell.y + cell.h - clear;
      return {
        door: { x: wallCoordinate, y, r, rotate: 180 },
        reserved: [y - r, y],
      };
    }
  }
}

/**
 * The envelope's own openings when there is nothing inside to derive them from:
 * a building with a front door and windows, and no interior at all.
 */
function emptyEnvelopeOpenings(): { windows: PlanWindow[]; doors: PlanDoor[] } {
  const { x, y, w, h } = ENVELOPE;
  const third = w / 3;
  return {
    windows: [
      { side: "top", x: Math.round(x + third * 0.36), y, len: 74 },
      { side: "top", x: Math.round(x + third * 1.7), y, len: 74 },
      { side: "left", x, y: Math.round(y + h * 0.3), len: 70 },
      { side: "right", x: x + w, y: Math.round(y + h * 0.3), len: 70 },
      { side: "bottom", x: Math.round(x + third * 1.86), y: y + h, len: 66 },
    ],
    doors: [{ x: Math.round(x + third * 0.6), y: y + h, r: 40, rotate: 270 }],
  };
}

export interface PropertyPlanInput {
  mode: "home" | "rental";
  /** Room names in Home mode, unit names in Rental mode. Order is stable. */
  parts: string[];
}

/** Draw the property. */
export function planForProperty({ mode, parts }: PropertyPlanInput): Plan {
  const rental = mode === "rental";
  const count = parts.length;

  if (count === 0) {
    const { windows, doors } = emptyEnvelopeOpenings();
    return {
      width: WIDTH,
      height: HEIGHT,
      envelope: ENVELOPE,
      walls: [],
      doors,
      windows,
      rooms: [],
    };
  }

  const cells = layout(count);
  const walls: PlanWall[] = [];
  const doors: PlanDoor[] = [];
  const windows: PlanWindow[] = [];

  // ------------------------------------------------------------- band lines
  // One horizontal wall per boundary between bands. In Home mode it is broken
  // where the circulation passes through, at a different point each time so the
  // openings do not stack into a corridor the plan does not have.
  const bandTops = [...new Set(cells.map((cell) => cell.y))].sort(
    (a, b) => a - b,
  );
  bandTops.slice(1).forEach((wallY, i) => {
    if (rental) {
      walls.push({
        x1: ENVELOPE.x,
        y1: wallY,
        x2: ENVELOPE.x + ENVELOPE.w,
        y2: wallY,
        party: true,
      });
      return;
    }
    const gapLen = 52;
    const gapStart = Math.round(ENVELOPE.x + ENVELOPE.w * (0.3 + 0.14 * i));
    walls.push({ x1: ENVELOPE.x, y1: wallY, x2: gapStart, y2: wallY });
    walls.push({
      x1: gapStart + gapLen,
      y1: wallY,
      x2: ENVELOPE.x + ENVELOPE.w,
      y2: wallY,
    });
  });

  // ------------------------------------------------------------- cell lines
  for (const cell of cells) {
    if (cell.lastCol) continue;
    const wallX = cell.x + cell.w;

    if (rental) {
      walls.push({
        x1: wallX,
        y1: cell.y,
        x2: wallX,
        y2: cell.y + cell.h,
        party: true,
      });
      continue;
    }

    // A doorway low in the wall, where a door between two rooms sits.
    const gapLen = Math.min(46, Math.round(cell.h * 0.34));
    const gapTop = Math.round(cell.y + cell.h * 0.5);
    const gapBottom = Math.min(gapTop + gapLen, cell.y + cell.h - 6);
    walls.push({ x1: wallX, y1: cell.y, x2: wallX, y2: gapTop });
    walls.push({ x1: wallX, y1: gapBottom, x2: wallX, y2: cell.y + cell.h });

    // Hinged at the bottom of the gap: the leaf fills the doorway, the arc
    // swings into the room on the right. Small cells keep the opening and lose
    // the symbol.
    if (cell.w >= MIN_DOOR_CELL) {
      doors.push({
        x: wallX,
        y: gapBottom,
        r: gapBottom - gapTop,
        rotate: 270,
      });
    }
  }

  // ---------------------------------------------------------------- entrances
  // Doors go down before windows do, and each one reserves the stretch of wall
  // it occupies so no opening is later cut through a doorway.
  //
  // In Home mode there is one front door, because a house has one front door.
  // In Rental mode every unit that reaches an outside wall has its own, because
  // that is the difference the mode exists to draw; a unit surrounded by other
  // units reaches the outside somewhere this single-level sheet does not show,
  // so it gets no entrance rather than an invented one.
  const reservations = new Map<string, [number, number]>();

  function addEntrance(side: PlanWindow["side"], cell: Cell, index: number) {
    const wall =
      side === "top"
        ? ENVELOPE.y
        : side === "bottom"
          ? ENVELOPE.y + ENVELOPE.h
          : side === "left"
            ? ENVELOPE.x
            : ENVELOPE.x + ENVELOPE.w;
    const { door, reserved } = entrance(side, cell, wall);
    doors.push(door);
    reservations.set(`${index}:${side}`, reserved);
  }

  if (rental) {
    cells.forEach((cell, index) => {
      const side = cell.lastRow
        ? "bottom"
        : cell.firstRow
          ? "top"
          : cell.firstCol
            ? "left"
            : cell.lastCol
              ? "right"
              : null;
      if (side) addEntrance(side, cell, index);
    });
  } else {
    const entryIndex = cells.findIndex((cell) => cell.lastRow);
    addEntrance("bottom", cells[entryIndex], entryIndex);
  }

  // ---------------------------------------------------------------- openings
  cells.forEach((cell, index) => {
    const add = (
      side: PlanWindow["side"],
      runStart: number,
      runLength: number,
      wall: number,
    ) => {
      const w = windowOn(
        side,
        runStart,
        runLength,
        wall,
        reservations.get(`${index}:${side}`),
      );
      if (w) windows.push(w);
    };

    if (cell.firstRow) add("top", cell.x, cell.w, ENVELOPE.y);
    if (cell.lastRow) add("bottom", cell.x, cell.w, ENVELOPE.y + ENVELOPE.h);
    if (cell.firstCol) add("left", cell.y, cell.h, ENVELOPE.x);
    if (cell.lastCol) add("right", cell.y, cell.h, ENVELOPE.x + ENVELOPE.w);
  });

  // The floor wash — the only thing that carries the mode's tone. Labelled for
  // the React key and for nothing else: `quiet` suppresses the lettering,
  // because at card size the drawing's own lettering scale is illegible.
  const rooms: PlanRoom[] = cells.map((cell, i) => ({
    label: parts[i] ?? `Room ${i + 1}`,
    x: cell.x,
    y: cell.y,
    w: cell.w,
    h: cell.h,
    quiet: true,
  }));

  return {
    width: WIDTH,
    height: HEIGHT,
    envelope: ENVELOPE,
    walls,
    doors,
    windows,
    rooms,
  };
}

/** Home mode is lamplight; Rental mode is the warmed cedar. */
export function planTone(mode: "home" | "rental"): PlanTone {
  return mode === "rental" ? "cedar" : "brass";
}

/** What a screen reader is told the drawing shows. Never more than is true. */
export function planLabel(
  name: string,
  mode: "home" | "rental",
  count: number,
): string {
  const noun = mode === "rental" ? "unit" : "room";
  if (count === 0) {
    return `Outline of ${name}: no ${noun}s recorded yet, so the plan is an empty envelope`;
  }
  return `Floor plan of ${name}, drawn from its ${count} ${noun}${count === 1 ? "" : "s"}`;
}
