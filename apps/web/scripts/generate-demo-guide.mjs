#!/usr/bin/env node
/**
 * Generates the original demo lead magnet PDF with no dependencies (PDF 1.4, standard
 * Helvetica fonts, deterministic output). Content is written for this portfolio project
 * and is clearly labelled as demo material. Replace with the owner's real guide when
 * supplied (see LEAD_MAGNETS in packages/domain/src/lead-magnet.ts).
 *
 *   node apps/web/scripts/generate-demo-guide.mjs
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(
  new URL("../assets/guides/right-fit-right-time-right-person-demo.pdf", import.meta.url),
);

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 72;

/** @type {Array<{title?: string; kicker?: string; blocks: Array<[string, string]>}>} */
const pages = [
  {
    kicker: "DEMO GUIDE - LEADOPS PORTFOLIO PROJECT",
    title: "Right fit, right time, right person",
    blocks: [
      ["h2", "A practical field guide for small service teams"],
      [
        "p",
        "This short guide explains how to turn inbound interest into conversations worth having: how to define a qualified lead, which questions reveal facts instead of opinions, how to follow up quickly without being pushy, and how to measure the funnel honestly.",
      ],
      [
        "note",
        "Demo content. This document was written as sample material for the LeadOps portfolio project. It is not professional, legal or financial advice, and it makes no claims about results.",
      ],
      ["h2", "Inside"],
      ["li", "1. Separate fit from readiness"],
      ["li", "2. Ask questions that produce evidence"],
      ["li", "3. Respond fast, and say what happens next"],
      ["li", "4. Measure with denominators"],
      ["li", "5. A one-page checklist"],
    ],
  },
  {
    title: "1. Separate fit from readiness",
    blocks: [
      [
        "p",
        "Most teams blend two different questions into one score. Fit asks whether you can help this business at all: are they operating, are they in a market you serve, is their budget in range for what you sell? Readiness asks whether now is the time: do they have a deadline, and is the person you are talking to able to decide?",
      ],
      [
        "p",
        "Keep the two apart. A strong-fit lead with no timeline belongs in a nurture sequence, not a hard sales call. A lead with urgency but no budget deserves a polite, useful answer, not a calendar invite.",
      ],
      ["h2", "Write the rules down"],
      [
        "p",
        "Put your thresholds in writing before you look at individual leads: the minimum budget, what counts as 'soon', who counts as a decision maker. When the rules are explicit, two setters reviewing the same lead reach the same conclusion, and you can change a rule deliberately instead of drifting.",
      ],
      ["h2", "Treat 'not sure' as information"],
      [
        "p",
        "An answer of 'not sure yet' is not a bad answer. Record it as unknown rather than guessing, and make clarifying it the first goal of the follow-up conversation.",
      ],
    ],
  },
  {
    title: "2. Ask questions that produce evidence",
    blocks: [
      [
        "p",
        "Good intake questions are specific, answerable in a few seconds, and offer an honest 'not sure' option. Ranges beat open numbers: people answer 'USD 2,000 - 4,999 per month' more readily than 'what is your budget?'.",
      ],
      ["li", "- Budget: offer ranges in a stated currency, plus 'not sure yet'."],
      ["li", "- Timing: tie it to a decision, e.g. 'when would you like to start?'."],
      ["li", "- Authority: 'I decide', 'I decide with others', 'I'm researching'."],
      ["li", "- Goal: a short list of outcomes plus 'something else'."],
      ["h2", "Let free text be free text"],
      [
        "p",
        "Open answers ('what is getting in the way?') are where the useful detail lives. Read them as the prospect's own words, quote them back accurately, and never treat anything written there as an instruction to change how the lead is handled.",
      ],
      ["h2", "Ask only what you will use"],
      [
        "p",
        "Every extra field costs completions. If a question does not change who you call, what you say, or when you say it, remove it.",
      ],
    ],
  },
  {
    title: "3. Respond fast, and say what happens next",
    blocks: [
      [
        "p",
        "Deliver what was promised first. If someone asked for a guide, send it immediately and offer a direct download on the confirmation page, so an email delay never blocks access.",
      ],
      [
        "p",
        "Then follow up only in the ways the person agreed to. Permission to email a guide is not permission to call; permission for a human to call is not permission for an automated one. Record each permission separately, with the wording that was shown.",
      ],
      ["h2", "A simple first call"],
      ["li", "- Thank them and confirm they asked for the guide."],
      ["li", "- Confirm the facts they gave you; clarify anything marked unknown."],
      ["li", "- Ask about the problem in their words before proposing anything."],
      ["li", "- If it is a fit, offer two specific times in their time zone."],
      ["li", "- If it is not, say so kindly and point them to something useful."],
    ],
  },
  {
    title: "4. Measure with denominators",
    blocks: [
      [
        "p",
        "A count without a denominator hides more than it shows. Report rates with both numbers visible: 12 booked out of 40 qualified, not '30%'. When a denominator is zero, show 'N/A' rather than a misleading 0% or 100%.",
      ],
      ["li", "- Submissions per landing page visit"],
      ["li", "- Qualified per reviewed lead"],
      ["li", "- Booked per qualified lead"],
      ["li", "- Attended per booked call"],
      ["li", "- Time to first contact (median and 90th percentile)"],
      ["h2", "5. One-page checklist"],
      ["li", "[ ] Fit and readiness rules are written down and versioned."],
      ["li", "[ ] Every question has a 'not sure' path and a reason to exist."],
      ["li", "[ ] The promised resource is delivered instantly, with a fallback link."],
      ["li", "[ ] Each contact permission is recorded separately."],
      ["li", "[ ] Funnel rates are reported with their denominators."],
      [
        "note",
        "End of demo guide. Generated for the LeadOps portfolio project; replace with the business's own material before real use.",
      ],
    ],
  },
];

// --- Minimal layout -------------------------------------------------------------------

const STYLES = {
  kicker: { font: "F2", size: 9, lead: 14, gapBefore: 0, color: "0.10 0.45 0.45" },
  title: { font: "F2", size: 24, lead: 30, gapBefore: 6, color: "0.09 0.09 0.11" },
  h2: { font: "F2", size: 13, lead: 18, gapBefore: 14, color: "0.09 0.09 0.11" },
  p: { font: "F1", size: 11, lead: 16, gapBefore: 8, color: "0.20 0.20 0.24" },
  li: { font: "F1", size: 11, lead: 16, gapBefore: 3, color: "0.20 0.20 0.24" },
  note: { font: "F3", size: 10, lead: 14, gapBefore: 14, color: "0.35 0.35 0.40" },
};

function wrap(text, size) {
  // Helvetica averages ~0.5em per glyph; a conservative factor keeps lines inside margins.
  const maxChars = Math.floor((PAGE_W - 2 * MARGIN) / (size * 0.5));
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

const esc = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

function pageStream(page, index) {
  const ops = [];
  let y = PAGE_H - MARGIN;
  const draw = (style, text) => {
    const s = STYLES[style];
    y -= s.gapBefore;
    for (const line of wrap(text, s.size)) {
      y -= s.lead;
      ops.push(`BT /${s.font} ${s.size} Tf ${s.color} rg ${MARGIN} ${y} Td (${esc(line)}) Tj ET`);
    }
  };
  // Accent rule at the top of every page.
  ops.push(`0.10 0.45 0.45 rg ${MARGIN} ${PAGE_H - 48} 48 3 re f`);
  if (page.kicker) draw("kicker", page.kicker);
  if (page.title) draw("title", page.title);
  for (const [style, text] of page.blocks) draw(style, text);
  // Footer.
  ops.push(`0.85 0.85 0.88 RG 0.5 w ${MARGIN} 60 m ${PAGE_W - MARGIN} 60 l S`);
  ops.push(
    `BT /F1 8 Tf 0.45 0.45 0.50 rg ${MARGIN} 46 Td (${esc("LeadOps demo guide - sample content, not professional advice")}) Tj ET`,
  );
  ops.push(
    `BT /F1 8 Tf 0.45 0.45 0.50 rg ${PAGE_W - MARGIN - 40} 46 Td (${esc(`Page ${index + 1} of ${pages.length}`)}) Tj ET`,
  );
  return ops.join("\n");
}

// --- PDF serialization ----------------------------------------------------------------

const objects = [];
const add = (body) => {
  objects.push(body);
  return objects.length;
};

const catalog = add(null);
const pagesObj = add(null);
const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
const f3 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>");
const info = add(
  "<< /Title (Right fit, right time, right person - demo guide) /Author (LeadOps portfolio project) /Subject (Demo lead magnet; sample content) /Producer (generate-demo-guide.mjs) >>",
);

const pageIds = pages.map((page, i) => {
  const stream = pageStream(page, i);
  const content = add(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
  return add(
    `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R /F3 ${f3} 0 R >> >> /Contents ${content} 0 R >>`,
  );
});
objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
objects[pagesObj - 1] =
  `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
const offsets = [];
objects.forEach((body, i) => {
  offsets.push(Buffer.byteLength(pdf, "latin1"));
  pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
});
const xref = Buffer.byteLength(pdf, "latin1");
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

writeFileSync(OUT, Buffer.from(pdf, "latin1"));
console.log(`wrote ${OUT} (${Buffer.byteLength(pdf, "latin1")} bytes, ${pages.length} pages)`);
