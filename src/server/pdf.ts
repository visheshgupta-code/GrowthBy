import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { brandName } from "../brand";

function wrap(line: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let current = "";
  const safe = line
    .replace(/[₹]/g, "INR ")
    .replace(/[−–—]/g, "-")
    .replace(/×/g, "x")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "");
  for (const word of safe
    .split(/ +/)
    .flatMap((word) => word.match(/.{1,75}/g) ?? [""])) {
    const next = current ? current + " " + word : word;
    if (font.widthOfTextAtSize(next, size) > width && current) {
      lines.push(current);
      current = word;
    } else current = next;
  }
  return [...lines, current];
}

export async function memoPdf(text: string) {
  const document = await PDFDocument.create();
  document.setTitle(brandName + " | Valuation Memorandum");
  const normal = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const green = rgb(0.09, 0.32, 0.26);
  const ink = rgb(0.12, 0.18, 0.16);
  let page = document.addPage([595, 842]);
  let y = 0;
  const start = () => {
    page.drawText(brandName.toUpperCase() + " / RESEARCH MEMORANDUM", {
      x: 48,
      y: 795,
      font: bold,
      size: 10,
      color: green,
    });
    page.drawLine({
      start: { x: 48, y: 782 },
      end: { x: 547, y: 782 },
      thickness: 0.6,
      color: green,
    });
    page.drawText(String(document.getPageCount()), {
      x: 535,
      y: 39,
      font: normal,
      size: 9,
      color: green,
    });
    y = 752;
  };
  start();
  for (const line of text.split("\n")) {
    const heading = line.startsWith("#");
    const size = line.startsWith("# ") ? 19 : heading ? 13 : 10.5;
    const font = heading ? bold : normal;
    for (const part of wrap(line.replace(/^#+ /, ""), font, size, 490)) {
      if (y < 65) {
        page = document.addPage([595, 842]);
        start();
      }
      if (part)
        page.drawText(part, {
          x: 48,
          y,
          font,
          size,
          color: heading ? green : ink,
        });
      y -= part ? size + 5 : 7;
    }
  }
  return Uint8Array.from(await document.save()).buffer;
}
