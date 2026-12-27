// Browser test for Resize PDF Pages: mixed sizes and a rotated page all land
// on A4 (or Letter), centred, upright, with text still real text.
// Run: NODE_PATH="$(npm root -g)" node tests/resize-test.cjs [outDir]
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
print(json.dumps([[round(float(p.mediabox.width)), round(float(p.mediabox.height)), p.rotation, p.extract_text().strip()] for p in r.pages]))
`;

// 1: Letter portrait "Surat", 2: A5 landscape "Resit", 3: a 400×200 page
// shown turned clockwise (/Rotate 90) with a black band on its unrotated left
// edge, which appears at the top on screen.
async function makeMixed() {
  const L = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
  const d = await L.PDFDocument.create();
  const f = await d.embedFont(L.StandardFonts.Helvetica);
  let p = d.addPage([612, 792]);
  p.drawText('Surat', { x: 60, y: 720, size: 24, font: f });
  p = d.addPage([595.28, 419.53]);
  p.drawText('Resit', { x: 60, y: 360, size: 24, font: f });
  p = d.addPage([400, 200]);
  p.drawRectangle({ x: 0, y: 0, width: 40, height: 200, color: L.rgb(0, 0, 0) });
  p.drawText('Putar', { x: 120, y: 90, size: 24, font: f });
  p.setRotation(L.degrees(90));
  const b = await d.save();
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}

/** Render page `n` of a PDF with pdf.js; return mean darkness of top and bottom quarters. */
async function bands({ b64, n }) {
  const { openForRender, renderPage } = await import('/js/pdf-kit.js');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const doc = await openForRender(bytes);
  const pg = await doc.getPage(n);
  const c = await renderPage(pg, 0.3);
  const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const dark = (y0, y1) => {
    let sum = 0; let k = 0;
    for (let y = Math.floor(y0 * c.height); y < Math.floor(y1 * c.height); y++) {
      for (let x = 0; x < c.width; x++) { sum += 255 - data[(y * c.width + x) * 4]; k++; }
    }
    return sum / k;
  };
  return { top: dark(0, 0.5), bottom: dark(0.5, 1), w: c.width, h: c.height };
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

      await page.goto(origin + '/saiz-kertas/');
      const src = Buffer.from(await page.evaluate(makeMixed), 'base64');
      await page.setInputFiles('#pickFiles', { name: 'campur.pdf', mimeType: 'application/pdf', buffer: src });
      await page.waitForFunction(() => !document.querySelector('#savePdf').disabled);
      const info = await page.textContent('#rsInfo');
      check(`${label}: preview says where page 1 goes`, () => assert.match(info, /Page 1 on A4 \(210 × 297 mm\)\. It was 216 × 279 mm/));

      const a4 = await save('a4.pdf');
      const r = JSON.parse(execFileSync('python3', ['-I', '-c', PY, a4.path], { encoding: 'utf8' }));
      check(`${label}: every page is A4, turned to match the page, text kept`, () => {
        assert.strictEqual(a4.name, 'campur-a4.pdf');
        assert.deepStrictEqual(r, [[595, 842, 0, 'Surat'], [842, 595, 0, 'Resit'], [595, 842, 0, 'Putar']]);
      });
      const b = await page.evaluate(bands, { b64: fs.readFileSync(a4.path).toString("base64"), n: 3 });
      check(`${label}: a rotated page comes out upright (band at the top)`, () => {
        assert(b.h > b.w, JSON.stringify(b));
        assert(b.top > b.bottom * 3, JSON.stringify(b));
      });

      // Letter, always portrait, 15 mm margin: the file name follows the paper.
      await page.selectOption('#rsPaper', 'letter');
      await page.click('label:has(> input[name="rsOrient"][value="portrait"]) span');
      await page.selectOption('#rsMargin', '15');
      const letter = await save('letter.pdf');
      const r2 = JSON.parse(execFileSync('python3', ['-I', '-c', PY, letter.path], { encoding: 'utf8' }));
      check(`${label}: Letter portrait for every page; file name follows the paper`, () => {
        assert.strictEqual(letter.name, 'campur-letter.pdf');
        assert.deepStrictEqual(r2.map((x) => x.slice(0, 2)), [[612, 792], [612, 792], [612, 792]]);
      });

      await page.reload();
      const kept = await page.evaluate(() => ({ ...window.__resize.settings }));
      check(`${label}: choices are remembered`, () => assert.deepStrictEqual(kept, { paper: 'letter', orient: 'portrait', fit: 'fit', margin: 15 }));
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
