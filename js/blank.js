// Remove Blank Pages: find pages with (almost) nothing on them — typical of
// double-sided scans — let the user check the picks, then save the rest.
// Pages are rendered and measured in this tab; nothing is uploaded.
import { initPage } from './page.js';
import { t } from './i18n.js';
import { openForRender, renderPage, isPdf, formatSize, safeName, download, shareOrDownload, openErrorKey } from './pdf-kit.js';
import { card, bindFileDrop, buildFromPages } from './pdf-pages.js';
import * as store from './storage.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

/** Ink share (dark pixels) and characters of text allowed on a "blank" page. */
export const LEVELS = {
  strict: { ink: 0.0006, chars: 0 },
  normal: { ink: 0.004, chars: 3 }, // a lone page number still counts as blank
  loose: { ink: 0.015, chars: 12 }, // faint bleed-through, "Page 4 of 9"
};
const settings = { sens: 'normal', ...store.load('blank', {}) };

let input = null; // {name, bytes, doc, pages}
/** @type {{index:number, ink:number, chars:number, thumb:string, remove:boolean}[]} */
let pages = [];
let scanning = 0; // generation counter: a new file stops an old scan
let ready = false;

const page = initPage(() => { if (ready) render(); });
const tr = (key, vars) => t(page.lang(), key, vars);
const setStatus = (msg) => { $('#status').textContent = msg || ''; };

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

const isBlank = (p) => { const L = LEVELS[settings.sens] || LEVELS.normal; return p.ink <= L.ink && p.chars <= L.chars; };

function applyLevel() {
  pages.forEach((p) => { p.remove = isBlank(p); });
  render();
}

async function openFile(list) {
  const file = [...list].find(isPdf);
  if (!file) { setStatus(tr('pdfOpenError')); return; }
  const gen = ++scanning;
  setStatus(tr('pdfLoading'));
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await openForRender(bytes);
    if (input) input.doc.destroy();
    pages.forEach((p) => p.thumb && URL.revokeObjectURL(p.thumb));
    input = { name: file.name, bytes, doc, pages: doc.numPages };
    pages = [];
    const base = safeName(file.name, 'dokumen').replace(/-tanpa-kosong$/, '');
    $('#fileName').value = `${base}-tanpa-kosong`;
    render();
    for (let i = 0; i < doc.numPages; i++) {
      if (gen !== scanning) return;
      setStatus(tr('blScanning', { i: i + 1, n: doc.numPages }));
      const pg = await doc.getPage(i + 1);
      const text = await pg.getTextContent().catch(() => ({ items: [] }));
      const chars = text.items.reduce((n, it) => n + (it.str || '').replace(/\s+/g, '').length, 0);
      const vp = pg.getViewport({ scale: 1 });
      const canvas = await renderPage(pg, 260 / vp.width);
      const ink = inkShare(canvas);
      const thumb = await new Promise((r) => canvas.toBlob((b) => r(b ? URL.createObjectURL(b) : ''), 'image/jpeg', 0.75));
      pg.cleanup();
      const p = { index: i, ink, chars, thumb, remove: false };
      p.remove = isBlank(p);
      pages.push(p);
      render();
    }
    setStatus('');
  } catch (err) {
    input = null;
    pages = [];
    setStatus(`${file.name}: ${tr(openErrorKey(err))}`);
  }
  render();
}

function render() {
  $('#toolLayout').classList.toggle('is-empty', !input);
  if (input) {
    $('#docTitle').textContent = input.name;
    $('#docMeta').textContent = `${tr('pdfPagesN', { n: input.pages })} · ${formatSize(input.bytes.length)}`;
  }
  const grid = $('#pageGrid');
  grid.textContent = '';
  pages.forEach((p) => {
    const toggle = () => { p.remove = !p.remove; render(); };
    const li = card({
      index: p.index,
      thumb: p.thumb,
      number: String(p.index + 1),
      selected: p.remove,
      onToggle: toggle,
      selectLabel: tr('blToggle', { n: p.index + 1 }),
      caption: p.remove ? tr('blWillRemove') : isBlank(p) ? tr('blKeptBlank') : '',
    });
    li.classList.toggle('to-remove', p.remove);
    grid.appendChild(li);
  });
  const n = pages.filter((p) => p.remove).length;
  $('#pageCount').textContent = String(pages.length);
  const done = input && pages.length === input.pages;
  $('#blSummary').textContent = !input ? '' : !done ? tr('blScanningShort') : n ? tr('blFound', { n, keep: pages.length - n }) : tr('blNoneFound');
  $('#markNone').hidden = !n;
  const can = done && pages.length - n > 0;
  $('#savePdf').disabled = !can;
  $('#sharePdf').disabled = !can;
}

/** Build the PDF without the marked pages. */
export async function buildOutput() {
  const keep = pages.filter((p) => !p.remove).map((p) => ({ src: 1, index: p.index, rotation: 0 }));
  if (!keep.length) throw new Error('empty');
  const bytes = await buildFromPages(keep, new Map([[1, input.bytes]]));
  return new File([bytes], `${safeName($('#fileName').value, 'dokumen')}.pdf`, { type: 'application/pdf' });
}

let busy = false;
async function exportPdf(share) {
  if (busy || !input) return;
  busy = true;
  setStatus(tr('working'));
  try {
    const file = await buildOutput();
    const removed = pages.filter((p) => p.remove).length;
    const done = tr('blDone', { n: removed, pages: pages.length - removed, size: formatSize(file.size) });
    if (share) {
      const how = await shareOrDownload(file);
      setStatus(how === 'cancelled' ? '' : how === 'downloaded' ? `${tr('shareFallback')} ${done}` : done);
    } else {
      download(file);
      setStatus(done);
    }
  } catch (err) {
    setStatus(err && err.message === 'empty' ? tr('orgNothing') : tr(openErrorKey(err)));
  } finally {
    busy = false;
    render();
  }
}

$$('input[name="blSens"]').forEach((r) => {
  r.checked = r.value === settings.sens;
  r.addEventListener('change', () => {
    if (!r.checked) return;
    settings.sens = r.value;
    store.save('blank', settings);
    applyLevel();
  });
});
$('#markNone').addEventListener('click', () => { pages.forEach((p) => { p.remove = false; }); render(); });
$('#savePdf').addEventListener('click', () => exportPdf(false));
$('#sharePdf').addEventListener('click', () => exportPdf(true));
$('#pickFiles').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; openFile(f); });
$('#another').addEventListener('click', () => $('#pickFiles').click());
bindFileDrop($('#dropzone'), openFile);
ready = true;
render();

// Exposed for the automated test only.
window.__blank = { openFile, buildOutput, settings, get pages() { return pages; } };
