// Dashboard "Open a file" button and drop-anywhere: files go to the on-device
// inbox and the tool picker shows only the tools that accept them.
// Run: NODE_PATH="$(npm root -g)" node tests/home-open-test.cjs
const assert = require('assert');
const { chromium } = require('playwright');
const serve = require('./serve.cjs');

(async () => {
  const server = await serve();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const results = [];
  const check = (name, fn) => { fn(); results.push(`ok   ${name}`); };
  try {
    const p = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    p.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(m.text()); });

    await p.goto(origin + '/');
    await p.setInputFiles('#homeFiles', { name: 'surat.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await p.waitForURL(/\/kongsi\/$/);
    await p.waitForFunction(() => window.__share && window.__share.files.length === 1);
    const pdfTools = await p.$$eval('[data-href]', (a) => a.filter((x) => !x.hidden).map((x) => x.dataset.href));
    check('"Open a file" hands a PDF to the tool picker with PDF tools only', () => {
      assert(pdfTools.includes('gabung-pdf/') && pdfTools.includes('buang-kosong/'), pdfTools.join());
      assert(!pdfTools.includes('kecil-gambar/'));
    });

    await p.goto(origin + '/');
    const dt = await p.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File(['x'], 'foto.jpg', { type: 'image/jpeg' })); return d; });
    await p.dispatchEvent('body', 'dragenter', { dataTransfer: dt });
    const veil = await p.isVisible('#dropVeil');
    await p.dispatchEvent('body', 'drop', { dataTransfer: dt });
    await p.waitForURL(/\/kongsi\/$/);
    await p.waitForFunction(() => window.__share && window.__share.files.length === 1);
    const imgTools = await p.$$eval('[data-href]', (a) => a.filter((x) => !x.hidden).map((x) => x.dataset.href));
    const name = await p.evaluate(() => window.__share.files[0].name);
    check('dropping anywhere shows a hint, then picks tools for the photo', () => {
      assert.strictEqual(veil, true);
      assert.strictEqual(name, 'foto.jpg');
      assert(imgTools.includes('kecil-gambar/') && !imgTools.includes('gabung-pdf/'), imgTools.join());
    });
    check('no page errors or CSP violations', () => assert.deepStrictEqual(errors, []));

    // An error no tool handled shows a notice with Reload; a cancelled share does not.
    const q = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await q.goto(origin + '/gabung-pdf/');
    await q.evaluate(() => { Promise.reject(Object.assign(new Error('cancel'), { name: 'AbortError' })); });
    await q.waitForTimeout(400);
    const quiet = await q.$$eval('.error-toast', (x) => x.length);
    await q.evaluate(() => { Promise.reject(new Error('boom')); });
    await q.waitForSelector('.error-toast');
    const text = await q.textContent('.error-toast');
    await q.click('.error-toast .btn:not(.primary)');
    const closed = await q.$$eval('.error-toast', (x) => x.length);
    check('unexpected errors show a notice with Reload; cancelled shares stay quiet', () => {
      assert.strictEqual(quiet, 0);
      assert.match(text, /Something went wrong.*Reload/);
      assert.strictEqual(closed, 0);
    });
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
