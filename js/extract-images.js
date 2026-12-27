// Extract Images from PDF: take the pictures out of a PDF at the resolution
// they were stored in (not a screenshot of the page). pdf.js decodes them in
// this tab; nothing is uploaded.
import { initPage } from './page.js';
import { t } from './i18n.js';
import { loadPdfJs, openForRender, isPdf, formatSize, safeName, download, shareOrDownload, shareFiles, openErrorKey } from './pdf-kit.js';
import { card, bindFileDrop } from './pdf-pages.js';
import * as store from './storage.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const settings = { format: 'auto', small: false, ...store.load('extract', {}) };
const SMALL = 48; // px: below this on either side it is an icon, bullet or rule

let input = null; // {name, bytes, doc, pages}
/** @type {{page:number, n:number, w:number, h:number, alpha:boolean, canvas:HTMLCanvasElement, thumb:string, pick:boolean}[]} */
let images = [];
let scanning = 0;
let scanned = false; // every page looked at
let ready = false;

const page = initPage(() => { if (ready) render(); });
const tr = (key, vars) => t(page.lang(), key, vars);
const setStatus = (msg) => { $('#status').textContent = msg || ''; };

/** Turn a decoded pdf.js image into a canvas; null if the format is unknown. */
function toCanvas(img) {
  if (!img || !img.width || !img.height) return null;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d');
  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0);
    return c;
  }
  if (!img.data) return null;
  const out = ctx.createImageData(img.width, img.height);
  const d = out.data;
  const src = img.data;
  const n = img.width * img.height;
  if (img.kind === 3 || src.length === n * 4) { // RGBA
    d.set(src.subarray(0, n * 4));
  } else if (img.kind === 2 || src.length === n * 3) { // RGB
    for (let i = 0, j = 0; i < n; i++, j += 3) { d[i * 4] = src[j]; d[i * 4 + 1] = src[j + 1]; d[i * 4 + 2] = src[j + 2]; d[i * 4 + 3] = 255; }
  } else if (img.kind === 1) { // 1 bit per pixel, rows padded to a byte
    const row = (img.width + 7) >> 3;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const v = (src[y * row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
        const i = (y * img.width + x) * 4;
        d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
      }
    }
  } else return null;
  ctx.putImageData(out, 0, 0);
  return c;
}

/** Does the canvas have any see-through pixels? (then PNG keeps them) */
function hasAlpha(c) {
  const step = Math.max(1, Math.floor((c.width * c.height) / 40000));
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4 * step) if (d[i] < 250) return true;
  return false;
}

/** A cheap fingerprint so a logo repeated on every page is listed once. */
function fingerprint(c) {
  const s = document.createElement('canvas');
  s.width = 8;
  s.height = 8;
  const ctx = s.getContext('2d');
  ctx.drawImage(c, 0, 0, 8, 8);
  return `${c.width}x${c.height}:${Array.from(ctx.getImageData(0, 0, 8, 8).data, (v) => v >> 4).join('')}`;
}

const getObj = (pg, name) => new Promise((resolve) => {
  const store2 = name.startsWith('g_') ? pg.commonObjs : pg.objs;
  try { store2.get(name, resolve); } catch { resolve(null); }
});

async function openFile(list) {
  const file = [...list].find(isPdf);
  if (!file) { setStatus(tr('pdfOpenError')); return; }
  const gen = ++scanning;
  setStatus(tr('pdfLoading'));
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await openForRender(bytes);
    if (input) input.doc.destroy();
    images.forEach((im) => im.thumb && URL.revokeObjectURL(im.thumb));
    images = [];
    scanned = false;
    input = { name: file.name, bytes, doc, pages: doc.numPages };
    $('#fileName').value = `${safeName(file.name, 'dokumen')}-gambar`;
    render();
    const { OPS } = await loadPdfJs();
    const seen = new Set();
    for (let p = 1; p <= doc.numPages; p++) {
      if (gen !== scanning) return;
      setStatus(tr('exScanning', { i: p, n: doc.numPages }));
      const pg = await doc.getPage(p);
      const ops = await pg.getOperatorList();
      let n = 0;
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        let img = null;
        if (fn === OPS.paintImageXObject) img = await getObj(pg, ops.argsArray[i][0]);
        else if (fn === OPS.paintInlineImageXObject) img = ops.argsArray[i][0];
        else continue;
        const c = toCanvas(img);
        if (!c) continue;
        const key = fingerprint(c);
        if (seen.has(key)) continue;
        seen.add(key);
        n++;
        const alpha = hasAlpha(c);
        const thumb = await new Promise((r) => {
          const s = document.createElement('canvas');
          const k = Math.min(1, 240 / Math.max(c.width, c.height));
          s.width = Math.max(1, Math.round(c.width * k));
          s.height = Math.max(1, Math.round(c.height * k));
          s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
          s.toBlob((b) => r(b ? URL.createObjectURL(b) : ''), 'image/png');
        });
        images.push({ page: p, n, w: c.width, h: c.height, alpha, canvas: c, thumb, pick: true });
      }
      pg.cleanup();
      render();
    }
    scanned = true;
    setStatus('');
  } catch (err) {
    input = null;
    images = [];
    setStatus(`${file.name}: ${tr(openErrorKey(err))}`);
  }
  render();
}

const isSmall = (im) => im.w < SMALL || im.h < SMALL;
const shown = () => images.filter((im) => settings.small || !isSmall(im));
const chosen = () => shown().filter((im) => im.pick);

function render() {
  $('#toolLayout').classList.toggle('is-empty', !input);
  if (input) {
    $('#docTitle').textContent = input.name;
    $('#docMeta').textContent = `${tr('pdfPagesN', { n: input.pages })} · ${formatSize(input.bytes.length)}`;
  }
  const grid = $('#imgGrid');
  grid.textContent = '';
  const list = shown();
  list.forEach((im, i) => {
    const toggle = () => { im.pick = !im.pick; render(); };
    const li = card({
      index: i,
      thumb: im.thumb,
      number: tr('exPageN', { n: im.page }),
      selected: im.pick,
      onToggle: toggle,
      selectLabel: tr('exToggle', { n: i + 1, page: im.page }),
      caption: `${im.w} × ${im.h}`,
    });
    grid.appendChild(li);
  });
  const hidden = images.length - list.length;
  $('#imgCount').textContent = String(list.length);
  $('#exSummary').textContent = !input ? '' : list.length
    ? tr('exSummary', { n: chosen().length, all: list.length }) + (hidden ? ` ${tr('exHiddenSmall', { n: hidden })}` : '')
    : scanned ? tr('exNone') : '';
  const can = chosen().length > 0;
  $('#saveImgs').disabled = !can;
  $('#shareImgs').disabled = !can;
}

const extOf = (im) => (settings.format === 'png' || (settings.format === 'auto' && im.alpha) ? 'png' : 'jpg');

async function fileOf(im, base) {
  const ext = extOf(im);
  let c = im.canvas;
  if (ext === 'jpg' && im.alpha) {
    // JPG has no transparency: put the image on white so it doesn't go black.
    const w = document.createElement('canvas');
    w.width = c.width;
    w.height = c.height;
    const ctx = w.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w.width, w.height);
    ctx.drawImage(c, 0, 0);
    c = w;
  }
  const blob = await new Promise((r) => c.toBlob(r, ext === 'png' ? 'image/png' : 'image/jpeg', 0.92));
  const name = `${base}-hlm${im.page}-${im.n}.${ext}`;
  return new File([blob], name, { type: blob.type });
}

/** The chosen images: one file, or a ZIP when there are several. */
export async function buildOutput() {
  const list = chosen();
  if (!list.length) throw new Error('empty');
  const base = safeName($('#fileName').value, 'gambar');
  const files = [];
  for (const im of list) files.push(await fileOf(im, base.replace(/-gambar$/, '')));
  if (files.length === 1) return { file: files[0], files };
  const { makeZip } = await import('./zip.js');
  const entries = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  return { file: new File([makeZip(entries)], `${base}.zip`, { type: 'application/zip' }), files };
}

let busy = false;
async function save(share) {
  if (busy || !input) return;
  busy = true;
  setStatus(tr('working'));
  try {
    const { file, files } = await buildOutput();
    const done = tr('exDone', { n: files.length, size: formatSize(file.size) });
    if (share) {
      // Phones share the pictures themselves; elsewhere fall back to a download.
      const how = files.length > 1 ? await shareFiles(files, input.name) : await shareOrDownload(file);
      if (how === 'unsupported') download(file);
      setStatus(how === 'cancelled' ? '' : done);
    } else {
      download(file);
      setStatus(done);
    }
  } catch (err) {
    setStatus(err && err.message === 'empty' ? tr('exPickOne') : tr(openErrorKey(err)));
  } finally {
    busy = false;
    render();
  }
}

$$('input[name="exFormat"]').forEach((r) => {
  r.checked = r.value === settings.format;
  r.addEventListener('change', () => { if (r.checked) { settings.format = r.value; store.save('extract', settings); } });
});
$('#exSmall').checked = settings.small;
$('#exSmall').addEventListener('change', (e) => { settings.small = e.target.checked; store.save('extract', settings); render(); });
$('#selAll').addEventListener('click', () => { shown().forEach((im) => { im.pick = true; }); render(); });
$('#selNone').addEventListener('click', () => { shown().forEach((im) => { im.pick = false; }); render(); });
$('#saveImgs').addEventListener('click', () => save(false));
$('#shareImgs').addEventListener('click', () => save(true));
$('#pickFiles').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; openFile(f); });
$('#another').addEventListener('click', () => $('#pickFiles').click());
bindFileDrop($('#dropzone'), openFile);
ready = true;
render();

// Exposed for the automated test only.
window.__extract = { openFile, buildOutput, settings, get images() { return images; } };
