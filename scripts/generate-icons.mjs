/**
 * App icon generator (T082) — the PWA install marks, drawn from source.
 *
 * Run it with:
 *
 *     node scripts/generate-icons.mjs
 *
 * It writes `public/icon-*.png`, `public/apple-icon.png`, `public/favicon.ico`
 * and `app/icon.svg`. The assets are committed, so this only needs re-running
 * when the mark or the palette changes — but it is committed too, because a
 * binary in a repo that nobody can regenerate is a binary nobody can correct.
 *
 * ## Why it rasterises by hand
 *
 * There is no image toolchain in this project — no sharp, no canvas, no
 * ImageMagick — and adding one to draw four rectangles would be a build
 * dependency for a build-once asset. Node ships everything the job actually
 * needs: `zlib` for the DEFLATE stream a PNG's IDAT chunk carries, and a CRC-32
 * that is thirty lines. So the mark is rasterised into an RGBA buffer here and
 * encoded as PNG directly.
 *
 * The mark is axis-aligned rectangles and nothing else, which is what makes
 * that reasonable. Edges are anti-aliased by *exact* area coverage — for a
 * rectangle, the overlap of the rect with a pixel's unit square is the pixel's
 * coverage analytically, which is what supersampling only approximates. No
 * general vector rendering happens or should ever happen in this file.
 *
 * ## The mark
 *
 * A floor plan reduced until only the parts that carry meaning survive: a heavy
 * square envelope, a spine wall with a doorway cut through it, and one
 * partition standing on the spine. Cedar on plaster, square corners, nothing
 * else — the OS applies its own mask and its own shadow, and an icon that draws
 * its own rounded badge ends up wearing two.
 *
 * The three line weights are the whole design (DESIGN.md, "Shapes"): envelope
 * heaviest, partition lighter, opening lightest. They are proportions of the
 * drawing, not pixel constants, so the same drawing scales from a 16px favicon
 * to a 512px launcher tile with its hierarchy intact.
 */

import { deflateSync, inflateSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// -- Palette (DESIGN.md) ----------------------------------------------------

/** Plaster: the page ground, and this drawing's paper. */
const PLASTER = [0xfa, 0xf7, 0xf1];
/** Cedar: the system's only accent, and every line in the mark. */
const CEDAR = [0x2f, 0x5d, 0x50];

// -- The drawing, in a 0–100 unit square ------------------------------------

/** Envelope — the outer wall, heaviest because the building is one object. */
const W_ENVELOPE = 9;
/** Partition — interior walls, lighter. */
const W_PARTITION = 5.2;
/** Opening — the threshold under the doorway, lightest. */
const W_OPENING = 3;

/** Centreline of the spine wall. Off centre: a plan is not a diagram. */
const SPINE_Y = 57;
/** The doorway: the spine stops, and only a threshold crosses the gap. */
const GAP_X0 = 32;
const GAP_X1 = 54;
/** Centreline of the partition standing on the spine. */
const CROSS_X = 62;

/**
 * The mark as rectangles in unit space, `[x0, y0, x1, y1]`.
 *
 * Deliberately non-overlapping: coverage is accumulated additively, so two
 * rectangles sharing a partially-covered pixel would over-darken its edge. The
 * envelope is four butted sides rather than a stroked square, and the partition
 * stands on the spine's upper face rather than crossing it.
 *
 * The doorway is drawn the way a plan draws one — the wall stops at the jambs
 * and the opening is carried across at the lightest weight in the system, so
 * the break reads as somewhere you walk through rather than as a wall that ran
 * out of ink.
 */
function markRects() {
  const e = W_ENVELOPE;
  const half = W_PARTITION / 2;
  const sill = W_OPENING / 2;

  return [
    // Envelope.
    [0, 0, 100, e],
    [0, 100 - e, 100, 100],
    [0, e, e, 100 - e],
    [100 - e, e, 100, 100 - e],
    // Spine wall, stopping at each jamb.
    [e, SPINE_Y - half, GAP_X0, SPINE_Y + half],
    [GAP_X1, SPINE_Y - half, 100 - e, SPINE_Y + half],
    // Partition, standing on the spine and meeting the envelope.
    [CROSS_X - half, e, CROSS_X + half, SPINE_Y - half],
    // The opening itself.
    [GAP_X0, SPINE_Y - sill, GAP_X1, SPINE_Y + sill],
  ];
}

// -- Rasteriser -------------------------------------------------------------

/**
 * Add a rectangle's exact area coverage to the buffer.
 *
 * Coverage is clamped rather than summed past 1 so that butting rectangles
 * cannot round up past opaque; the rectangles are non-overlapping anyway, which
 * is what keeps this exact rather than merely close.
 */
function addRect(cov, w, h, x0, y0, x1, y1) {
  const px0 = Math.max(0, Math.floor(x0));
  const px1 = Math.min(w, Math.ceil(x1));
  const py0 = Math.max(0, Math.floor(y0));
  const py1 = Math.min(h, Math.ceil(y1));

  for (let py = py0; py < py1; py += 1) {
    const oy = Math.min(y1, py + 1) - Math.max(y0, py);
    if (oy <= 0) continue;
    for (let px = px0; px < px1; px += 1) {
      const ox = Math.min(x1, px + 1) - Math.max(x0, px);
      if (ox <= 0) continue;
      const i = py * w + px;
      cov[i] = Math.min(1, cov[i] + ox * oy);
    }
  }
}

/**
 * Render the mark at `size` px with the drawing occupying `box` of the canvas,
 * centred, on a full-bleed plaster ground.
 *
 * Fully opaque on purpose. A transparent icon is at the mercy of whatever the
 * launcher puts behind it, and this mark is paper-and-ink: the paper is part of
 * the drawing.
 */
function render(size, box) {
  const cov = new Float64Array(size * size);
  const span = size * box;
  const origin = (size - span) / 2;
  const u = (v) => origin + (v / 100) * span;

  for (const [x0, y0, x1, y1] of markRects()) {
    addRect(cov, size, size, u(x0), u(y0), u(x1), u(y1));
  }

  const rgba = Buffer.alloc(size * size * 4);
  for (let i = 0; i < cov.length; i += 1) {
    const a = cov[i];
    const o = i * 4;
    for (let c = 0; c < 3; c += 1) {
      rgba[o + c] = Math.round(PLASTER[c] * (1 - a) + CEDAR[c] * a);
    }
    rgba[o + 3] = 0xff;
  }
  return rgba;
}

// -- PNG encoder ------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Encode an RGBA buffer as a PNG.
 *
 * Every scanline after the first uses the Up filter, which turns a flat drawing
 * into long runs of zero bytes before DEFLATE ever sees them — the difference
 * between a 40 kB and a 4 kB launcher icon on artwork like this.
 */
function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);

  for (let y = 0; y < size; y += 1) {
    const out = y * (stride + 1);
    if (y === 0) {
      raw[out] = 0; // None
      rgba.copy(raw, out + 1, 0, stride);
      continue;
    }
    raw[out] = 2; // Up
    const here = y * stride;
    const above = here - stride;
    for (let i = 0; i < stride; i += 1) {
      raw[out + 1 + i] = (rgba[here + i] - rgba[above + i]) & 0xff;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: truecolour with alpha
  ihdr[10] = 0; // compression: DEFLATE
  ihdr[11] = 0; // filter method: adaptive
  ihdr[12] = 0; // interlace: none

  return Buffer.concat([
    PNG_SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// -- ICO encoder ------------------------------------------------------------

/**
 * Wrap PNGs in an ICO directory.
 *
 * PNG-compressed entries have been legal in ICO since Vista and are what every
 * browser reads; the alternative is a BMP with an upside-down scanline order
 * and a bolted-on AND mask, for no gain.
 */
function encodeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  let offset = 6 + images.length * 16;
  const entries = images.map(({ size, png }) => {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size; // 0 means 256
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0; // palette size
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    return entry;
  });

  return Buffer.concat([
    header,
    ...entries,
    ...images.map((image) => image.png),
  ]);
}

// -- SVG --------------------------------------------------------------------

/** The same rectangles, as the browser-tab icon. Generated so it cannot drift. */
function svg(box) {
  const origin = (100 - 100 * box) / 2;
  const u = (v) => Number((origin + (v / 100) * (100 * box)).toFixed(3));
  const rects = markRects()
    .map(([x0, y0, x1, y1]) => {
      const x = u(x0);
      const y = u(y0);
      const w = Number((u(x1) - x).toFixed(3));
      const h = Number((u(y1) - y).toFixed(3));
      return `    <rect x="${x}" y="${y}" width="${w}" height="${h}" />`;
    })
    .join("\n");

  // No `shape-rendering="crispEdges"`: the threshold is 2.5 units wide, which
  // is a third of a pixel in a 16px tab, and turning anti-aliasing off is how
  // you make a doorway disappear.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="HomeOS">
  <title>HomeOS</title>
  <rect width="100" height="100" fill="#faf7f1" />
  <g fill="#2f5d50">
${rects}
  </g>
</svg>
`;
}

// -- Verification -----------------------------------------------------------

/**
 * Read the file back and prove it is a PNG a decoder would accept: signature,
 * per-chunk CRC, IHDR geometry, and an IDAT that inflates to exactly the
 * scanlines the header promises. Writing bytes is not the same as writing an
 * image, and the only way to know the difference is to decode.
 */
function verifyPng(path, expectedSize) {
  const buf = readFileSync(path);
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(`${path}: not a PNG (bad signature)`);
  }

  let cursor = 8;
  let header = null;
  const idat = [];
  const seen = [];

  while (cursor < buf.length) {
    const length = buf.readUInt32BE(cursor);
    const type = buf.toString("latin1", cursor + 4, cursor + 8);
    const data = buf.subarray(cursor + 8, cursor + 8 + length);
    const stored = buf.readUInt32BE(cursor + 8 + length);
    const actual = crc32(buf.subarray(cursor + 4, cursor + 8 + length));
    if (stored !== actual) throw new Error(`${path}: bad CRC on ${type}`);

    if (type === "IHDR") {
      header = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        depth: data[8],
        colorType: data[9],
      };
    }
    if (type === "IDAT") idat.push(Buffer.from(data));
    seen.push(type);
    cursor += 12 + length;
  }

  if (cursor !== buf.length) throw new Error(`${path}: trailing bytes`);
  if (seen[0] !== "IHDR" || seen.at(-1) !== "IEND") {
    throw new Error(`${path}: chunk order is ${seen.join(",")}`);
  }
  if (!header || header.width !== expectedSize || header.height !== expectedSize) {
    throw new Error(`${path}: IHDR says ${header?.width}x${header?.height}`);
  }
  if (header.depth !== 8 || header.colorType !== 6) {
    throw new Error(`${path}: expected 8-bit RGBA`);
  }

  const raw = inflateSync(Buffer.concat(idat));
  const expectedRaw = (expectedSize * 4 + 1) * expectedSize;
  if (raw.length !== expectedRaw) {
    throw new Error(`${path}: inflated ${raw.length}, expected ${expectedRaw}`);
  }

  return { bytes: buf.length, width: header.width, height: header.height };
}

function verifyIco(path, sizes) {
  const buf = readFileSync(path);
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) {
    throw new Error(`${path}: not an ICO`);
  }
  const count = buf.readUInt16LE(4);
  if (count !== sizes.length) throw new Error(`${path}: ${count} entries`);

  for (let i = 0; i < count; i += 1) {
    const entry = 6 + i * 16;
    const declared = buf[entry] === 0 ? 256 : buf[entry];
    const length = buf.readUInt32LE(entry + 8);
    const offset = buf.readUInt32LE(entry + 12);
    const png = buf.subarray(offset, offset + length);
    if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) {
      throw new Error(`${path}: entry ${i} is not a PNG`);
    }
    const width = png.readUInt32BE(16);
    if (declared !== sizes[i] || width !== sizes[i]) {
      throw new Error(`${path}: entry ${i} is ${declared}/${width}px`);
    }
  }
  return { bytes: buf.length };
}

// -- Run --------------------------------------------------------------------

/**
 * How much of the canvas the drawing gets.
 *
 * `any` icons keep a margin because launchers draw them on their own ground.
 * `maskable` gets far less: the OS crops to a circle of 80% diameter, and the
 * largest square inside that circle is 1/√2 of it — 0.56 of the canvas, with a
 * little spare. Apple applies a squircle rather than a circle, so 0.70 clears
 * it. The favicon and the SVG run nearly edge to edge, because 16px is not a
 * size that can afford margins.
 */
const BOX = { any: 0.72, maskable: 0.56, apple: 0.7, small: 0.84 };

const PNGS = [
  { path: "public/icon-192.png", size: 192, box: BOX.any },
  { path: "public/icon-512.png", size: 512, box: BOX.any },
  { path: "public/icon-maskable-192.png", size: 192, box: BOX.maskable },
  { path: "public/icon-maskable-512.png", size: 512, box: BOX.maskable },
  { path: "public/apple-icon.png", size: 180, box: BOX.apple },
];

const ICO_SIZES = [32, 48];

function main() {
  mkdirSync(join(ROOT, "public"), { recursive: true });

  for (const { path, size, box } of PNGS) {
    const full = join(ROOT, path);
    writeFileSync(full, encodePng(size, render(size, box)));
    const info = verifyPng(full, size);
    console.log(
      `${path.padEnd(30)} ${info.width}x${info.height}  ${info.bytes} bytes`,
    );
  }

  const icoPath = join(ROOT, "public/favicon.ico");
  writeFileSync(
    icoPath,
    encodeIco(
      ICO_SIZES.map((size) => ({
        size,
        png: encodePng(size, render(size, BOX.small)),
      })),
    ),
  );
  const ico = verifyIco(icoPath, ICO_SIZES);
  console.log(
    `${"public/favicon.ico".padEnd(30)} ${ICO_SIZES.join("+")}  ${ico.bytes} bytes`,
  );

  const svgPath = join(ROOT, "app/icon.svg");
  const svgSource = svg(BOX.small);
  writeFileSync(svgPath, svgSource, "utf8");
  console.log(
    `${"app/icon.svg".padEnd(30)} vector    ${Buffer.byteLength(svgSource)} bytes`,
  );
}

main();
