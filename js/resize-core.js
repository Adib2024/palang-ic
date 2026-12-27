// Put every page of a PDF on one paper size (A4, Letter…), keeping text and
// drawings sharp: each page is embedded as a vector form, scaled and centred.
import { loadPdfLib } from './pdf-kit.js';

const MM = 72 / 25.4;
/** Paper sizes in points, portrait. */
export const PAPERS = {
  a4: [595.28, 841.89],
  a5: [419.53, 595.28],
  a3: [841.89, 1190.55],
  letter: [612, 792],
  legal: [612, 1008],
};

/**
 * Where a page of (display) size w×h goes on the sheet.
 * @param {{paper:string, orient:'auto'|'portrait'|'landscape', fit:'fit'|'fill', margin:number}} o margin in mm
 * @returns {{W:number, H:number, s:number, x:number, y:number}} sheet size, scale, bottom-left of the placed page
 */
export function layout(w, h, o) {
  let [W, H] = PAPERS[o.paper] || PAPERS.a4;
  const landscape = o.orient === 'landscape' || (o.orient === 'auto' && w > h);
  if (landscape) [W, H] = [H, W];
  const m = Math.max(0, o.margin || 0) * MM;
  const bw = Math.max(1, W - 2 * m);
  const bh = Math.max(1, H - 2 * m);
  const s = o.fit === 'fill' ? Math.max(bw / w, bh / h) : Math.min(bw / w, bh / h);
  return { W, H, s, x: (W - w * s) / 2, y: (H - h * s) / 2 };
}

/**
 * @param {Uint8Array} bytes
 * @param {{paper:string, orient:string, fit:string, margin:number}} o
 * @returns {Promise<Uint8Array>}
 */
export async function resizePdf(bytes, o) {
  const L = await loadPdfLib();
  const src = await L.PDFDocument.load(bytes, { updateMetadata: false });
  const out = await L.PDFDocument.create();
  const pages = src.getPages();
  for (const pg of pages) {
    const box = pg.getCropBox();
    const emb = await out.embedPage(pg, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
    const rot = ((pg.getRotation().angle % 360) + 360) % 360;
    const turned = rot === 90 || rot === 270;
    const w = turned ? box.height : box.width;
    const h = turned ? box.width : box.height;
    const { W, H, s, x, y } = layout(w, h, o);
    const sheet = out.addPage([W, H]);
    // The embedded form is unrotated; turn it so it looks the way the page
    // was shown (a /Rotate of 90 means clockwise on screen).
    const bw = box.width * s;
    const bh = box.height * s;
    const at = rot === 90 ? { x, y: y + bw, r: -90 }
      : rot === 180 ? { x: x + bw, y: y + bh, r: 180 }
        : rot === 270 ? { x: x + bh, y, r: 90 }
          : { x, y, r: 0 };
    sheet.drawPage(emb, { x: at.x, y: at.y, xScale: s, yScale: s, rotate: L.degrees(at.r) });
  }
  const title = src.getTitle();
  if (title) out.setTitle(title);
  return out.save();
}
