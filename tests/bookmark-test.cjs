// Browser test for Bookmark PDF: headings are suggested, the list is edited,
// and the saved outline is read back with pypdf (titles, pages, nesting).
// Run: NODE_PATH="$(npm root -g)" node tests/bookmark-test.cjs [outDir]
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const serve = require('./serve.cjs');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'output'));
const PY = `
import sys, json
from pypdf import PdfReader
r = PdfReader(sys.argv[1])
def walk(items, level, out):
    for it in items:
        if isinstance(it, list): walk(it, level + 1, out)
        else: out.append([it.title, r.get_destination_page_number(it), level])
    return out
print(json.dumps({'outline': walk(r.outline, 0, []), 'mode': str(r.trailer['/Root'].get('/PageMode')), 'pages': len(r.pages)}))
`;
const read = (f) => JSON.parse(execFileSync('python3', ['-I', '-c', PY, f], { encoding: 'utf8' }));

async function makeReport() {
  const L = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
  const d = await L.PDFDocument.create();
  const f = await d.embedFont(L.StandardFonts.Helvetica);
  const b = await d.embedFont(L.StandardFonts.HelveticaBold);
  const body = (p, y) => { for (let i = 0; i < 12; i++) p.drawText('Teks biasa laporan tahunan syarikat untuk ujian.', { x: 60, y: y - i * 16, size: 11, font: f }); };
  const pages = [['Pengenalan', null], [null, 'Latar belakang'], ['Kewangan', 'Pendapatan'], [null, 'Perbelanjaan'], ['Penutup', null]];
  for (const [h1, h2] of pages) {
    const p = d.addPage([595, 842]);
    let y = 780;
    if (h1) { p.drawText(h1, { x: 60, y, size: 22, font: b }); y -= 40; }
    if (h2) { p.drawText(h2, { x: 60, y, size: 15, font: b }); y -= 30; }
    body(p, y);
    p.drawText('7', { x: 290, y: 30, size: 11, font: f }); // page number: never a heading
  }
  const bytes = await d.save();
  let s = '';
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serve();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const results = [];
  const check = (name, fn) => { fn(); results.push(`ok   ${name}`); };

  try {
    for (const [label, viewport, mobile] of [['desktop', { width: 1366, height: 900 }, false], ['phone', { width: 390, height: 844 }, true]]) {
      const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(m.text()); });
      const save = async (name) => {
        const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#savePdf')]);
        const p = path.join(OUT, `${label}-${name}`);
        await dl.saveAs(p);
        return { name: dl.suggestedFilename(), path: p };
      };

      await page.goto(origin + '/bookmark-pdf/');
      const src = Buffer.from(await page.evaluate(makeReport), 'base64');
      await page.setInputFiles('#pickFiles', { name: 'laporan.pdf', mimeType: 'application/pdf', buffer: src });
      await page.waitForFunction(() => !document.querySelector('#toolLayout').classList.contains('is-empty'));
      const none = await page.textContent('#bmFrom');
      check(`${label}: a PDF without bookmarks says so`, () => assert.match(none, /no bookmarks yet/));

      await page.click('#bmSuggest');
      await page.waitForFunction(() => window.__bm.marks.length > 0);
      const sug = await page.evaluate(() => window.__bm.marks.map((m) => [m.title, m.page, m.level]));
      check(`${label}: headings suggested with two levels, page numbers ignored`, () => assert.deepStrictEqual(sug, [
        ['Pengenalan', 0, 0], ['Latar belakang', 1, 1], ['Kewangan', 2, 0], ['Pendapatan', 2, 1], ['Perbelanjaan', 3, 1], ['Penutup', 4, 0],
      ]));

      // Edit: rename the first, remove "Perbelanjaan", undo it, add one at the end.
      const first = page.locator('.bm-title').first();
      await first.fill('Bab 1: Pengenalan');
      await first.dispatchEvent('change');
      await page.locator('.bm-item').nth(4).locator('button.danger').click();
      const afterRemove = await page.evaluate(() => window.__bm.marks.length);
      await page.click('#undoStep');
      const afterUndo = await page.evaluate(() => window.__bm.marks.length);
      await page.click('#bmAdd');
      const last = page.locator('.bm-title').last();
      await last.fill('Lampiran');
      await last.dispatchEvent('change');
      const lastPage = page.locator('.bm-page').last();
      await lastPage.fill('5');
      await lastPage.dispatchEvent('change');
      check(`${label}: rename, remove, undo and add work`, () => assert.deepStrictEqual([afterRemove, afterUndo], [5, 6]));

      const out = await save('bm.pdf');
      const r = read(out.path);
      check(`${label}: saved outline has the right titles, pages and nesting`, () => {
        assert.strictEqual(out.name, 'laporan-bookmark.pdf');
        assert.deepStrictEqual(r.outline, [
          ['Bab 1: Pengenalan', 0, 0], ['Latar belakang', 1, 1], ['Kewangan', 2, 0], ['Pendapatan', 2, 1], ['Perbelanjaan', 3, 1], ['Penutup', 4, 0], ['Lampiran', 4, 0],
        ]);
        assert.strictEqual(r.mode, '/UseOutlines');
        assert.strictEqual(r.pages, 5);
      });

      // Reopen the saved file: its bookmarks are read back; then remove them all.
      await page.setInputFiles('#pickFiles', { name: 'laporan-bookmark.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(out.path) });
      await page.waitForFunction(() => /already has/.test(document.querySelector('#bmFrom').textContent));
      const existing = await page.textContent('#bmFrom');
      check(`${label}: existing bookmarks are read back for editing`, () => assert.match(existing, /already has 7 bookmarks/));
      await page.click('#bmClear');
      const cleared = read((await save('bm-none.pdf')).path);
      check(`${label}: "remove all" saves a PDF without bookmarks`, () => assert.deepStrictEqual(cleared.outline, []));

      const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await page.screenshot({ path: path.join(OUT, `bookmark-${label}.png`), fullPage: true });
      check(`${label}: fits the screen`, () => assert(ov <= 0, `${ov}px`));
      check(`${label}: no page errors or CSP violations`, () => assert.deepStrictEqual(errors, []));
      await context.close();
    }
    console.log(results.join('\n'));
    console.log(`\nAll ${results.length} checks passed.`);
  } catch (err) {
    console.log(results.join('\n'));
    console.error(err);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
