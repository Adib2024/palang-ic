// Remove Blank Pages: find pages with (almost) nothing on them — typical of
// double-sided scans — let the user check the picks, then save the rest.
// Pages are rendered and measured in this tab; nothing is uploaded.
import { initPage } from './page.js';
import { t } from './i18n.js';
import { openForRender, isPdf, formatSize, safeName, download, shareOrDownload, openErrorKey } from './pdf-kit.js';
import { card, bindFileDrop, buildFromPages } from './pdf-pages.js';
import * as store from './storage.js';
import { measurePage, isBlank as isBlankAt } from './blank-core.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const settings = { sens: 'normal', ...store.load('blank', {}) };

let input = null; // {name, bytes, doc, pages}
/** @type {{index:number, ink:number, chars:number, thumb:string, remove:boolean}[]} */
let pages = [];
let scanning = 0; // generation counter: a new file stops an old scan
let ready = false;

const page = initPage(() => { if (ready) render(); });
const tr = (key, vars) => t(page.lang(), key, vars);
const setStatus = (msg) => { $('#status').textContent = msg || ''; };

const isBlank = (p) => isBlankAt(p, settings.sens);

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
      const { ink, chars, canvas } = await measurePage(pg);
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
