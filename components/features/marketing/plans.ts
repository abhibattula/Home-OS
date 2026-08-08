/**
 * The two literal plans the landing page draws (T078/T079).
 *
 * These are the demo world, not a template: the six rooms are the six rooms
 * `supabase/seed/demo-world.ts` builds, and the duplex is the duplex it builds.
 * The dashboard's property cards do not use them — they generate a plan from a
 * property's own rooms or units (`components/features/properties/property-plan.ts`).
 */
import type { Plan } from "@/components/features/shared/FloorPlan";

/** The demo world's family home: six rooms, exactly as the seeder builds it. */
export const HOME_PLAN: Plan = {
  width: 600,
  height: 460,
  envelope: { x: 60, y: 60, w: 480, h: 340 },
  walls: [
    // Spine between the living floor and the sleeping floor, broken at the hall.
    { x1: 60, y1: 240, x2: 380, y2: 240 },
    { x1: 420, y1: 240, x2: 540, y2: 240 },
    // Living / kitchen, left open at the bottom third the way these houses are.
    { x1: 330, y1: 60, x2: 330, y2: 170 },
    // Corridor wall, broken at each doorway.
    { x1: 60, y1: 280, x2: 120, y2: 280 },
    { x1: 160, y1: 280, x2: 280, y2: 280 },
    { x1: 320, y1: 280, x2: 400, y2: 280 },
    { x1: 440, y1: 280, x2: 465, y2: 280 },
    // Bedroom / bathroom partitions.
    { x1: 230, y1: 280, x2: 230, y2: 400 },
    { x1: 380, y1: 280, x2: 380, y2: 400 },
    // Stair enclosure.
    { x1: 465, y1: 240, x2: 465, y2: 280 },
    { x1: 465, y1: 320, x2: 465, y2: 400 },
  ],
  doors: [
    { x: 380, y: 240, r: 38, rotate: 0 },
    { x: 120, y: 280, r: 36, rotate: 0 },
    { x: 280, y: 280, r: 36, rotate: 90 },
    { x: 400, y: 280, r: 34, rotate: 0 },
    { x: 465, y: 280, r: 36, rotate: 270 },
  ],
  windows: [
    { side: "top", x: 110, y: 60, len: 62 },
    { side: "top", x: 212, y: 60, len: 62 },
    { side: "top", x: 400, y: 60, len: 70 },
    { side: "left", x: 60, y: 118, len: 66 },
    { side: "left", x: 60, y: 312, len: 62 },
    { side: "right", x: 540, y: 112, len: 66 },
    { side: "right", x: 540, y: 316, len: 54 },
    { side: "bottom", x: 100, y: 400, len: 62 },
    { side: "bottom", x: 268, y: 400, len: 62 },
    { side: "bottom", x: 398, y: 400, len: 44 },
  ],
  rooms: [
    { label: "Living", x: 60, y: 60, w: 270, h: 180, mark: "1" },
    { label: "Kitchen", x: 330, y: 60, w: 210, h: 180, mark: "4" },
    // Named, not quiet: the page's third stop keys into it, and a numbered
    // room the drawing never names is a key pointing at nothing.
    { label: "Hall", x: 60, y: 240, w: 405, h: 40, mark: "3" },
    { label: "Primary", x: 60, y: 280, w: 170, h: 120 },
    { label: "Guest", x: 230, y: 280, w: 150, h: 120 },
    { label: "Bath", x: 380, y: 280, w: 85, h: 120 },
    {
      label: "Basement",
      x: 465,
      y: 240,
      w: 75,
      h: 160,
      vertical: true,
      mark: "2",
    },
  ],
  stairs: [{ x: 498, y: 284, w: 38, h: 104, treads: 6 }],
};

/**
 * The demo world's duplex. Deliberately drawn a different way: in Rental mode
 * HomeOS models units and tenants, not rooms and zones, so the plan has no
 * interior rooms to draw — which is the point section two is making.
 */
export const RENTAL_PLAN: Plan = {
  width: 600,
  height: 460,
  envelope: { x: 60, y: 60, w: 480, h: 340 },
  walls: [
    // Party wall — drawn at envelope weight, because that is what it is: two
    // dwellings' outer walls sharing one line.
    { x1: 300, y1: 60, x2: 300, y2: 340, party: true },
    { x1: 60, y1: 340, x2: 140, y2: 340 },
    { x1: 180, y1: 340, x2: 380, y2: 340 },
    { x1: 420, y1: 340, x2: 540, y2: 340 },
    { x1: 300, y1: 340, x2: 300, y2: 400 },
  ],
  doors: [
    { x: 140, y: 340, r: 36, rotate: 270 },
    { x: 380, y: 340, r: 36, rotate: 270 },
  ],
  windows: [
    { side: "top", x: 108, y: 60, len: 66 },
    { side: "top", x: 200, y: 60, len: 66 },
    { side: "top", x: 348, y: 60, len: 66 },
    { side: "top", x: 440, y: 60, len: 66 },
    { side: "left", x: 60, y: 130, len: 70 },
    { side: "left", x: 60, y: 230, len: 70 },
    { side: "right", x: 540, y: 130, len: 70 },
    { side: "right", x: 540, y: 230, len: 70 },
    { side: "bottom", x: 150, y: 400, len: 58 },
    { side: "bottom", x: 392, y: 400, len: 58 },
  ],
  rooms: [
    { label: "Unit A", meta: "2 bed · 1 bath · 780 sq ft", x: 60, y: 60, w: 240, h: 280 },
    { label: "Unit B", meta: "1 bed · 1 bath · 640 sq ft", x: 300, y: 60, w: 240, h: 280 },
    { label: "Entry", meta: "Shared", x: 60, y: 340, w: 240, h: 60 },
    { label: "Laundry", meta: "Shared", x: 300, y: 340, w: 240, h: 60 },
  ],
};
