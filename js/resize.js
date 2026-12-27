// Resize PDF Pages: put every page on one paper size (A4 for a portal that
// insists on it, Letter for the US…). Runs in this tab; nothing is uploaded.
import { initPage } from './page.js';
import { t } from './i18n.js';
import { openForRender, renderPage, isPdf, formatSize, safeName, download, shareOrDownload, openErrorKey } from './pdf-kit.js';
import { bindFileDrop } from './pdf-pages.js';
import { layout, PAPERS } from './resize-core.js';
import * as store from './storage.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const settings = { paper: 'a4', orient: 'auto', fit: 'fit', margin: 0, ...store.load('resize', {}) };

let input = null; // {name, bytes, doc, pages, first: {canvas, w, h}}
let ready = false;
const page = initPage(() => { if (ready) render(); });
const tr = (key, vars) => t(page.lang(), key, vars);
const setStatus = (msg) => { $('#status').textContent = msg || ''; };
const save = () => store.save('resize', settings);

const mmText = (pt) => Math.round(pt / 72 * 25.4);

/** Draw page 1 on the chosen sheet, to scale. */
function drawPreview() {
  const c = $('#rsCanvas');
  if (!input || !input.first) return;
  const { canvas: img, w, h } = input.first;
  const { W, H, s, x, y } = layout(w, h, settings);
  const box = 300;
  const k = Math.min(box / W, box / H);
  c.width = Math.round(W * k) + 20;
  c.height = Math.round(H * k) + 20;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.save();
  ctx.translate(10, 10);
  ctx.shadowColor = 'rgba(15,23,42,.18)';
  ctx.shadowBlur = 8;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W * k, H * k);
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.rect(0, 0, W * k, H * k);
  ctx.clip();
  // pdf coordinates have y up; the canvas has y down.
  const top = (H - y - h * s) * k;
  ctx.drawImage(img, x * k, top, w * s * k, h * s * k);
  // Outline the placed page: white on white would otherwise hide the margins.
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = '#818cf8';
  ctx.strokeRect(x * k + 0.5, top + 0.5, w * s * k - 1, h * s * k - 1);
  ctx.restore();
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(10.5, 10.5, W * k - 1, H * k - 1);
  const name = { a4: 'A4', a5: 'A5', a3: 'A3', letter: 'Letter', legal: 'Legal' }[settings.paper];
  $('#rsInfo').textContent = tr('rsInfo', { paper: name, w: mmText(W), h: mmText(H), from: `${mmText(w)} × ${mmText(h)}` });
}

function render() {
  $('#toolLayout').classList.toggle('is-empty', !input);
  if (input) {
    $('#docTitle').textContent = input.name;
    $('#docMeta').textContent = `${tr('pdfPagesN', { n: input.pages })} · ${formatSize(input.bytes.length)}`;
  }
  $('#savePdf').disabled = !input;
  $('#sharePdf').disabled = !input;
  drawPreview();
}

async function openFile(list) {
  const file = [...list].find(isPdf);
  if (!file) { setStatus(tr('pdfOpenError')); return; }
  setStatus(tr('pdfLoading'));
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await openForRender(bytes);
    const pg = await doc.getPage(1);
    const vp = pg.getViewport({ scale: 1 });
    const canvas = await renderPage(pg, 420 / Math.max(vp.width, vp.height));
    if (input) input.doc.destroy();
    input = { name: file.name, bytes, doc, pages: doc.numPages, first: { canvas, w: vp.width, h: vp.height } };
    // Re-sizing a file this tool made: don't stack "-a4-letter".
    const base = safeName(file.name, 'dokumen').replace(new RegExp(`-(${Object.keys(PAPERS).join('|')})$`), '');
    $('#fileName').value = `${base}-${settings.paper}`;
    setStatus('');
  } catch (err) {
    input = null;
    setStatus(`${file.name}: ${tr(openErrorKey(err))}`);
  }
  render();
}

/** Build the resized PDF. */
export async function buildOutput() {
  const { resizePdf } = await import('./resize-core.js');
  const bytes = await resizePdf(input.bytes, settings);
  return new File([bytes], `${safeName($('#fileName').value, 'dokumen')}.pdf`, { type: 'application/pdf' });
}

let busy = false;
async function exportPdf(share) {
  if (busy || !input) return;
  busy = true;
  setStatus(tr('working'));
  try {
    const file = await buildOutput();
    const done = tr('rsDone', { n: input.pages, size: formatSize(file.size) });
    if (share) {
      const how = await shareOrDownload(file);
      setStatus(how === 'cancelled' ? '' : how === 'downloaded' ? `${tr('shareFallback')} ${done}` : done);
    } else {
      download(file);
      setStatus(done);
    }
  } catch (err) {
    setStatus(tr(openErrorKey(err)));
  } finally {
    busy = false;
  }
}

// When the paper changes, keep a file name that still says the old size in step.
$('#rsPaper').value = PAPERS[settings.paper] ? settings.paper : 'a4';
$('#rsPaper').addEventListener('change', (e) => {
  const old = settings.paper;
  settings.paper = e.target.value;
  const f = $('#fileName');
  if (f.value.endsWith(`-${old}`)) f.value = f.value.slice(0, -old.length) + settings.paper;
  save();
  render();
});
$('#rsMargin').value = String(settings.margin);
$('#rsMargin').addEventListener('change', (e) => { settings.margin = Number(e.target.value) || 0; save(); render(); });
for (const [name, key] of [['rsOrient', 'orient'], ['rsFit', 'fit']]) {
  $$(`input[name="${name}"]`).forEach((r) => {
    r.checked = r.value === settings[key];
    r.addEventListener('change', () => { if (r.checked) { settings[key] = r.value; save(); render(); } });
  });
}
$('#savePdf').addEventListener('click', () => exportPdf(false));
$('#sharePdf').addEventListener('click', () => exportPdf(true));
$('#pickFiles').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; openFile(f); });
$('#another').addEventListener('click', () => $('#pickFiles').click());
bindFileDrop($('#dropzone'), openFile);
ready = true;
render();

// Exposed for the automated test only.
window.__resize = { openFile, buildOutput, settings };
