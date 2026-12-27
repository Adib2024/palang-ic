// Shared boot for simple pages: language toggle, i18n and offline support.
import { applyI18n, loadLang } from './i18n.js';
import * as store from './storage.js';
import { registerServiceWorker } from './pwa.js';

/**
 * @param {(lang: string) => void} [onLang] called after every language change
 * @returns {{ lang: () => string }}
 */
export function initPage(onLang) {
  let lang = store.load('lang', 'en') === 'ms' ? 'ms' : 'en';
  watchErrors(() => lang);
  const sync = () => {
    applyI18n(document, lang);
    document.querySelectorAll('[data-lang]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
    });
    if (onLang) onLang(lang);
    refreshGuide();
  };
  let refreshGuide = () => {};
  document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
    const next = b.dataset.lang === 'ms' ? 'ms' : 'en';
    store.save('lang', next);
    // Switch in one go once the strings are here (BM loads on demand).
    loadLang(next).then(() => { lang = next; sync(); });
  }));
  // Fetch Bahasa Melayu as soon as someone reaches for the button.
  document.querySelectorAll('[data-lang="ms"]').forEach((b) => ['pointerenter', 'focus', 'touchstart'].forEach((ev) => b.addEventListener(ev, () => loadLang('ms'), { passive: true })));
  // Bahasa Melayu is loaded on demand (js/i18n-ms.js): redraw the tool's own text
  // once it has arrived.
  document.addEventListener('dokujaga:i18n', () => { if (onLang) onLang(lang); refreshGuide(); });
  sync();
  rememberTool();
  registerServiceWorker();
  // Files handed over from another tool or app: give them to this tool once
  // its own setup (which runs right after initPage) is done.
  // (Only fetched when a file is actually waiting.)
  if (/[?&]from=inbox/.test(location.search)) setTimeout(() => { import('./handoff.js').then((m) => m.deliverInbox()).catch(() => {}); }, 0);
  // Steps bar, quick picks and the phone save bar, once the tool has set its
  // controls up.
  // Loaded separately so the tool itself is ready first (helps older phones).
  setTimeout(() => { import('./guide.js').then((m) => { refreshGuide = m.initGuide(() => lang); }).catch(() => {}); }, 0);
  return { lang: () => lang };
}

/** Remember this tool for the dashboard's "Recently used" row (this browser only). */
export function rememberTool() {
  const m = /\/([a-z0-9-]+)\/(?:index\.html)?$/.exec(location.pathname);
  if (!m || m[1] === 'kongsi' || m[1] === 'privasi' || !document.querySelector('.tool-hero')) return;
  const href = `${m[1]}/`;
  store.save('recent', [href, ...store.load('recent', []).filter((h) => h !== href)].slice(0, 6));
}

/**
 * Something failed that the tool did not handle: say so (instead of a button
 * that silently does nothing) and offer a reload. Errors from browser
 * extensions, a cancelled share sheet and harmless layout warnings are ignored.
 */
function watchErrors(getLang) {
  let shown = 0;
  const show = () => {
    if (Date.now() - shown < 8000 || document.querySelector('.error-toast')) return;
    shown = Date.now();
    import('./i18n.js').then(({ t }) => {
      const box = document.createElement('div');
      box.className = 'error-toast';
      box.setAttribute('role', 'alert');
      const msg = document.createElement('p');
      msg.textContent = t(getLang(), 'errUnexpected');
      const reload = document.createElement('button');
      reload.type = 'button';
      reload.className = 'btn primary';
      reload.textContent = t(getLang(), 'errReload');
      reload.addEventListener('click', () => location.reload());
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'btn';
      close.textContent = t(getLang(), 'errDismiss');
      close.addEventListener('click', () => box.remove());
      const row = document.createElement('div');
      row.className = 'error-toast-buttons';
      row.append(reload, close);
      box.append(msg, row);
      document.body.appendChild(box);
    }).catch(() => {});
  };
  const ignored = (err, file) => {
    const name = err && err.name;
    const text = String((err && err.message) || err || '');
    if (name === 'AbortError' || name === 'NotAllowedError') return true;
    if (/ResizeObserver loop|Script error\.?$/i.test(text)) return true;
    return !!file && !file.startsWith(location.origin);
  };
  window.addEventListener('error', (e) => { if (e.error !== undefined && !ignored(e.error, e.filename)) show(); });
  window.addEventListener('unhandledrejection', (e) => { if (!ignored(e.reason, '')) show(); });
}
