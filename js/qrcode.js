// QR Code Maker: a link, text, Wi-Fi login or bank details as a QR code,
// saved as PNG/SVG or stamped on a PDF. Made in this tab; nothing is uploaded.
import { initPage } from './page.js';
import { t } from './i18n.js';
import * as store from './storage.js';
import { makeQr, qrCanvas, qrSvg, wifiText } from './qr.js';
import { download, shareOrDownload, formatSize, isPdf, safeName, openErrorKey } from './pdf-kit.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const FIELDS = ['qrLink', 'qrText', 'qrWaPhone', 'qrWaMsg', 'qrSsid', 'qrWifiPass', 'qrBank', 'qrAcc', 'qrHolder', 'qrRefText'];
// Passwords are not remembered.
const KEEP = ['qrLink', 'qrText', 'qrWaPhone', 'qrWaMsg', 'qrSsid', 'qrBank', 'qrAcc', 'qrHolder', 'qrRefText'];

const settings = { type: 'link', ecc: 'M', colour: '#111827', size: '1024', mm: 30, pos: 'br', pages: 'first', ...store.load('qr', {}) };
let qr = null;
let pdf = null; // {name, bytes}
let previewUrl = '';
let ready = false;

const page = initPage(() => { if (ready) update(); });
const tr = (key, vars) => t(page.lang(), key, vars);
const setStatus = (msg) => { $('#status').textContent = msg || ''; };

/**
 * A phone number as wa.me wants it: digits with the country code. Malaysian
 * numbers written the local way (012-345 6789) get 60 in front.
 */
export function waNumber(raw) {
  let d = String(raw || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = `60${d.slice(1)}`;
  d = d.replace(/\D/g, '');
  return d.length >= 8 && d.length <= 15 ? d : '';
}

/** The text that goes into the code for the chosen type ('' if incomplete). */
export function payload() {
  const v = (id) => $(`#${id}`).value.trim();
  if (settings.type === 'link') {
    const u = v('qrLink');
    return !u ? '' : /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`;
  }
  if (settings.type === 'text') return $('#qrText').value;
  if (settings.type === 'wa') {
    const num = waNumber(v('qrWaPhone'));
    if (!num) return '';
    const msg = $('#qrWaMsg').value.trim();
    return `https://wa.me/${num}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`;
  }
  if (settings.type === 'wifi') {
    if (!v('qrSsid')) return '';
    return wifiText({ ssid: v('qrSsid'), password: $('#qrWifiPass').value, auth: $('#qrWifiAuth').value, hidden: $('#qrWifiHidden').checked });
  }
  // Bank details as plain text any camera app shows (not a DuitNow code).
  if (!v('qrAcc')) return '';
  const lines = [
    v('qrBank') && `${tr('qrBankName')}: ${v('qrBank')}`,
    `${tr('qrAccNo')}: ${v('qrAcc')}`,
    v('qrHolder') && `${tr('qrAccName')}: ${v('qrHolder')}`,
    v('qrRefText') && `${tr('qrRefShort')}: ${v('qrRefText')}`,
  ];
  return lines.filter(Boolean).join('\n');
}

function canvas() {
  const px = Number(settings.size) || 1024;
  const scale = Math.max(1, Math.floor(px / (qr.size + 8)));
  return qrCanvas(qr, { scale, dark: settings.colour });
}

let timer = 0;
function update() {
  $$('[data-qr]').forEach((el) => { el.hidden = el.dataset.qr !== settings.type; });
  const text = payload();
  $('#qrCount').textContent = text ? tr('qrChars', { n: new TextEncoder().encode(text).length }) : '';
  qr = null;
  setStatus('');
  if (text) {
    try { qr = makeQr(text, settings.ecc); } catch { setStatus(tr('qrTooLong')); }
  }
  $('#qrEmpty').hidden = !!qr;
  $('#qrPreview').hidden = !qr;
  $('#qrInfo').textContent = qr ? tr('qrInfo', { v: qr.version, n: qr.size, m: qr.size }) : '';
  for (const id of ['#savePng', '#saveSvg', '#shareQr']) $(id).disabled = !qr;
  $('#saveQrPdf').disabled = !qr || !pdf;
  $('#qrMmOut').textContent = `${settings.mm} mm`;
  clearTimeout(timer);
  if (qr) {
    // Redraw the preview once typing pauses.
    timer = setTimeout(() => {
      const c = qrCanvas(qr, { scale: 6, dark: settings.colour });
      c.toBlob((b) => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = URL.createObjectURL(b);
        $('#qrPreview').src = previewUrl;
      }, 'image/png');
    }, 80);
  }
}

function save() {
  const keep = { ...settings };
  KEEP.forEach((id) => { keep[id] = $(`#${id}`).value; });
  store.save('qr', keep);
}

const fileBase = () => `kod-qr-${settings.type}`;
const pngFile = () => new Promise((r) => canvas().toBlob((b) => r(new File([b], `${fileBase()}.png`, { type: 'image/png' })), 'image/png'));

/** Stamp the code on the chosen PDF. */
export async function buildPdf() {
  const { loadPdfLib } = await import('./pdf-kit.js');
  const { displaySize, displayToUser } = await import('./pdf-pages.js');
  const L = await loadPdfLib();
  const doc = await L.PDFDocument.load(pdf.bytes, { ignoreEncryption: false });
  const png = await doc.embedPng(new Uint8Array(await (await pngFile()).arrayBuffer()));
  const side = (settings.mm / 25.4) * 72;
  const margin = 18;
  const pages = settings.pages === 'all' ? doc.getPages() : [doc.getPage(0)];
  for (const pg of pages) {
    const { width: W, height: H } = displaySize(pg);
    const [row, col] = settings.pos === 'mc' ? ['m', 'c'] : settings.pos.split('');
    const u = col === 'l' ? margin : col === 'r' ? W - margin - side : (W - side) / 2;
    const v = row === 't' ? margin : row === 'b' ? H - margin - side : (H - side) / 2;
    // Bottom-left corner of the box, in the page's own (possibly rotated) space.
    const p = displayToUser(pg, u, v + side);
    pg.drawImage(png, { x: p.x, y: p.y, width: side, height: side, rotate: L.degrees(p.angle) });
  }
  const bytes = await doc.save();
  return new File([bytes], `${safeName(pdf.name, 'dokumen')}-qr.pdf`, { type: 'application/pdf' });
}

/* ---------- Wiring ---------- */

$$('input[name="qrType"]').forEach((r) => {
  r.checked = r.value === settings.type;
  r.addEventListener('change', () => { if (r.checked) { settings.type = r.value; save(); update(); } });
});
KEEP.forEach((id) => { if (settings[id]) $(`#${id}`).value = settings[id]; });
FIELDS.concat(['qrWifiAuth', 'qrWifiHidden']).forEach((id) => $(`#${id}`).addEventListener('input', () => { save(); update(); }));
$('#qrWifiAuth').addEventListener('change', update);
$('#qrEcc').value = settings.ecc;
$('#qrColour').value = settings.colour;
$('#qrSize').value = settings.size;
$('#qrMm').value = settings.mm;
$('#qrEcc').addEventListener('change', (e) => { settings.ecc = e.target.value; save(); update(); });
$('#qrColour').addEventListener('input', (e) => { settings.colour = e.target.value; save(); update(); });
$('#qrSize').addEventListener('change', (e) => { settings.size = e.target.value; save(); });
$('#qrMm').addEventListener('input', (e) => { settings.mm = Number(e.target.value); save(); update(); });
$$('input[name="qrPos"]').forEach((r) => {
  r.checked = r.value === settings.pos;
  r.addEventListener('change', () => { if (r.checked) { settings.pos = r.value; save(); } });
});
$$('input[name="qrPages"]').forEach((r) => {
  r.checked = r.value === settings.pages;
  r.addEventListener('change', () => { if (r.checked) { settings.pages = r.value; save(); } });
});

$('#savePng').addEventListener('click', async () => { if (qr) download(await pngFile()); });
$('#saveSvg').addEventListener('click', () => {
  if (!qr) return;
  download(new File([qrSvg(qr, { dark: settings.colour })], `${fileBase()}.svg`, { type: 'image/svg+xml' }), { next: false });
});
$('#shareQr').addEventListener('click', async () => {
  if (qr && (await shareOrDownload(await pngFile())) === 'downloaded') setStatus(tr('shareFallback'));
});
$('#qrPdfFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !isPdf(f)) return;
  pdf = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
  $('#qrPdfName').textContent = `${f.name} · ${formatSize(f.size)}`;
  update();
});
$('#saveQrPdf').addEventListener('click', async () => {
  if (!qr || !pdf) return;
  setStatus(tr('working'));
  try {
    const file = await buildPdf();
    download(file);
    setStatus(tr('qrPdfDone', { size: formatSize(file.size) }));
  } catch (err) {
    setStatus(tr(openErrorKey(err)));
  }
});

ready = true;
update();

// Exposed for the automated test only.
window.__qr = { payload, waNumber, buildPdf, settings, get qr() { return qr; } };
