// Server-side PDFs with Tamil shaping (7.2): Tamil runs use an embedded Noto Sans Tamil font, Latin runs Helvetica.
import path from "node:path";
import PDFDocument from "pdfkit";

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
const TAMIL = /[஀-௿]/;

export function newDoc(): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: "DOJO DESK", Producer: "DOJO DESK" } });
  doc.registerFont("ta", path.join(FONT_DIR, "noto-sans-tamil-tamil-400-normal.woff"));
  doc.registerFont("ta-b", path.join(FONT_DIR, "noto-sans-tamil-tamil-700-normal.woff"));
  return doc;
}

export function toBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

/** Writes text that may mix Tamil and Latin, switching fonts per run. */
export function mixed(doc: PDFKit.PDFDocument, text: string, opts: PDFKit.Mixins.TextOptions & { bold?: boolean; size?: number; x?: number; y?: number } = {}) {
  const { bold, size, x, y, ...o } = opts;
  if (size) doc.fontSize(size);
  const runs = String(text).split(/([஀-௿‌‍]+(?:\s+[஀-௿‌‍]+)*)/).filter((r) => r.length);
  if (!runs.length) runs.push(" ");
  runs.forEach((r, i) => {
    doc.font(TAMIL.test(r) ? (bold ? "ta-b" : "ta") : bold ? "Helvetica-Bold" : "Helvetica");
    const last = i === runs.length - 1;
    if (i === 0 && x !== undefined) doc.text(r, x, y, { ...o, continued: !last });
    else doc.text(r, { ...o, continued: !last });
  });
}

export const rs = (paise: number) => "Rs. " + (Number(paise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
