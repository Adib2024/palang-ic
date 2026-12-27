// Browser test for Remove Blank Pages: a fake "scan" with empty backs, a
// speck of dust, a lone page number, faint show-through and real content.
// Checks which pages each level marks and that the saved PDF keeps the rest.
// Run: NODE_PATH="$(npm root -g)" node tests/blank-test.cjs [outDir]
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
print(json.dumps([p.extract_text().strip().split('\\n')[0] for p in r.pages]))
`;

// Page 1 text, 2 empty, 3 text, 4 grey paper with a dust speck, 5 only "12",
// 6 faint show-through, 7 a photo-like dark block (no text).
async function makeScan() {
  const L = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
  const d = await L.PDFDocument.create();
  const f = await d.embedFont(L.StandardFonts.Helvetica);
  const body = (p, title) => {
    p.drawText(title, { x: 60, y: 770, size: 20, font: f });
    for (let i = 0; i < 25; i++) p.drawText('Kandungan sebenar dokumen ujian untuk dikekalkan.', { x: 60, y: 730 - i * 18, size: 12, font: f });
  };
  let p = d.addPage([595, 842]); body(p, 'Satu');
  d.addPage([595, 842]);
  p = d.addPage([595, 842]); body(p, 'Tiga');
  p = d.addPage([595, 842]);
  p.drawRectangle({ x: 0, y: 0, width: 595, height: 842, color: L.rgb(0.9, 0.9, 0.88) });
  p.drawCircle({ x: 300, y: 400, size: 1.5, color: L.rgb(0.2, 0.2, 0.2) });
  p = d.addPage([595, 842]);
  p.drawText('12', { x: 290, y: 40, size: 10, font: f });
  p = d.addPage([595, 842]);
  // Show-through in a scan is part of the image, not text: faint grey strokes.
  for (let i = 0; i < 10; i++) p.drawRectangle({ x: 100, y: 700 - i * 40, width: 200, height: 2, color: L.rgb(0.65, 0.65, 0.65) });
  p = d.addPage([595, 842]);
  p.drawRectangle({ x: 120, y: 300, width: 350, height: 250, color: L.rgb(0.25, 0.3, 0.35) });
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

      await page.goto(origin + '/buang-kosong/');
      const src = Buffer.from(await page.evaluate(makeScan), 'base64');
      await page.setInputFiles('#pickFiles', { name: 'imbasan.pdf', mimeType: 'application/pdf', buffer: src });
      await page.waitForFunction(() => window.__blank.pages.length === 7 && !document.querySelector('#savePdf').disabled);
      const marked = () => page.evaluate(() => window.__blank.pages.filter((p) => p.remove).map((p) => p.index + 1));
      const pick = (v) => page.click(`label:has(> input[name="blSens"][value="${v}"]) span`);

      const normal = await marked();
      check(`${label}: "nearly" marks the empty page, the dusty grey page and the lone page number`, () => assert.deepStrictEqual(normal, [2, 4, 5]));
      await pick('strict');
      const strict = await marked();
      check(`${label}: "completely" marks only truly empty pages`, () => assert.deepStrictEqual(strict, [2, 4]));
      await pick('loose');
      const loose = await marked();
      check(`${label}: "faint marks too" also catches show-through, never real content`, () => assert.deepStrictEqual(loose, [2, 4, 5, 6]));
      await pick('normal');

      // Tap page 5 to keep it after all.
      await page.locator('.page-card').nth(4).locator('.page-thumb').click();
      const summary = await page.textContent('#blSummary');
      check(`${label}: tapping a page changes the pick; summary counts it`, () => assert.match(summary, /^2 blank pages marked.*5 pages will be kept/));

      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#savePdf')]);
      const out = path.join(OUT, `${label}-tanpa-kosong.pdf`);
      await dl.saveAs(out);
      await page.screenshot({ path: path.join(OUT, `blank-${label}.png`), fullPage: true });
      const texts = JSON.parse(execFileSync('python3', ['-I', '-c', PY, out], { encoding: 'utf8' }));
      const status = await page.textContent('#status');
      check(`${label}: saved PDF keeps pages 1, 3, 5, 6, 7 in order`, () => {
        assert.strictEqual(dl.suggestedFilename(), 'imbasan-tanpa-kosong.pdf');
        assert.deepStrictEqual(texts, ['Satu', 'Tiga', '12', '', '']);
        assert.match(status, /2 pages removed, 5 kept/);
      });

      await page.reload();
      const kept = await page.evaluate(() => window.__blank.settings.sens);
      check(`${label}: chosen level is remembered`, () => assert.strictEqual(kept, 'normal'));

      const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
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
