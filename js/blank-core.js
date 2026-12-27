// Blank-page detection shared by Remove Blank Pages and the workflow step.
// A page is measured by rendering it small: the share of "ink" (pixels well
// below the page's own paper tone) plus how much text it has.
import { renderPage } from './pdf-kit.js';

/** Ink share and characters of text allowed on a "blank" page. */
export const LEVELS = {
  strict: { ink: 0.0006, chars: 0 },
  normal: { ink: 0.004, chars: 3 }, // a lone page number still counts as blank
  loose: { ink: 0.015, chars: 12 }, // faint bleed-through, "Page 4 of 9"
};

/**
 * Share of "ink" on a rendered page: pixels clearly darker than the paper.
 * The outer 6% is ignored (scanner edges, punch holes, shadows) and the
 * paper tone is taken from the page itself so grey scans still read as empty.
 */
export function inkShare(canvas) {
  const { width: w, height: h } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const mx = Math.floor(w * 0.06);
  const my = Math.floor(h * 0.06);
  const hist = new Uint32Array(256);
  const lum = new Uint8Array((w - 2 * mx) * (h - 2 * my));
  let k = 0;
  for (let y = my; y < h - my; y++) {
    for (let x = mx; x < w - mx; x++) {
      const i = (y * w + x) * 4;
      const l = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000 | 0;
      lum[k++] = l;
      hist[l]++;
    }
  }
  // Paper = the median brightness; ink = anything well below it.
  let acc = 0;
  let paper = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= k / 2) { paper = v; break; } }
  const cut = Math.min(200, paper - 55);
  let dark = 0;
  for (let i = 0; i < k; i++) if (lum[i] < cut) dark++;
  return k ? dark / k : 0;
}

/** Measure one pdf.js page: {ink, chars, canvas} (canvas 260 px wide). */
export async function measurePage(pg) {
  const text = await pg.getTextContent().catch(() => ({ items: [] }));
  const chars = text.items.reduce((n, it) => n + (it.str || '').replace(/\s+/g, '').length, 0);
  const vp = pg.getViewport({ scale: 1 });
  const canvas = await renderPage(pg, 260 / vp.width);
  return { ink: inkShare(canvas), chars, canvas };
}

/** Is a measured page blank at this level ('strict' | 'normal' | 'loose')? */
export function isBlank(m, sens) {
  const L = LEVELS[sens] || LEVELS.normal;
  return m.ink <= L.ink && m.chars <= L.chars;
}
