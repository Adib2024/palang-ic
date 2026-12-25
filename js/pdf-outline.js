// PDF bookmarks (the outline shown in a viewer's side panel): read the
// existing ones, suggest some from the document's headings, and write a new
// outline with pdf-lib.
import { loadPdfLib } from './pdf-kit.js';
import { pageLines, bodySize } from './pdf-layout.js';

/**
 * @typedef {{title: string, page: number, level: number}} Mark  page is 0-based, level 0 = top
 */

/** The outline already in the PDF, flattened (pdf.js document). */
export async function readOutline(doc) {
  const tree = await doc.getOutline().catch(() => null);
  const out = [];
  const walk = async (items, level) => {
    for (const it of items || []) {
      let page = 0;
      try {
        const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
        if (dest && dest[0]) page = typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0]);
      } catch { /* keep page 0 */ }
      out.push({ title: (it.title || '').trim() || '—', page, level });
      await walk(it.items, level + 1);
    }
  };
  await walk(tree, 0);
  return out;
}

/**
 * Bookmarks from headings: lines clearly bigger (or bold and bigger) than the
 * body text. The biggest heading size becomes level 0, the next level 1.
 */
export async function suggestOutline(doc, { maxPages = 300, onPage = () => {} } = {}) {
  const pages = [];
  const n = Math.min(doc.numPages, maxPages);
  for (let i = 1; i <= n; i++) {
    onPage(i, n);
    const pg = await doc.getPage(i);
    pages.push(await pageLines(pg));
    pg.cleanup();
  }
  const body = bodySize(pages);
  const found = [];
  pages.forEach((p, idx) => {
    p.lines.forEach((l, li) => {
      const text = l.text.replace(/\s+/g, ' ').trim();
      if (text.length < 2 || text.length > 90 || /^\d+$/.test(text)) return;
      const big = l.size >= body * 1.25 || (l.bold && l.size >= body * 1.12);
      if (big) found.push({ title: text, page: idx, li, size: Math.round(l.size * 2) / 2 });
    });
  });
  // Merge consecutive lines of one heading split over two lines.
  const merged = [];
  for (const f of found) {
    const prev = merged[merged.length - 1];
    if (prev && prev.page === f.page && prev.size === f.size && f.li === prev.li + 1 && prev.title.length + f.title.length < 90) {
      prev.title += ` ${f.title}`;
      prev.li = f.li;
    } else merged.push({ ...f });
  }
  const sizes = [...new Set(merged.map((m) => m.size))].sort((a, b) => b - a);
  return merged.slice(0, 200).map((m) => ({ title: m.title, page: m.page, level: Math.min(2, sizes.indexOf(m.size)) }));
}

/** Make levels valid: the first is 0 and none jumps more than one deeper. */
export function tidyLevels(marks) {
  let prev = -1;
  return marks.map((m) => {
    const level = Math.max(0, Math.min(m.level, prev + 1));
    prev = level;
    return { ...m, level };
  });
}

/**
 * Write `marks` as the PDF's outline (replacing any old one).
 * @param {Uint8Array} bytes
 * @param {Mark[]} marks
 * @param {{openPanel?: boolean}} [opts] open the bookmarks panel when the file is opened
 */
export async function writeOutline(bytes, marks, { openPanel = true } = {}) {
  const L = await loadPdfLib();
  const doc = await L.PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context;
  const N = (n) => L.PDFName.of(n);
  const pages = doc.getPages();
  const list = tidyLevels(marks.filter((m) => m.title.trim()));
  doc.catalog.delete(N('Outlines'));
  if (!list.length) {
    if (doc.catalog.get(N('PageMode')) === N('UseOutlines')) doc.catalog.delete(N('PageMode'));
    return doc.save();
  }
  // Build the tree: each node knows its children.
  const root = { kids: [] };
  const stack = [root];
  for (const m of list) {
    const node = { m, kids: [], ref: ctx.nextRef() };
    while (stack.length > m.level + 1) stack.pop();
    stack[stack.length - 1].kids.push(node);
    stack.push(node);
  }
  const rootRef = ctx.nextRef();
  const count = (node) => node.kids.reduce((n, k) => n + 1 + count(k), 0);
  const write = (node, parentRef) => {
    node.kids.forEach((k, i) => {
      const page = pages[Math.max(0, Math.min(pages.length - 1, k.m.page))];
      const dict = {
        Title: L.PDFHexString.fromText(k.m.title.trim()),
        Parent: parentRef,
        Dest: ctx.obj([page.ref, N('XYZ'), null, null, null]),
      };
      if (i > 0) dict.Prev = node.kids[i - 1].ref;
      if (i < node.kids.length - 1) dict.Next = node.kids[i + 1].ref;
      if (k.kids.length) {
        dict.First = k.kids[0].ref;
        dict.Last = k.kids[k.kids.length - 1].ref;
        dict.Count = -count(k); // closed: viewers show the top level first
      }
      ctx.assign(k.ref, ctx.obj(dict));
      write(k, k.ref);
    });
  };
  write(root, rootRef);
  ctx.assign(rootRef, ctx.obj({
    // Visible items: the top level (deeper levels start closed).
    Type: 'Outlines', First: root.kids[0].ref, Last: root.kids[root.kids.length - 1].ref, Count: root.kids.length,
  }));
  doc.catalog.set(N('Outlines'), rootRef);
  if (openPanel) doc.catalog.set(N('PageMode'), N('UseOutlines'));
  return doc.save();
}
