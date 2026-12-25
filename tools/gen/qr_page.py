"""Write kod-qr/index.html (QR code maker). Usage: python3 -I tools/gen/qr_page.py"""
import os
import sys

G = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(os.path.dirname(G))
sys.path.insert(0, G)
from parts import page, ICONS  # noqa: E402

ICONS['qr'] = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="14" y="3" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="3" y="14" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M5.5 5.5h2v2h-2zM16.5 5.5h2v2h-2zM5.5 16.5h2v2h-2z" fill="currentColor"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM18 14h3M14 18v3" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>'

POS = ''.join(f'<label><input type="radio" name="qrPos" value="{v}"{" checked" if v == "br" else ""}><span data-i18n-attr="aria-label:qrPos_{v}" aria-label="{v}">{g}</span></label>'
              for v, g in [('tl', '◤'), ('tr', '◥'), ('mc', '●'), ('bl', '◣'), ('br', '◢')])

body = f'''      <div class="tool-layout qr-layout tone-sky" id="toolLayout">
        <section class="card qr-input" aria-labelledby="qrInTitle">
          <h2 id="qrInTitle"><span class="step">1</span><span data-i18n="qrContent">What goes in the code?</span></h2>
          <fieldset class="segmented">
            <legend class="sr-title" data-i18n="qrContent">What goes in the code?</legend>
            <label><input type="radio" name="qrType" value="link" checked><span data-i18n="qrTypeLink">Link</span></label>
            <label><input type="radio" name="qrType" value="text"><span data-i18n="qrTypeText">Text</span></label>
            <label><input type="radio" name="qrType" value="wifi"><span data-i18n="qrTypeWifi">Wi-Fi</span></label>
            <label><input type="radio" name="qrType" value="bank"><span data-i18n="qrTypeBank">Bank account</span></label>
          </fieldset>
          <div data-qr="link">
            <label class="field"><span data-i18n="qrLink">Web address</span>
              <input type="url" id="qrLink" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://"></label>
          </div>
          <div data-qr="text" hidden>
            <label class="field"><span data-i18n="qrText">Text</span>
              <textarea id="qrText" rows="5" maxlength="1500"></textarea></label>
          </div>
          <div data-qr="wifi" hidden>
            <label class="field"><span data-i18n="qrSsid">Network name (SSID)</span>
              <input type="text" id="qrSsid" autocomplete="off" spellcheck="false"></label>
            <label class="field"><span data-i18n="qrWifiPass">Password</span>
              <input type="text" id="qrWifiPass" autocomplete="off" spellcheck="false"></label>
            <label class="field"><span data-i18n="qrWifiAuth">Security</span>
              <select id="qrWifiAuth"><option value="WPA">WPA / WPA2 / WPA3</option><option value="WEP">WEP</option><option value="nopass" data-i18n="qrWifiOpen">None (open)</option></select></label>
            <label class="check"><input type="checkbox" id="qrWifiHidden"><span data-i18n="qrWifiHidden">Hidden network</span></label>
          </div>
          <div data-qr="bank" hidden>
            <label class="field"><span data-i18n="qrBankName">Bank</span>
              <input type="text" id="qrBank" autocomplete="off" data-i18n-attr="placeholder:qrBankPh" placeholder="e.g. Maybank"></label>
            <label class="field"><span data-i18n="qrAccNo">Account number</span>
              <input type="text" id="qrAcc" inputmode="numeric" autocomplete="off"></label>
            <label class="field"><span data-i18n="qrAccName">Account holder</span>
              <input type="text" id="qrHolder" autocomplete="off"></label>
            <label class="field"><span data-i18n="qrRef">Reference (optional)</span>
              <input type="text" id="qrRefText" autocomplete="off"></label>
            <p class="note" data-i18n="qrBankNote"></p>
          </div>
          <p class="hint" id="qrCount"></p>
        </section>

        <aside class="card options qr-out" aria-labelledby="qrOutTitle">
          <h2 id="qrOutTitle"><span class="step">2</span><span data-i18n="qrYours">Your QR code</span></h2>
          <div class="qr-preview"><img id="qrPreview" alt="" data-i18n-attr="alt:qrPreviewAlt"><p class="qr-empty" id="qrEmpty" data-i18n="qrEmpty">Fill in the details to see your code.</p></div>
          <p class="hint" id="qrInfo"></p>
          <div class="qr-style">
            <label class="field"><span data-i18n="qrEcc">Damage tolerance</span>
              <select id="qrEcc"><option value="L" data-i18n="qrEccL">Low (smallest)</option><option value="M" selected data-i18n="qrEccM">Medium</option><option value="Q" data-i18n="qrEccQ">High</option><option value="H" data-i18n="qrEccH">Highest (for print)</option></select></label>
            <label class="field"><span data-i18n="qrColour">Colour</span>
              <input type="color" id="qrColour" value="#111827"></label>
            <label class="field"><span data-i18n="qrSize">Image size</span>
              <select id="qrSize"><option value="512">512 px</option><option value="1024" selected>1024 px</option><option value="2048">2048 px</option></select></label>
          </div>
          <div class="buttons">
            <button type="button" class="primary" id="savePng" data-i18n="qrSavePng">Save PNG</button>
            <button type="button" id="saveSvg" data-i18n="qrSaveSvg">Save SVG</button>
            <button type="button" id="shareQr" data-i18n="pdfShare">Share</button>
          </div>
          <details class="advanced qr-pdf" id="qrPdfBox">
            <summary data-i18n="qrOnPdf">Put it on a PDF</summary>
            <label class="btn qr-pick"><input type="file" id="qrPdfFile" accept="application/pdf,.pdf"><span data-i18n="pdfChoose">Choose PDF</span></label>
            <p class="hint" id="qrPdfName"></p>
            <fieldset class="qr-pos-set">
              <legend data-i18n="qrPosLabel">Position</legend>
              <div class="pos-grid qr-pos">{POS}</div>
            </fieldset>
            <label class="range"><span data-i18n="qrPdfSize">Size</span><output id="qrMmOut">30 mm</output>
              <input type="range" id="qrMm" min="15" max="80" step="1" value="30"></label>
            <fieldset class="segmented small">
              <legend data-i18n="wmPages">Pages</legend>
              <label><input type="radio" name="qrPages" value="first" checked><span data-i18n="qrFirstPage">First page</span></label>
              <label><input type="radio" name="qrPages" value="all"><span data-i18n="wmAll">All</span></label>
            </fieldset>
            <button type="button" class="btn primary" id="saveQrPdf" disabled data-i18n="qrSavePdf">Save PDF with QR</button>
          </details>
          <p class="status" id="status" role="status" aria-live="polite"></p>
        </aside>
      </div>'''

os.makedirs(f'{R}/kod-qr', exist_ok=True)
open(f'{R}/kod-qr/index.html', 'w').write(page(
    '../', 'QR Code Maker · Pagewise', 'Make a QR code for a link, text, Wi-Fi or bank details, save it as PNG or SVG, or stamp it on a PDF — right in your browser.',
    'qrcode.js', 'sky', 'qr', 'toolQrTitle', 'qrLead', body))
print('wrote kod-qr/index.html')
