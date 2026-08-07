/**
 * Sample-document generator (T048) — `npm run fixtures`.
 *
 * Writes the two text-bearing PDFs the extraction pipeline is demonstrated
 * with:
 *
 *   supabase/seed/fixtures/sample-lease.pdf      (job_type lease_extraction)
 *   supabase/seed/fixtures/sample-warranty.pdf   (job_type warranty_extraction)
 *
 * They exist so the AI_MOCK fixtures in lib/ai/mock.ts are plausible readings
 * of a real document rather than invented JSON: every quote the mock claims to
 * have found is a verbatim substring of one line of these files, on the page
 * the mock names. REQUIRED_QUOTES below encodes that promise and the script
 * refuses to write a PDF that breaks it — which is what keeps the fixtures and
 * the sample documents from drifting apart.
 *
 * Lines are laid out by hand rather than word-wrapped on purpose: a quote that
 * wraps across two lines is no longer one contiguous run of text in the PDF,
 * and a real extraction would cite it differently. The width check below
 * guarantees each line fits the text column, so nothing wraps.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const HERE = dirname(fileURLToPath(import.meta.url));

// US Letter, one-inch margins.
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 72;
const TEXT_WIDTH = PAGE_WIDTH - MARGIN * 2;

const SIZES = { title: 16, subtitle: 11, heading: 11, body: 11, footer: 9 };
const LINE_HEIGHT = 16;
const INK = rgb(0.13, 0.11, 0.08); // espresso, roughly
const FAINT = rgb(0.45, 0.42, 0.38);

/** `t` title · `s` subtitle · `h` heading · `b` body · `_` blank line. */
const line = (style, text = "") => ({ style, text });
const t = (text) => line("t", text);
const s = (text) => line("s", text);
const h = (text) => line("h", text);
const b = (text) => line("b", text);
const gap = () => line("_");

// ---------------------------------------------------------------------------
// sample-lease.pdf — a plain residential lease, three pages
// ---------------------------------------------------------------------------

const LEASE_PAGES = [
  [
    t("RESIDENTIAL LEASE AGREEMENT"),
    s("Birchwood Property Holdings LLC"),
    gap(),
    h("1. PARTIES"),
    b('This Residential Lease Agreement ("Lease") is entered into by Birchwood'),
    b('Property Holdings LLC ("Landlord") and Jordan Reyes ("Tenant").'),
    gap(),
    h("2. PREMISES"),
    b("Landlord leases to Tenant the dwelling at 41 Maple Street, Unit A,"),
    b('Portland, Oregon 97201 (the "Premises"), with one assigned parking space'),
    b("and use of the shared laundry room."),
    gap(),
    h("3. TERM"),
    b("The term of this Lease is twelve (12) months, commencing September 1, 2026"),
    b("and ending August 31, 2027, unless renewed in writing by both parties."),
    gap(),
    h("4. RENT"),
    b("Monthly rent of $1,850.00 is payable in advance, without demand, offset or"),
    b("deduction, at the address Landlord designates in writing."),
    b("Rent is due on the first (1st) day of each month and is treated as paid on"),
    b("the day Landlord receives it, not the day Tenant sends it."),
  ],
  [
    h("5. SECURITY DEPOSIT"),
    b("Tenant shall pay a security deposit of $1,850.00 before taking possession"),
    b("of the Premises. Landlord holds the deposit against unpaid rent and damage"),
    b("beyond ordinary wear, and returns the balance with an itemised statement"),
    b("within thirty (30) days of the end of the tenancy."),
    gap(),
    h("6. LATE PAYMENT"),
    b("A $75 late fee after a five (5) day grace period applies to any rent not"),
    b("received in full. A payment returned for insufficient funds carries an"),
    b("additional $35 charge and must be replaced by certified funds."),
    gap(),
    h("7. USE AND OCCUPANCY"),
    b("The Premises are for residential use by Tenant and the occupants named in"),
    b("this Lease only. Guests staying longer than fourteen (14) consecutive days"),
    b("require Landlord's written consent."),
    gap(),
    h("8. MAINTENANCE"),
    b("Tenant keeps the Premises clean and reports leaks, electrical faults and"),
    b("pest activity promptly. Landlord maintains the structure, the plumbing,"),
    b("the heating system and the appliances Landlord supplies."),
  ],
  [
    h("9. NOTICE AND RENEWAL"),
    b("Either party may end this Lease at the end of the term by giving"),
    b("sixty (60) days written notice to the other party. Absent that notice the"),
    b("tenancy continues month to month on the same terms."),
    gap(),
    h("10. PETS"),
    b("Tenant may keep one (1) cat at the Premises upon payment of a $250 pet"),
    b("deposit. No other animal may be kept without Landlord's written consent."),
    gap(),
    h("11. SMOKING"),
    b("Smoking is strictly prohibited inside the Premises, on the balcony and in"),
    b("every common area of the building."),
    gap(),
    h("12. UTILITIES"),
    b("Utilities are divided as follows: water and trash included in the monthly"),
    b("rent; Tenant pays electricity, natural gas and internet directly."),
    gap(),
    h("13. SIGNATURES"),
    b("Landlord: Birchwood Property Holdings LLC, by M. Halvorsen, Managing"),
    b("Member.                                     Date: August 12, 2026"),
    b("Tenant: Jordan Reyes.                       Date: August 12, 2026"),
  ],
];

// ---------------------------------------------------------------------------
// sample-warranty.pdf — an extended appliance service agreement, three pages
// ---------------------------------------------------------------------------

const WARRANTY_PAGES = [
  [
    t("HOMESHIELD APPLIANCE CARE"),
    s("Extended Service Agreement"),
    gap(),
    b("Provider: HomeShield Appliance Care"),
    b("Policy No. HS-2048-8812"),
    b("Plan holder: Jordan Reyes, 41 Maple Street, Unit A, Portland, Oregon 97201"),
    b("Covered appliance: Frigidaire FRSS2623AS refrigerator"),
    b("Serial number: FR-8827-2210"),
    gap(),
    h("1. TERM OF COVERAGE"),
    b("This Agreement is effective January 15, 2026 and remains in force"),
    b("through January 14, 2029, unless cancelled under section 5. Coverage"),
    b("begins the day the manufacturer's original warranty expires and runs"),
    b("without lapse until the end date above."),
    gap(),
    h("2. WHAT YOU PAID"),
    b("Plan price: $329.00, paid in full on January 15, 2026. There is no"),
    b("deductible and no service-call fee for an approved claim."),
  ],
  [
    h("3. WHAT IS COVERED"),
    b("Covered: the compressor, sealed system, and electronic controls,"),
    b("including labor for diagnosis, repair and replacement parts of like kind"),
    b("and quality. Refrigerant recovery and recharge are covered when they are"),
    b("part of a covered sealed-system repair."),
    gap(),
    h("4. WHAT IS NOT COVERED"),
    b("The plan excludes cosmetic damage, door seals, and damage from misuse,"),
    b("along with water filters, light bulbs, ice-maker consumables, damage from"),
    b("power surges, and any failure caused by improper installation or by"),
    b("repairs performed by anyone other than an authorised technician."),
    gap(),
    h("5. YOUR OBLIGATIONS"),
    b("Keep proof of purchase, use the appliance domestically, and follow the"),
    b("manufacturer's maintenance instructions. Coverage may be cancelled for"),
    b("non-payment or for a claim found to be fraudulent."),
  ],
  [
    h("6. HOW TO MAKE A CLAIM"),
    b("To open a claim, call 1-800-555-0142 between 8:00 am and 8:00 pm Pacific,"),
    b("seven days a week, and quote the policy number printed on page 1."),
    b("You may also file a claim online at https://claims.homeshield.example at"),
    b("any hour; online claims receive a case number by email within one day."),
    gap(),
    h("7. SERVICE TIMELINE"),
    b("An authorised technician contacts you within two (2) business days of an"),
    b("approved claim. If a covered part cannot be obtained within thirty (30)"),
    b("days, HomeShield replaces the appliance with a comparable model."),
    gap(),
    h("8. TRANSFER"),
    b("This Agreement transfers with the appliance to a new owner at no charge."),
    b("Notify HomeShield in writing within thirty (30) days of the transfer."),
    gap(),
    b("HomeShield Appliance Care, PO Box 4410, Reno, Nevada 89505"),
  ],
];

// ---------------------------------------------------------------------------
// The promise this script keeps: every quote in lib/ai/mock.ts is really in
// the document, on the page the fixture names (1-based).
// ⚠️ Keep in step with MOCK_LEASE_EXTRACTION / MOCK_WARRANTY_EXTRACTION in
//    lib/ai/mock.ts and their copy in supabase/functions/process-extraction-job.
// ---------------------------------------------------------------------------

const REQUIRED_QUOTES = {
  "sample-lease.pdf": [
    [1, "Monthly rent of $1,850.00"],
    [1, "due on the first (1st) day of each month"],
    [1, "commencing September 1, 2026"],
    [1, "ending August 31, 2027"],
    [2, "security deposit of $1,850.00"],
    [2, "$75 late fee after a five (5) day grace period"],
    [3, "sixty (60) days written notice"],
    [3, "one (1) cat"],
    [3, "Smoking is strictly prohibited"],
    [3, "water and trash included"],
    [1, "Birchwood Property Holdings LLC"],
    [1, "Jordan Reyes"],
  ],
  "sample-warranty.pdf": [
    [1, "HomeShield Appliance Care"],
    [1, "Policy No. HS-2048-8812"],
    [1, "effective January 15, 2026"],
    [1, "through January 14, 2029"],
    [2, "compressor, sealed system, and electronic controls,"],
    [2, "including labor"],
    [2, "excludes cosmetic damage, door seals, and damage from misuse"],
    [3, "call 1-800-555-0142"],
    [3, "claims.homeshield.example"],
  ],
};

function checkQuotes(fileName, pages) {
  for (const [page, quote] of REQUIRED_QUOTES[fileName]) {
    const lines = pages[page - 1] ?? [];
    const found = lines.some((entry) => entry.text.includes(quote));
    if (!found) {
      throw new Error(
        `${fileName}: page ${page} does not contain the quote "${quote}" on a ` +
          "single line — the lib/ai/mock.ts fixture would be citing text that " +
          "is not there.",
      );
    }
  }
}

async function writePdf(fileName, pages, subject) {
  checkQuotes(fileName, pages);

  const pdf = await PDFDocument.create();
  pdf.setTitle(subject);
  pdf.setSubject(subject);
  pdf.setProducer("HomeOS fixture generator");
  pdf.setCreator("supabase/seed/fixtures/generate-fixtures.mjs");
  // Fixed timestamps keep regenerated files byte-identical, so a rebuild does
  // not show up as a meaningless diff.
  const epoch = new Date("2026-08-01T00:00:00Z");
  pdf.setCreationDate(epoch);
  pdf.setModificationDate(epoch);

  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fontFor = (style) => (style === "b" ? body : bold);
  const sizeFor = (style) =>
    style === "t"
      ? SIZES.title
      : style === "s"
        ? SIZES.subtitle
        : style === "h"
          ? SIZES.heading
          : SIZES.body;

  pages.forEach((lines, index) => {
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let y = PAGE_HEIGHT - MARGIN;

    for (const entry of lines) {
      if (entry.style === "_") {
        y -= LINE_HEIGHT * 0.6;
        continue;
      }
      const font = fontFor(entry.style);
      const size = sizeFor(entry.style);
      const width = font.widthOfTextAtSize(entry.text, size);
      if (width > TEXT_WIDTH) {
        throw new Error(
          `${fileName}: line is ${Math.round(width)}pt wide and would wrap ` +
            `(max ${TEXT_WIDTH}pt): "${entry.text}"`,
        );
      }
      page.drawText(entry.text, {
        x: MARGIN,
        y,
        size,
        font,
        color: entry.style === "s" ? FAINT : INK,
      });
      y -= entry.style === "t" ? LINE_HEIGHT * 1.4 : LINE_HEIGHT;
    }

    const footer = `Page ${index + 1} of ${pages.length}`;
    page.drawText(footer, {
      x: MARGIN,
      y: MARGIN - 24,
      size: SIZES.footer,
      font: body,
      color: FAINT,
    });
  });

  const bytes = await pdf.save();
  const target = join(HERE, fileName);
  await mkdir(HERE, { recursive: true });
  await writeFile(target, bytes);
  return { target, pages: pages.length, bytes: bytes.length };
}

const written = [
  await writePdf(
    "sample-lease.pdf",
    LEASE_PAGES,
    "Sample residential lease — HomeOS extraction fixture",
  ),
  await writePdf(
    "sample-warranty.pdf",
    WARRANTY_PAGES,
    "Sample appliance warranty — HomeOS extraction fixture",
  ),
];

for (const file of written) {
  console.log(`wrote ${file.target} (${file.pages} pages, ${file.bytes} bytes)`);
}
