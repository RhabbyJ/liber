import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb, setLineWidth, setStrokingColor, setTextRenderingMode, TextRenderingMode, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { isText, openWords, sellerRows } from "../../components/loi/fields";
import { glanceLine } from "../../components/loi/glance";
import { signed } from "../../components/loi/sums";
import { isAgreed } from "../../components/loi/types";
import { WORDMARK_BOX, WORDMARK_DOORS, WORDMARK_LETTERS } from "../../lib/brand";
import { date, exactMoney, plainSpaces } from "../../lib/format";
import { placeText } from "../../lib/home-text";
import { AppError, notFound } from "../core/errors";
import { readExchange, type LetterView, type ShownVersion } from "./read";

/**
 * The terms both agreed on, on paper: the same for both, to pass on. Or what they come to for whoever asks, which is a file
 * of its own, so that nobody passes it on by mistake. Made when somebody asks for it and never stored.
 */
export async function alignedPdf(viewerId: string, letterId: string, part: "costs" | "letter" = "letter") {
  const letter = await readExchange(viewerId, letterId);
  if (!isAgreed(letter.state) || !letter.shown) throw new AppError("NOT_ALIGNED", "The PDF is ready once you both agree on the terms.", { status: 409 });
  const home = letter.home.name.normalize("NFKD").replace(/[^\w -]+/g, "").trim();
  return part === "costs" ? { bytes: await costsPdf(letter, letter.shown), name: `Only for you, ${home}.pdf` } : { bytes: await letterPdf(letter, letter.shown), name: `LiberDoor LOI ${home}.pdf` };
}

// US letter, in points.
const WIDTH = 612;
const HEIGHT = 792;
const MARGIN = 56;
const BOTTOM = 72;
const FULL = WIDTH - 2 * MARGIN;
/** Where the answers begin, to the right of their labels. */
const ANSWERS = 172;

// --ink, --ink-soft, --line and --green of the site.
const fromHex = (hex: number) => rgb((hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
const INK = fromHex(0x111116);
const SOFT = fromHex(0x4f4f59);
const LINE = fromHex(0xdfdfe5);
const GREEN = fromHex(0x78c457);

async function newDocument(title: string, subject: string, at: Date) {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  const font = await document.embedFont(await fontFile(), { customName: "LiberDejaVuSans", features: { liga: false }, subset: true });
  document.setTitle(title);
  document.setSubject(subject);
  for (const set of [document.setAuthor, document.setCreator, document.setProducer]) set.call(document, "LiberDoor");
  document.setCreationDate(at);
  document.setModificationDate(at);
  return { document, paper: paperOf(document, font) };
}

/** The same for both, whoever asks for it. */
export async function letterPdf(letter: LetterView, shown: ShownVersion) {
  const { home, letterId, outcome, role, seller } = letter;
  const { by, glance, number, open, parts, price, sentAt } = shown;
  const agreed = new Date(outcome!.agreedAt);
  const { document, paper } = await newDocument(`Letter of intent, ${home.name}`, "Not an offer, a contract or a signature", agreed);

  const author = (by === "you") === (role === "BUYER") ? "buyer" : "seller";
  paper.write("Terms aligned", { bold: true, size: 22 });
  paper.write(home.address ? `${home.name}, ${placeText(home)}` : home.name, { bold: true, gap: 6, size: 11 });
  paper.write(`Version ${number} of this letter of intent, submitted by the ${author} on ${date(sentAt)} and agreed to by the ${author === "buyer" ? "seller" : "buyer"} on ${date(agreed)}.`, { color: SOFT, gap: 2 });
  paper.write("Both want the same terms, written down here for whoever prepares the purchase agreement. This letter is not an offer, a contract, a signature, an escrow instruction or a request for payment.", { color: SOFT, gap: 10 });
  paper.write(exactMoney(price), { bold: true, gap: 14, size: 18 });
  paper.write(glanceLine(glance).join("  ·  "), { color: SOFT, gap: 2 });
  for (const { rows, title } of parts) {
    const lines = rows.filter(({ key }) => key !== "price");
    if (!lines.length) continue;
    paper.heading(title);
    paper.rows(lines);
  }
  paper.heading("The seller");
  if (seller) paper.rows(sellerRows(seller));
  paper.write(seller ? "Added by the seller after both had agreed. It is not part of the terms." : "The seller has not added a legal name yet.", { color: SOFT, gap: seller ? 6 : 0, size: seller ? 9 : 10 });
  if (open.length) {
    paper.heading("Not discussed yet");
    for (const words of openWords(open, "The seller")) paper.write(words);
  }
  paper.write(`Letter ${letterId}`, { color: SOFT, gap: 24, size: 8 });
  if (paper.unprintable()) paper.write("Some characters of this letter can't be printed and show as □ here. The letter on LiberDoor has them.", { color: SOFT, gap: 2, size: 8 });
  const pages = document.getPages();
  pages.forEach((page, index) => paper.foot(page, "Not an offer, a contract or a signature", `${index + 1} of ${pages.length}`));
  return document.save();
}

/** What the letter comes to for one of the two. The other one's never leaves the server for them. */
export async function costsPdf({ home, outcome }: LetterView, { price, sums: { after, beside, label, lines, notes, total } }: ShownVersion) {
  // The very first letters had no sums.
  if (total === null) throw notFound();
  const { document, paper } = await newDocument(`${label}, ${home.name}`, "Only for you", new Date(outcome!.agreedAt));
  paper.write(label, { bold: true, size: 22 });
  paper.write(home.address ? `${home.name}, ${placeText(home)}` : home.name, { bold: true, gap: 6, size: 11 });
  paper.write(`At ${exactMoney(price)}. Nobody else has this page.`, { color: SOFT, gap: 2 });
  paper.write("", { gap: 4 });
  paper.sums(lines.map(({ cents, label: name, note }) => (cents === null ? { amount: "Not known", label: name } : { amount: signed(cents), label: name, note })), { amount: signed(total), label });
  const next = beside.map((words) => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`);
  for (const words of [...next, ...after, ...notes, "These are estimates, not a closing statement."]) paper.write(words, { color: SOFT, gap: 4 });
  for (const page of document.getPages()) paper.foot(page, "Only for you", "");
  return document.save();
}

type Style = { bold?: boolean; color?: RGB; size?: number };

/** Writes from top to bottom and turns the page when it is full. */
function paperOf(document: PDFDocument, font: PDFFont) {
  const known = new Set(font.getCharacterSet());
  let missing = false;
  let page: PDFPage;
  let y = 0;

  /** What the font has no picture for becomes a box, and the letter says so. Signs nobody sees are left out. */
  const printable = (text: string) => Array.from(text.replace(/\r\n?/g, "\n").replace(/(?!\s)[\p{Cc}\p{Cf}]/gu, ""), (sign) => {
    if (known.has(sign.codePointAt(0)!) || /\s/.test(sign)) return sign;
    missing = true;
    return "□";
  }).join("");
  const lines = (text: string, size: number, width: number) => wrapText(printable(text), (part) => font.widthOfTextAtSize(part, size), width);
  const draw = (text: string, x: number, { bold, color = INK, size = 10 }: Style = {}) => {
    // The font comes in one weight. A thin outline in the same color makes the strong one.
    if (bold) page.pushOperators(setTextRenderingMode(TextRenderingMode.FillAndOutline), setLineWidth(size * 0.035), setStrokingColor(color));
    page.drawText(text, { color, font, size, x, y });
    if (bold) page.pushOperators(setTextRenderingMode(TextRenderingMode.Fill));
  };
  const rule = (height: number) => page.drawLine({ color: LINE, end: { x: WIDTH - MARGIN, y: height }, start: { x: MARGIN, y: height }, thickness: 0.7 });
  const turn = () => {
    page = document.addPage([WIDTH, HEIGHT]);
    const scale = 16 / WORDMARK_BOX.height;
    const logo = { scale, x: MARGIN - WORDMARK_BOX.x * scale, y: HEIGHT - 41 + WORDMARK_BOX.y * scale };
    page.drawSvgPath(WORDMARK_LETTERS, { ...logo, color: INK });
    page.drawSvgPath(WORDMARK_DOORS, { ...logo, color: GREEN });
    y = HEIGHT - 84;
    return page;
  };
  /** Turns the page unless this much still fits on it. */
  const keep = (height: number) => (y - height < BOTTOM ? Boolean(turn()) : false);
  const down = (height: number) => { keep(height); y -= height; };

  const write = (text: string, { gap = 0, size = 10, ...style }: Style & { gap?: number } = {}) => {
    y -= gap;
    for (const line of lines(text, size, FULL)) {
      down(size * 1.5);
      draw(line, MARGIN, { ...style, size });
    }
  };

  turn();
  return {
    foot(sheet: PDFPage, left: string, right: string) {
      sheet.drawText(left, { color: SOFT, font, size: 8, x: MARGIN, y: 40 });
      sheet.drawText(right, { color: SOFT, font, size: 8, x: WIDTH - MARGIN - font.widthOfTextAtSize(right, 8), y: 40 });
    },
    heading(text: string) {
      if (!keep(72)) y -= 18;
      write(text, { bold: true, size: 13 });
      y -= 4;
    },
    /** Long answers go on over the page. Nothing of a letter is cut. */
    rows(list: { label: string; note?: string; value: string }[]) {
      list.forEach(({ label, note, value }, index) => {
        const left = lines(label, 9.5, ANSWERS - 16);
        const right = [...lines(value, 10, FULL - ANSWERS).map((text) => ({ bold: !isText(value), text })), ...(note ? lines(note, 9, FULL - ANSWERS).map((text) => ({ color: SOFT, size: 9, text })) : [])];
        const height = Math.max(left.length, right.length);
        if (!keep(Math.min(height, 4) * 15 + 8) && index) rule(y - 7);
        y -= index ? 8 : 0;
        for (let at = 0; at < height; at++) {
          // The last line never stands alone on the next page.
          if (at === height - 2) keep(30);
          down(15);
          if (left[at]) draw(left[at]!, MARGIN, { color: SOFT, size: 9.5 });
          if (right[at]) draw(right[at]!.text, MARGIN + ANSWERS, right[at]);
        }
      });
    },
    sums(list: { amount: string; label: string; note?: string }[], total: { amount: string; label: string }) {
      const amount = (text: string, style?: Style) => draw(text, WIDTH - MARGIN - font.widthOfTextAtSize(text, style?.size ?? 10), style);
      for (const line of list) {
        down(20);
        draw(line.label, MARGIN);
        amount(line.amount);
        if (line.note) write(line.note, { color: SOFT, size: 8.5 });
      }
      rule(y - 10);
      y -= 10;
      down(20);
      draw(total.label, MARGIN, { bold: true });
      amount(total.amount, { bold: true });
      y -= 12;
    },
    unprintable: () => missing,
    write,
  };
}

/** Breaks a text into lines that fit. A word that is too long for a line of its own is split, never cut. */
export function wrapText(text: string, widthOf: (part: string) => number, width: number) {
  const result: string[] = [];
  for (const paragraph of text.split("\n")) {
    // What no-break spaces hold together, a date for example, breaks only when it is longer than a line.
    const words = paragraph.split(/[^\S\u00a0\u202f]+/).flatMap((word) => (widthOf(word) > width ? word.split(/\s+/) : plainSpaces(word)));
    let line = "";
    for (const word of words.filter(Boolean)) {
      if (widthOf(line ? `${line} ${word}` : word) <= width) {
        line = line ? `${line} ${word}` : word;
        continue;
      }
      if (line) result.push(line);
      line = "";
      for (const sign of word) {
        if (line && widthOf(line + sign) > width) {
          result.push(line);
          line = "";
        }
        line += sign;
      }
    }
    result.push(line);
  }
  return result;
}

let font: Promise<Buffer> | null = null;
/** Read once per server and beside this module, so it is never served as a file. next.config.mjs follows the path, so it stays written out. */
function fontFile() {
  return font ??= readFile(path.join(process.cwd(), "server/loi/fonts/DejaVuSans.ttf")).catch((error: unknown) => {
    font = null; // the next one tries again
    throw error;
  });
}
