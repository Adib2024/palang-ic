// Browser test for the QR Code Maker: the saved PNG, SVG and the QR stamped
// on a PDF are decoded with OpenCV (opencv-python-headless) to check they
// carry exactly the text typed.
// Run: NODE_PATH="$(npm root -g)" node tests/qr-test.cjs [outDir]
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const serve = require('./serve.cjs');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'output'));
// Decode a PNG (or the first image on page 1 of a PDF). Two detectors: the
// classic one misses some larger versions that the Aruco-based one reads.
const PY = `
import sys, io, json, numpy as np, cv2
p = sys.argv[1]
if p.endswith('.pdf'):
    from pypdf import PdfReader
    r = PdfReader(p)
    imgs = [len(pg.images) for pg in r.pages]
    data = r.pages[0].images[0].data
else:
    imgs = None
    data = open(p, 'rb').read()
img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_GRAYSCALE)
out = ''
for d in (cv2.QRCodeDetector(), cv2.QRCodeDetectorAruco()):
    t, _, _ = d.detectAndDecode(img)
    if t: out = t; break
print(json.dumps({'text': out, 'w': int(img.shape[1]), 'pages': imgs}))
`;
const decode = (f) => JSON.parse(execFileSync('python3', ['-I', '-c', PY, f], { encoding: 'utf8' }));

async function makePdf() {
  const L = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
  const d = await L.PDFDocument.create();
  d.addPage([595, 842]);
  d.addPage([595, 842]);
  const b = await d.save();
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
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
      const foreign = [];
      page.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(origin)) foreign.push(r.url()); });
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(m.text()); });
      const save = async (sel, name) => {
        const [dl] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
        const p = path.join(OUT, `${label}-${name || dl.suggestedFilename()}`);
        await dl.saveAs(p);
        return { name: dl.suggestedFilename(), path: p };
      };
      const pick = (name, value) => page.click(`label:has(> input[name="${name}"][value="${value}"]) span`);

      await page.goto(origin + '/kod-qr/');
      const empty = await page.evaluate(() => [document.querySelector('#savePng').disabled, document.querySelector('#qrEmpty').hidden]);
      check(`${label}: nothing to save before typing`, () => assert.deepStrictEqual(empty, [true, false]));

      // Link: "https://" is added when missing.
      await page.fill('#qrLink', 'adib2024.github.io/palang-ic/');
      const link = await save('#savePng');
      const dl = decode(link.path);
      check(`${label}: link QR decodes to the full URL`, () => {
        assert.strictEqual(link.name, 'kod-qr-link.png');
        assert.strictEqual(dl.text, 'https://adib2024.github.io/palang-ic/');
        assert(dl.w >= 900, String(dl.w));
      });

      // Wi-Fi with characters that must be escaped.
      await pick('qrType', 'wifi');
      await page.fill('#qrSsid', 'Rumah;Ali');
      await page.fill('#qrWifiPass', 'p@ss:word');
      const wifi = decode((await save('#savePng')).path);
      check(`${label}: Wi-Fi QR uses the standard WIFI: format with escaping`, () => assert.strictEqual(wifi.text, 'WIFI:T:WPA;S:Rumah\\;Ali;P:p@ss\\:word;;'));

      // WhatsApp: a local Malaysian number gets +60; the message is URL-encoded.
      await pick('qrType', 'wa');
      await page.fill('#qrWaPhone', '012-345 6789');
      await page.fill('#qrWaMsg', 'Salam, saya nak tempah 2 kek');
      const wa = decode((await save('#savePng')).path);
      const nums = await page.evaluate(() => ['+65 9123 4567', '0060123456789', '12', ''].map(window.__qr.waNumber));
      check(`${label}: WhatsApp QR opens a chat with the number and message`, () => {
        assert.strictEqual(wa.text, 'https://wa.me/60123456789?text=Salam%2C%20saya%20nak%20tempah%202%20kek');
        assert.deepStrictEqual(nums, ['6591234567', '60123456789', '', '']);
      });

      // Bank details as text.
      await pick('qrType', 'bank');
      await page.fill('#qrBank', 'Maybank');
      await page.fill('#qrAcc', '1234 5678 9012');
      await page.fill('#qrHolder', 'Ali bin Abu');
      const bank = decode((await save('#savePng')).path);
      check(`${label}: bank QR shows the details as text`, () => assert.strictEqual(bank.text, 'Bank: Maybank\nAccount number: 1234 5678 9012\nAccount holder: Ali bin Abu'));

      // Long text, highest tolerance; SVG.
      await pick('qrType', 'text');
      const long = `Pagewise ${'é 中 '.repeat(60)}`;
      await page.fill('#qrText', long);
      await page.selectOption('#qrEcc', 'H');
      const big = decode((await save('#savePng')).path);
      const info = await page.textContent('#qrInfo');
      const svg = await save('#saveSvg');
      check(`${label}: long Unicode text at the highest tolerance; SVG saved`, () => {
        assert.strictEqual(big.text, long);
        assert.match(info, /Version \d+/);
        assert.strictEqual(svg.name, 'kod-qr-text.svg');
        assert.match(fs.readFileSync(svg.path, 'utf8'), /^<svg [^>]*viewBox="0 0 \d+ \d+"/);
      });
      await page.fill('#qrText', 'x'.repeat(1500));
      const tooLong = await page.textContent('#status');
      check(`${label}: too much text gets a clear message`, () => assert.match(tooLong, /Too much text/));

      // Stamp on a PDF: all pages, bottom right.
      await page.fill('#qrText', 'Rujukan: INV-2026-001');
      await page.selectOption('#qrEcc', 'M');
      await page.click('#qrPdfBox summary');
      await page.setInputFiles('#qrPdfFile', { name: 'invois.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await page.evaluate(makePdf), 'base64') });
      await page.waitForFunction(() => !document.querySelector('#saveQrPdf').disabled);
      await pick('qrPages', 'all');
      const pdf = await save('#saveQrPdf');
      const pd = decode(pdf.path);
      check(`${label}: QR stamped on every page of the PDF and still readable`, () => {
        assert.strictEqual(pdf.name, 'invois-qr.pdf');
        assert.deepStrictEqual(pd.pages, [1, 1]);
        assert.strictEqual(pd.text, 'Rujukan: INV-2026-001');
      });

      // Remembered after a reload (but never the Wi-Fi password).
      await page.reload();
      const kept = await page.evaluate(() => [window.__qr.settings.type, document.querySelector('#qrText').value, document.querySelector('#qrWifiPass').value]);
      check(`${label}: choices are remembered, the Wi-Fi password is not`, () => assert.deepStrictEqual(kept, ['text', 'Rujukan: INV-2026-001', '']));

      const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await page.screenshot({ path: path.join(OUT, `qr-${label}.png`), fullPage: true });
      check(`${label}: fits the screen`, () => assert(ov <= 0, `${ov}px`));
      check(`${label}: no requests to other sites`, () => assert.deepStrictEqual(foreign, []));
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
