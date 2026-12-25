// Bookmark PDF: edit the outline (table of contents) a PDF viewer shows in
// its side panel — keep the existing bookmarks, suggest new ones from the
// headings, rename, retarget, indent, reorder or remove them, then save.
// Runs in this tab; nothing is uploaded.
import { initPage } from './page.js';
import { t } from './i18n.js';
import { openForRender, isPdf, formatSize, safeName, download, shareOrDownload, openErrorKey } from './pdf-kit.js';
import { bindFileDrop } from './pdf-pages.js';
import { createUndo, mountUndoButtons } from './undo.js';

const $ = (sel) => document.querySelector(sel);
let input = null; // {name, bytes, doc, pages}
/** @type {{title: string, page: number, level: number}[]} page 0-based */
let marks = [];
let ready = false;
let refreshUndo = () => {};
const history = createUndo({ onChange: () => refreshUndo() });

const page = initPage(() => { if (ready) { render(); refreshUndo(); } });
const tr = (key, vars) => t(page.lang(), key, vars);
const setStatus = (msg) => { $('#status').textContent = msg || ''; };
const outline = () => import('./pdf-outline.js');

/** Change the list as one undoable step. */
function change(next) {
  const before = marks.map((m) => ({ ...m }));
  const after = next.map((m) => ({ ...m }));
  marks = after;
  history.push({ undo: () => { marks = before.map((m) => ({ ...m })); render(); }, redo: () => { marks = after.map((m) => ({ ...m })); render(); } });
  render();
}

function iconBtn(label, text, onClick, disabled = false, danger = false) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `icon-btn${danger ? ' danger' : ''}`;
  b.textContent = text;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.disabled = disabled;
  b.addEventListener('click', onClick);
  return b;
}

function render() {
  $('#toolLayout').classList.toggle('is-empty', !input);
  if (input) {
    $('#docTitle').textContent = input.name;
    $('#docMeta').textContent = `${tr('pdfPagesN', { n: input.pages })} · ${formatSize(input.bytes.length)}`;
  }
  const list = $('#bmList');
  const focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.focusKey : null;
  list.textContent = '';
  marks.forEach((m, i) => {
    const li = document.createElement('li');
    li.className = 'bm-item';
    li.dataset.level = String(m.level);
    const title = document.createElement('input');
    title.type = 'text';
    title.className = 'bm-title';
    title.value = m.title;
    title.maxLength = 200;
    title.dataset.focusKey = `t${i}`;
    title.setAttribute('aria-label', tr('bmTitleLabel', { n: i + 1 }));
    title.addEventListener('change', () => {
      const next = marks.map((x) => ({ ...x }));
      next[i].title = title.value;
      change(next);
    });
    const pg = document.createElement('input');
    pg.type = 'number';
    pg.className = 'bm-page';
    pg.min = '1';
    pg.max = String(input ? input.pages : 1);
    pg.value = String(m.page + 1);
    pg.inputMode = 'numeric';
    pg.dataset.focusKey = `p${i}`;
    pg.setAttribute('aria-label', tr('bmPageLabel', { n: i + 1 }));
    pg.addEventListener('change', () => {
      const n = Math.max(1, Math.min(input.pages, Math.round(Number(pg.value)) || 1));
      const next = marks.map((x) => ({ ...x }));
      next[i].page = n - 1;
      change(next);
    });
    const pgWrap = document.createElement('label');
    pgWrap.className = 'bm-page-wrap';
    const pgTxt = document.createElement('span');
    pgTxt.textContent = tr('bmPageShort');
    pgWrap.append(pgTxt, pg);
    const tools = document.createElement('div');
    tools.className = 'bm-tools';
    const move = (d) => () => {
      const next = marks.map((x) => ({ ...x }));
      const [x] = next.splice(i, 1);
      next.splice(i + d, 0, x);
      change(next);
    };
    const indent = (d) => () => {
      const next = marks.map((x) => ({ ...x }));
      next[i].level = Math.max(0, Math.min(2, next[i].level + d));
      change(next);
    };
    tools.append(
      iconBtn(tr('bmOutdent'), '⇤', indent(-1), m.level === 0),
      iconBtn(tr('bmIndent'), '⇥', indent(1), i === 0 || m.level >= 2 || m.level > marks[i - 1].level),
      iconBtn(tr('i2pMoveLeft'), '↑', move(-1), i === 0),
      iconBtn(tr('i2pMoveRight'), '↓', move(1), i === marks.length - 1),
      iconBtn(tr('bmRemove'), '✕', () => change(marks.filter((_, k) => k !== i)), false, true),
    );
    li.append(title, pgWrap, tools);
    list.appendChild(li);
  });
  if (focused) {
    const el = list.querySelector(`[data-focus-key="${focused}"]`);
    if (el) el.focus();
  }
  $('#bmCount').textContent = String(marks.length);
  $('#bmEmpty').hidden = marks.length > 0;
  $('#bmClear').hidden = !marks.length;
  $('#savePdf').disabled = !input;
  $('#sharePdf').disabled = !input;
}

async function openFile(list) {
  const file = [...list].find(isPdf);
  if (!file) { setStatus(tr('pdfOpenError')); return; }
  setStatus(tr('pdfLoading'));
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await openForRender(bytes);
    if (input) input.doc.destroy();
    input = { name: file.name, bytes, doc, pages: doc.numPages };
    marks = await (await outline()).readOutline(doc);
    history.clear();
    $('#bmFrom').textContent = marks.length ? tr('bmExisting', { n: marks.length }) : tr('bmNone');
    const base = safeName(file.name, 'dokumen');
    $('#fileName').value = /-bookmark$/.test(base) ? base : `${base}-bookmark`;
    setStatus('');
  } catch (err) {
    input = null;
    setStatus(`${file.name}: ${tr(openErrorKey(err))}`);
  }
  render();
}

async function suggest() {
  if (!input) return;
  setStatus(tr('working'));
  const found = await (await outline()).suggestOutline(input.doc, { onPage: (i, n) => setStatus(tr('bmScanning', { i, n })) });
  if (!found.length) { setStatus(tr('bmNoHeadings')); return; }
  // Keep the user's own entries; add headings not already there.
  const have = new Set(marks.map((m) => `${m.page}|${m.title.toLowerCase()}`));
  const add = found.filter((f) => !have.has(`${f.page}|${f.title.toLowerCase()}`));
  change([...marks, ...add].sort((a, b) => a.page - b.page));
  setStatus(tr('bmSuggested', { n: add.length }));
}

/** Save the PDF with the current bookmarks. */
export async function buildOutput() {
  const { writeOutline } = await outline();
  const bytes = await writeOutline(input.bytes, marks, { openPanel: $('#bmOpenPanel').checked });
  return new File([bytes], `${safeName($('#fileName').value, 'dokumen')}.pdf`, { type: 'application/pdf' });
}

async function exportPdf(share) {
  if (!input) return;
  setStatus(tr('working'));
  try {
    const file = await buildOutput();
    const done = marks.length ? tr('bmDone', { n: marks.length, size: formatSize(file.size) }) : tr('bmDoneNone', { size: formatSize(file.size) });
    if (share) {
      const how = await shareOrDownload(file);
      setStatus(how === 'cancelled' ? '' : how === 'downloaded' ? `${tr('shareFallback')} ${done}` : done);
    } else {
      download(file);
      setStatus(done);
    }
  } catch (err) {
    setStatus(tr(openErrorKey(err)));
  }
}

$('#bmAdd').addEventListener('click', () => {
  const last = marks[marks.length - 1];
  change([...marks, { title: tr('bmNew', { n: marks.length + 1 }), page: last ? last.page : 0, level: last ? last.level : 0 }]);
  const inputs = document.querySelectorAll('.bm-title');
  if (inputs.length) { inputs[inputs.length - 1].focus(); inputs[inputs.length - 1].select(); }
});
$('#bmClear').addEventListener('click', () => change([]));
$('#bmSuggest').addEventListener('click', suggest);
$('#savePdf').addEventListener('click', () => exportPdf(false));
$('#sharePdf').addEventListener('click', () => exportPdf(true));
$('#pickFiles').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; openFile(f); });
$('#another').addEventListener('click', () => $('#pickFiles').click());
bindFileDrop($('#dropzone'), openFile);
refreshUndo = mountUndoButtons($('#bmTitle').closest('.pages-head'), history, () => page.lang());
ready = true;
render();

// Exposed for the automated test only.
window.__bm = { openFile, suggest, buildOutput, get marks() { return marks; }, set marks(v) { marks = v; render(); } };
