---
name: HomeOS
description: A drafting-table world for a well-kept house at golden hour — plaster ground, espresso hairlines, one cedar accent, brass for lamplight.
colors:
  plaster: "#faf7f1"
  espresso: "#221b14"
  cedar: "#2f5d50"
  brass: "#c9a227"
  plate-paper: "#FFFCF5"
  brass-ink: "#6B5410"
typography:
  display:
    fontFamily: "Bricolage Grotesque, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.3rem, 7.4vw, 4.2rem)"
    fontWeight: 600
    lineHeight: 1.03
    letterSpacing: "-0.038em"
  headline:
    fontFamily: "Bricolage Grotesque, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.9rem, 5.6vw, 3.2rem)"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.032em"
  title:
    fontFamily: "Bricolage Grotesque, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.6rem, 4.6vw, 2.6rem)"
    fontWeight: 600
    lineHeight: 1.12
    letterSpacing: "-0.028em"
  lead:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.02rem"
    fontWeight: 400
    lineHeight: 1.65
  body:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.92rem"
    fontWeight: 400
    lineHeight: 1.6
  caption:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8rem"
    fontWeight: 400
    lineHeight: 1.625
  label:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.72rem"
    fontWeight: 500
    letterSpacing: "0.14em"
  figure:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.92rem"
    fontWeight: 500
    fontFeature: "tabular-nums"
rounded:
  none: "0"
  focus: "2px"
  control: "0.625rem"
  full: "9999px"
spacing:
  hair: "4px"
  tight: "8px"
  gutter: "16px"
  step: "20px"
  block: "36px"
  room: "56px"
  room-lg: "80px"
components:
  button-primary:
    backgroundColor: "{colors.cedar}"
    textColor: "{colors.plaster}"
    rounded: "{rounded.control}"
    padding: "0 24px"
    height: "48px"
    typography: "{typography.body}"
  button-primary-hover:
    backgroundColor: "color-mix(in oklab, #2f5d50 88%, black)"
    textColor: "{colors.plaster}"
  button-secondary:
    backgroundColor: "{colors.plaster}"
    textColor: "{colors.espresso}"
    rounded: "{rounded.control}"
    padding: "0 24px"
    height: "48px"
  button-primary-on-cedar:
    backgroundColor: "{colors.plaster}"
    textColor: "{colors.cedar}"
    rounded: "{rounded.control}"
    padding: "0 24px"
    height: "48px"
  button-primary-on-cedar-hover:
    backgroundColor: "{colors.brass}"
    textColor: "{colors.espresso}"
  button-tertiary:
    backgroundColor: "transparent"
    textColor: "{colors.espresso}"
    rounded: "{rounded.none}"
    typography: "{typography.caption}"
  plate:
    backgroundColor: "{colors.plate-paper}"
    textColor: "{colors.espresso}"
    rounded: "{rounded.none}"
    padding: "0"
  plate-header:
    backgroundColor: "{colors.plate-paper}"
    textColor: "{colors.espresso}"
    rounded: "{rounded.none}"
    padding: "12px 20px"
  pip-brass:
    backgroundColor: "color-mix(in oklab, #c9a227 15%, transparent)"
    textColor: "{colors.brass-ink}"
    rounded: "{rounded.none}"
    padding: "2px 8px"
    typography: "{typography.label}"
  pip-cedar:
    backgroundColor: "color-mix(in oklab, #2f5d50 10%, transparent)"
    textColor: "{colors.cedar}"
    rounded: "{rounded.none}"
    padding: "2px 8px"
    typography: "{typography.label}"
  rail-label:
    backgroundColor: "transparent"
    textColor: "color-mix(in oklab, #221b14 70%, transparent)"
    rounded: "{rounded.none}"
    typography: "{typography.label}"
---

# Design System: HomeOS

## Overview

**Creative North Star: "The Drafting Sheet at Golden Hour"**

HomeOS is drawn, not decorated. Its surfaces behave like sheets on a drafting table: cream paper, square corners, espresso hairlines at differentiated line weights, annotations set in small uppercase alongside the drawing rather than above the prose. Nothing floats and nothing is boxed in a rounded card. Depth comes from line weight and tonal wash, the way it does on a plan.

The warmth is the other half. The palette is a house at the end of the afternoon — plaster walls, dark timber lines, one cedar-green accent, and brass used exclusively as light. This is a deliberate refusal of the cool grey-blue register the property-software category ships in: a saturated green laid on thin reads as grey, so the rental mode's floor wash is warmed toward brass rather than left cold.

**Scope, stated plainly.** The palette tokens (`--color-plaster`, `--color-espresso`, `--color-cedar`, `--color-brass`, defined in `app/globals.css` under `@theme`) and the two fonts (wired in `app/layout.tsx`) are project-wide and already in use across the application. Everything else recorded here — the drafting language, the plate/rule/rail vocabulary, the plan motion, the button sizes — currently exists at full strength only on the public marketing surface, which is where this world was built. The rest of the app still runs on unthemed shadcn neutral defaults and reaches for the palette by hand; wiring the semantic variables is a later pass. Those defaults are not a design decision and are not documented here. The `FloorPlan` component is built to be reused by the dashboard property cards.

**Key Characteristics:**
- Drafting line weights, not borders: envelope 7, partition 4, opening 2, hairline 1px at 8–25% espresso.
- Square by default; radius exists only on things you press.
- One accent (cedar). Brass is light and mode-marking, never a UI accent.
- Tabular figures on every comparable number.
- Motion is CSS-only and its base state is the finished frame.
- Zero client JavaScript on the marketing surface; both calls to action are plain HTML forms.

## Colors

Four pigments and their transparencies do all the work: a warm off-white ground, a near-black brown for every line and letter, one green, and one metal reserved for light.

### Primary
- **Cedar** (`#2f5d50`): The only accent. Primary button fill on plaster, the closing section's full-bleed ground, quotation rules beside cited passages, the focus ring, list numerals, settled-state markers, and the `OS` in the wordmark. It marks the thing you should press or the thing that is resolved — nothing else.

### Secondary
- **Brass** (`#c9a227`): Light, not accent. It is the golden-hour gradient over the hero, the window spill and floor wash inside a plan, the home-mode marker, and the hover fill for the primary button on cedar. As type it is never used raw — see the Brass Ink Rule.
- **Brass Ink** (`#6B5410`): The darkened form of brass used whenever brass has to be read as text on plaster: the "Home mode" line in a title block, and the brass pip's label. It is the only way brass appears as a letterform.

### Neutral
- **Plaster** (`#faf7f1`): The page ground, the footer, text on cedar, and the surface that erases the envelope where a window opening cuts through it.
- **Plate Paper** (`#FFFCF5`): One step lighter than the ground. The sheet every authored artifact sits on, so a plate reads as paper laid on the desk rather than as a panel cut into it.
- **Espresso** (`#221b14`): All body text, all headings, and — through transparency — every rule and divider in the system. The hairline scale is the real token here: 8% for a ledger row, 10–12% for a plate divider or table rule, 20% for a plate edge and the drafting rail, 25% for a dimension tick or a secondary button edge, 45% for a room-key ring.

### Named Rules
**The One Accent Rule.** Cedar is the system's only accent. If a new element needs to be "highlighted", the answer is a rule, a weight change, or a tonal wash — not a second colour.

**The Brass Never Touches Cedar Rule.** Brass composited onto cedar goes olive, which is not a colour in this palette and not a colour light has ever been. On a cedar ground, lamplight is `color-mix(in oklab, plaster 64%, brass)` — lifted toward plaster with a brass cast. Brass as text on plaster darkens to Brass Ink. Brass is never laid straight over cedar.

**The Muted Floor Rule.** Espresso on plaster never goes below 65% opacity; plaster on cedar never below 80%. These are the floors that hold 4.5:1, verified at Lighthouse accessibility 100 on the production build. 68% is the working default for supporting text; 75–80% for secondary prose.

## Typography

**Display Font:** Bricolage Grotesque (self-hosted via `next/font`, exposed as `--font-display` / `font-heading`)
**Body Font:** Schibsted Grotesk (self-hosted, exposed as `--font-sans`, the document default)
**Label Font:** Schibsted Grotesk at small sizes with wide tracking and uppercase — no third family.

**Character:** A tight, slightly idiosyncratic grotesque for the voice and a plain, generous grotesque for everything it says. Display sizes carry negative tracking so the headline reads as one drawn object; label sizes carry wide positive tracking so annotation reads as annotation.

### Hierarchy
- **Display** (600, `clamp(2.3rem, 7.4vw, 4.2rem)`, 1.03, `-0.038em`): The page's one headline. Balanced text wrapping.
- **Headline** (600, `clamp(1.9rem, 5.6vw, 3.2rem)`, 1.08, `-0.032em`): The closing call, set on cedar, capped at 18ch.
- **Title** (600, `clamp(1.6rem, 4.6vw, 2.6rem)`, 1.12, `-0.028em`): Every section heading. Capped at 22ch, which is what keeps a section heading two or three drawn lines rather than a paragraph.
- **Lead** (400, `1.02rem`, 1.65, max 62ch): The one prose style. Every section opens in it.
- **Body** (400, `0.9–0.95rem`, 1.6): Table cells, plate contents, list items.
- **Caption** (400, `0.78–0.85rem`): Provenance lines, plate detail lines, footer notes. Always at the muted floor.
- **Label** (500, `0.7–0.8rem`, uppercase, tracking `0.06em`–`0.14em`; `0.24em` for the vertical rail): Title-block fields, pips, plate section markers, footer column heads, rail room names.
  Bottom-tab labels sit at the bottom of this step (`0.75rem`), beneath their icon.

**Drawing lettering is its own scale, measured in plan units.** These three
steps are set inside a `FloorPlan`'s 600-unit viewBox, so they are proportions of
the drawing, not page pixels: the same 19px room label renders at about 10px when
the plan is 328px wide and about 18px when it is 560px wide. They belong beside
the wall weights and move only when the drawing's proportions do.

- **Room Label** (500, `19px`, uppercase, tracking `0.12em`): The room name
  inside a plan. Set vertically in a room too narrow to take it horizontally.
- **Room Key** (600, `17px`, tabular): The numeral in a keyed ring, tying a room
  in the hero plan to a stop on the rail.
- **Room Note** (400, `15px`, tabular): Unit dimensions and shared-space notes
  under a room label.

### Named Rules
**The Tabular Figures Rule.** Any number a reader could line up against another number is set in tabular figures: ledger amounts, calendar dates, room keys, sheet numbers, title-block details. Money is integer cents in the data and tabular on screen so a column adds up visually as well as arithmetically.

**The Annotation, Not Eyebrow Rule.** Section identity is set vertically down the drafting rail, where it belongs to the drawing. A small uppercase line stacked horizontally directly above a section heading is a kicker and this system does not use one. Small uppercase labels *inside* a plate, a title block, a table head, or a footer column are native to the drafting language and are correct there.

**The Measure Rule.** Prose is capped: 62ch for lead and provenance, 58ch for inset argument, 52–54ch for hero and closing support, 46ch for the fine print under a call to action. No unmeasured paragraph.

## Layout

**Container.** `max-w-6xl` centred, with gutters stepping `16px → 24px → 40px` (`px-4 / sm:px-6 / lg:px-10`). This is the only container.

**The spine.** Every content section is a two-column grid whose left column is the drafting rail: `1.75rem → 3.5rem → 9rem`, with a right border at 20% espresso running the full height. The rail carries a sticky stack — an optional circled room key (matching the numeral in the hero plan) above a vertically-set room name — plus a 16px dimension tick sitting level with the heading. The content column is inset `16px → 24px → 48px` from the rail. Descending the page is descending the drawing.

**Vertical rhythm.** Sections breathe at `56px → 80px` (`py-14 / lg:py-20`); the hero and the closing panel run wider (`pb-12 / lg:pb-24`, `py-16 / lg:py-24`). Within a section the ladder is `mt-4 / mt-5 / mt-6 / mt-7 / mt-9`: 36px (`mt-9`) is the gap that separates prose from a plate or a drawing, and it is used consistently for that job.

**Split layouts.** The hero and the close are asymmetric two-column grids at `lg` (`1fr / 1.06fr` and `1fr / 0.9fr`), single-column below. Full-bleed drawings on narrow screens use a negative inline margin (`-mx-4 sm:mx-0`) so the plan reaches the viewport edge on a phone and returns inside the gutter above `sm`.

**First viewport.** The primary action stays above the fold at 360px width. This is pinned by an end-to-end test, not by convention.

## Elevation & Depth

This system is flat. Depth is drawing, not lighting: differentiated stroke weights, tonal floor washes at 16–38% of the plan tone, and a plate ground one step lighter than the page. Plates sit on the page with a hairline edge and no lift; the rounded-and-shadowed panel is precisely the shape this world was built to refuse.

### Shadow Vocabulary
- **Thumb lift** (`box-shadow: 0 2px 10px -4px rgba(34,27,20,0.5)`): The only shadow in the system. It exists under the primary button on the plaster ground, so the page's single most important control sits slightly proud of the paper. It is not available to plates, sections, headers, or any container.

### Named Rules
**The Nothing Floats Rule.** Containers do not carry shadows. If a surface needs to separate from the page, it changes tone (plate paper over plaster) or gains a hairline — never a shadow.

**The Finished-State Base Rule.** Every animated rule declares only a `from` keyframe, so the element's base style *is* the finished drawing. This is why `prefers-reduced-motion` needs nothing but `animation: none`: kill the animation and the completed frame is already painted. Any new animation in this system is authored the same way. Corollary: `.plan-light-spill` deliberately declares no `opacity` — each throw carries its rake as a presentation attribute and the implicit 100% keyframe resolves to it.

## Shapes

Square is the default and the meaning. Plates, pips, title blocks, tables and the drawings themselves have zero radius, because a drawing sheet does not have rounded corners. Radius appears in exactly three places: on controls you press (`0.625rem`), on the focus ring (`2px`), and on genuinely round marks — the room-key ring in a plan and the 6px status dots in the calendar.

Corners are joined mitre-sharp in the plans (`stroke-linejoin: miter`) and strokes are square-capped, except door swings, window panes and stair treads, which are butt-capped so they meet the wall exactly.

Line weight is the form language, and it is semantic: **envelope 7** (the building's outer wall, and the party wall between two units, drawn heavy because it is one), **partition 4**, **opening/tread 2**, **window cut 9 in the ground colour** (the wall is erased where the opening sits so the pane reads as a gap), **key ring 1.6**.

## Components

### Buttons
- **Shape:** Softly rounded (0.625rem), 48px tall, 24px horizontal padding, 0.95rem medium with `-0.01em` tracking. 48px because a landing page's primary action on a phone must be a thumb; the app's dense 36px button is a different control for a different job.
- **Primary (on plaster):** Cedar fill, plaster label, the thumb-lift shadow. Hover darkens the fill (`color-mix(in oklab, cedar 88%, black)`); active nudges down 1px.
- **Primary (on cedar):** Plaster fill, cedar label. Hover flips to brass with an espresso label — the one place brass is a fill.
- **Secondary:** Hairline-bordered (25% espresso), plaster ground, espresso label; hover deepens the border to 50% and adds a 4% espresso wash. On cedar: 40% plaster border, transparent ground.
- **Tertiary:** An underlined text link at 0.875rem with a 25% espresso underline at 4px offset; hover turns both text and underline cedar. This is also the treatment for every navigational and footer link in the system.
- **Focus:** A 2px cedar outline at 3px offset (brass on a cedar ground), applied globally through `:focus-visible`.

### Plates (the system's container)
- **Corner Style:** Square (0).
- **Background:** Plate paper, one step lighter than the page ground.
- **Border:** 1px espresso at 20%. No shadow.
- **Header strip:** Title (0.92rem medium) and optional detail (0.78rem at the muted floor) on the left, a state pip on the right, divided from the body by a 10% espresso rule. Padding `12px 16px`, `20px` at `sm`.
- **Internal padding:** `16px` inline, `20px` at `sm`; rows divide at 8–10% espresso rather than sitting in separate boxes.

### Pips (state markers)
- **Style:** A ruled box, not a pill: 1px border, tinted ground, uppercase 0.7rem at `0.08em`, square corners.
- **State:** Brass — border 60%, ground 15%, Brass Ink label — means *waiting on you*. Cedar — border 45%, ground 10%, cedar label — means *settled*.

### Navigation
The header is the wordmark and one link. Wordmark in the display face at 1.125rem semibold with `-0.02em`, the `OS` in cedar. The single link uses the tertiary button treatment. No nav bar, no menu, no mobile drawer — there is nowhere else to go.

### Tables
Real tables for real tabular data. No outer border and no shell: rows are separated by a 12% espresso rule, the row header is a fixed-width `th scope="row"` in espresso medium, the cell is prose at the 75% floor, and everything aligns to the baseline.

### FloorPlan (signature component)
Inline SVG rendered from a declarative plan spec (envelope, walls, doors with hinge and swing angle, windows by side and run, rooms with optional key numeral and vertical label, stair treads). No client JavaScript. Presentation is driven by CSS custom properties so the same markup serves any context: `--plan-ink`, `--plan-ground`, `--plan-tone`, `--plan-floor-fill`, `--plan-glow`, and `--d` for per-element delay in milliseconds.

Three modes:
- **Lit** (default): draws itself — envelope, then partitions, then openings, then floors, light, labels and keys — and lights up. Light rakes from the top right to match the page's golden-hour gradient, so openings facing it throw far and bright (top depth 52 at full opacity) and openings facing away barely throw (bottom depth 32 at 0.42). Each opening divides into panes with a mullion, and the divisions fan by 1.8× as they travel.
- **Quiet** (`quiet`): drawn and lit but static, with no light spill. This is the default for any plan that is not the moment.
- **Night** (`night`): plaster ink on a cedar ground, lamplight lifted toward plaster with a brass cast.

**The Twice Rule.** The lit, self-drawing treatment is spent exactly twice on a page — once at golden hour and once after dark. Every other plan is `quiet`. A signature used a third time is a pattern, and a pattern is not a moment.

### Title Block
The caption a drawing carries, and the only place a "label row" appears under an image: a top rule at 25% espresso, then name and mode on one baseline, then detail and sheet number on the next. Mode is set in Brass Ink for home mode and cedar for rental mode; detail and sheet sit at the muted floor in tabular figures.

## Do's and Don'ts

### Do:
- **Do** hang new sections off the drafting rail with a vertical room label, and give the rail stop the same numeral the room carries in the plan.
- **Do** put authored artifacts on a Plate: plate paper, square, 20% espresso hairline, header strip with a pip.
- **Do** set every comparable number in tabular figures.
- **Do** keep espresso text at 65% or above on plaster and plaster at 80% or above on cedar.
- **Do** author animations with a `from`-only keyframe so the base style is the finished state and the reduced-motion override is one line.
- **Do** pass drawing colours and delays as CSS custom properties (`--plan-ink`, `--plan-tone`, `--d`) rather than branching in the component.
- **Do** use `quiet` plans everywhere except the two moments a page is allowed.
- **Do** size a marketing-surface primary action at 48px, and keep it inside the first viewport at 360px.
- **Do** render a control that cannot perform its action as a mark, not as a button.
- **Do** remember that `py-*` is logical in Tailwind v4 — on a `writing-mode: vertical-rl` element it becomes horizontal padding, so a vertical label's offset must live on `top`.

### Don't:
- **Don't** put a shadow on a container. The one shadow in this system belongs to the primary button on plaster and nothing else.
- **Don't** round a sheet. Plates, pips, title blocks and tables are square; radius is for controls, the focus ring, and round marks.
- **Don't** stack a small uppercase kicker above a section heading. Section identity goes down the rail.
- **Don't** lay brass directly on cedar, as fill, floor or throw. It composites to olive.
- **Don't** introduce a second accent colour. Cedar is the only one; reach for a rule, a weight, or a tonal wash instead.
- **Don't** use raw brass as text on plaster. Use Brass Ink.
- **Don't** ship a stock photograph into this world. Illustrative content is drawn in the same line language as the plans.
- **Don't** add client JavaScript to the marketing surface. Its calls to action are plain HTML forms and must keep working with scripting off.
