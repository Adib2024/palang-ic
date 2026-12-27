// Browser test for Extract Images from PDF: a JPEG photo (drawn on two pages),
// a see-through PNG and a tiny icon. Checks original resolution, de-duplication,
// the small-image filter, formats, and the ZIP.
// Run: NODE_PATH="$(npm root -g)" node tests/extract-test.cjs [outDir]
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const serve = require('./serve.cjs');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'output'));
const PHOTO = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-back.jpg')).toString('base64');
// List a ZIP (or one image) with sizes and whether a corner pixel is see-through.
const PY = `
import sys, io, json, zipfile
from PIL import Image
p = sys.argv[1]
def info(name, data):
    im = Image.open(io.BytesIO(data))
    a = im.convert('RGBA').getpixel((0, 0))[3]
    return [name, im.format, im.size[0], im.size[1], a]
if p.endswith('.zip'):
    z = zipfile.ZipFile(p)
    print(json.dumps([info(n, z.read(n)) for n in z.namelist()]))
else:
    print(json.dumps([info(p.split('/')[-1], open(p, 'rb').read())]))
`;
const list = (f) => JSON.parse(execFileSync('python3', ['-I', '-c', PY, f], { encoding: 'utf8' }));

async function makePdf(photo) {
  const L = await import('/vendor/pdf-lib/pdf-lib.esm.min.js');
  const d = await L.PDFDocument.create();
  const jpg = await d.embedJpg(Uint8Array.from(atob(photo), (c) => c.charCodeAt(0)));
  // A 300×200 PNG: transparent with a red disc.
  const c = document.createElement('canvas');
  c.width = 300; c.height = 200;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e11d48';
  ctx.beginPath(); ctx.arc(150, 100, 80, 0, 7); ctx.fill();
  const pngBytes = await new Promise((r) => c.toBlob(async (b) => r(new Uint8Array(await b.arrayBuffer())), 'image/png'));
  const png = await d.embedPng(pngBytes);
  const ic = document.createElement('canvas');
  ic.width = 20; ic.height = 20;
  ic.getContext('2d').fillRect(0, 0, 20, 20);
  const icon = await d.embedPng(await new Promise((r) => ic.toBlob(async (b) => r(new Uint8Array(await b.arrayBuffer())), 'image/png')));
  let p = d.addPage([595, 842]);
  p.drawImage(jpg, { x: 50, y: 400, width: 400, height: 252 });
  p.drawImage(icon, { x: 50, y: 780, width: 20, height: 20 });
  p = d.addPage([595, 842]);
  p.drawImage(png, { x: 100, y: 500, width: 300, height: 200 });
  p.drawImage(jpg, { x: 50, y: 100, width: 200, height: 126 }); // same photo again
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
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(m.text()); });
      const save = async (name) => {
        const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#saveImgs')]);
        const p = path.join(OUT, `${label}-${name || dl.suggestedFilename()}`);
        await dl.saveAs(p);
        return { name: dl.suggestedFilename(), path: p };
      };

      await page.goto(origin + '/ekstrak-gambar/');
      const src = Buffer.from(await page.evaluate(makePdf, PHOTO), 'base64');
      await page.setInputFiles('#pickFiles', { name: 'risalah.pdf', mimeType: 'application/pdf', buffer: src });
      await page.waitForFunction(() => !document.querySelector('#saveImgs').disabled && /2 of 2/.test(document.querySelector('#exSummary').textContent));
      const summary = await page.textContent('#exSummary');
      check(`${label}: photo listed once, small icon hidden`, () => assert.match(summary, /^2 of 2 images chosen.*1 small ones hidden/));

      const zip = await save();
      const z = list(zip.path);
      check(`${label}: ZIP has the photo as JPG at full size and the see-through image as PNG`, () => {
        assert.strictEqual(zip.name, 'risalah-gambar.zip');
        assert.deepStrictEqual(z, [['risalah-hlm1-1.jpg', 'JPEG', 1712, 1080, 255], ['risalah-hlm2-1.png', 'PNG', 300, 200, 0]]);
      });

      // Only the PNG, forced to JPG: one file (no ZIP), transparency on white.
      await page.locator('.ex-grid .page-card').first().locator('.page-thumb').click();
      await page.click('label:has(> input[name="exFormat"][value="jpg"]) span');
      const one = await save();
      const o = list(one.path);
      check(`${label}: a single image saves as one file; JPG puts transparency on white`, () => {
        assert.strictEqual(one.name, 'risalah-hlm2-1.jpg');
        assert.deepStrictEqual(o[0].slice(1), ['JPEG', 300, 200, 255]);
      });

      await page.check('#exSmall');
      const withSmall = await page.textContent('#imgCount');
      check(`${label}: small images can be included`, () => assert.strictEqual(withSmall, '3'));
      await page.reload();
      const kept = await page.evaluate(() => ({ ...window.__extract.settings }));
      check(`${label}: choices are remembered`, () => assert.deepStrictEqual(kept, { format: 'jpg', small: true }));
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
