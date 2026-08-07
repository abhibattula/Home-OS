/**
 * The files the demo world puts in Storage (T074).
 *
 * Two of them are real: supabase/seed/fixtures/sample-lease.pdf and
 * sample-warranty.pdf, the documents the AI fixtures in lib/ai/mock.ts quote
 * verbatim. Everything else the vault needs — an insurance policy, an appliance
 * manual, a couple of receipts — and every maintenance photo is generated here,
 * because a demo whose "Open" buttons produce a 404 is worse than one with
 * fewer documents.
 *
 * WHY HAND-ROLLED. `pdf-lib` writes the fixtures (npm run fixtures) but it is a
 * devDependency, and this module is reachable from POST /api/demo/reset — a
 * production route. Pulling a devDependency into that bundle would break the
 * deployed reset. A one-page PDF and a PNG are a few dozen lines each with
 * nothing but `node:zlib`, so they are written out longhand.
 *
 * Both writers are deterministic: the same arguments produce byte-identical
 * output, so a reseed does not churn Storage for no reason.
 */
import { deflateSync } from "node:zlib";

export const PDF_MIME = "application/pdf";
export const PNG_MIME = "image/png";

// ---------------------------------------------------------------------------
// PDF — one US-Letter page, Helvetica, no images
// ---------------------------------------------------------------------------

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 72;
const TITLE_SIZE = 16;
const BODY_SIZE = 11;
const LINE_HEIGHT = 16;

/**
 * PDF string literals are parenthesised, so the three characters that end or
 * nest one have to be escaped. Anything outside printable ASCII is replaced
 * rather than encoded: these are generated placeholders, not typography.
 */
function pdfText(text: string): string {
  return text
    .replace(/[\\()]/g, (character) => `\\${character}`)
    .replace(/[^\x20-\x7e]/g, " ");
}

function contentStream(title: string, lines: string[]): string {
  const parts = [
    "BT",
    `/F2 ${TITLE_SIZE} Tf`,
    `1 0 0 1 ${MARGIN} ${PAGE_HEIGHT - MARGIN} Tm`,
    `${LINE_HEIGHT} TL`,
    `(${pdfText(title)}) Tj`,
    "T*",
    "T*",
    `/F1 ${BODY_SIZE} Tf`,
  ];
  for (const line of lines) {
    // An empty line is a blank line, not an empty string drawn at zero width.
    if (line.trim() === "") parts.push("T*");
    else parts.push(`(${pdfText(line)}) Tj`, "T*");
  }
  parts.push("ET");
  return parts.join("\n");
}

/**
 * A single-page PDF carrying a title and some lines of body text.
 *
 * The cross-reference table needs each object's byte offset, which is why the
 * body is assembled as a list of latin1 buffers and measured as it grows —
 * counting characters would be wrong the moment a multi-byte one appeared.
 */
export function demoPdf(title: string, lines: string[]): Uint8Array {
  const stream = contentStream(title, lines);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      "/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];

  const chunks: Buffer[] = [];
  let offset = 0;
  const push = (text: string): void => {
    const buffer = Buffer.from(text, "latin1");
    chunks.push(buffer);
    offset += buffer.length;
  };

  push("%PDF-1.4\n");
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(offset);
    push(`${index + 1} 0 obj\n${body}\nendobj\n`);
  });

  const xrefOffset = offset;
  // Each xref entry is exactly 20 bytes — 10-digit offset, 5-digit generation,
  // the type letter, and a two-byte EOL. Getting that wrong is the classic way
  // to produce a file every reader rejects.
  const entries = [
    "0000000000 65535 f\r\n",
    ...offsets.map(
      (value) => `${value.toString().padStart(10, "0")} 00000 n\r\n`,
    ),
  ];
  push(`xref\n0 ${objects.length + 1}\n${entries.join("")}`);
  push(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefOffset}\n%%EOF\n`,
  );

  return Buffer.concat(chunks);
}

// ---------------------------------------------------------------------------
// PNG — a generated placeholder, honestly a placeholder
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typed = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed), 0);
  return Buffer.concat([length, typed, crc]);
}

export interface DemoPhotoOptions {
  width?: number;
  height?: number;
  /** 0–1: where between plaster and cedar the gradient sits. */
  shade?: number;
}

const PLASTER: [number, number, number] = [239, 231, 217];
const CEDAR: [number, number, number] = [86, 105, 78];

/**
 * A soft diagonal gradient in the app's own palette — a placeholder that looks
 * deliberate next to a maintenance request rather than like a broken image.
 *
 * It is not pretending to be a photograph of a leaking pipe. Shipping a stock
 * photo would mean shipping a licence question with it, and a 1x1 transparent
 * pixel renders as a torn thumbnail; a warm swatch reads as "a picture was
 * attached here", which is exactly what the demo is demonstrating.
 */
export function demoPhoto(options: DemoPhotoOptions = {}): Uint8Array {
  const width = options.width ?? 640;
  const height = options.height ?? 480;
  const shade = Math.min(Math.max(options.shade ?? 0.5, 0), 1);

  const raw = Buffer.alloc(height * (width * 3 + 1));
  let cursor = 0;
  for (let y = 0; y < height; y += 1) {
    raw[cursor] = 0; // filter type 0 (None) for this scanline
    cursor += 1;
    for (let x = 0; x < width; x += 1) {
      const diagonal = (x / (width - 1) + y / (height - 1)) / 2;
      const mix = Math.min(diagonal * 0.75 + shade * 0.4, 1);
      for (let channel = 0; channel < 3; channel += 1) {
        raw[cursor + channel] = Math.round(
          PLASTER[channel] + (CEDAR[channel] - PLASTER[channel]) * mix,
        );
      }
      cursor += 3;
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: truecolour RGB
  header[10] = 0; // deflate
  header[11] = 0; // adaptive filtering
  header[12] = 0; // no interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
