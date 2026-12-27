"""Site-wide navigation from groups.py: the "All tools" menu in every header,
the column footer, and on each tool page the breadcrumb (with its group)
and a "Related tools" row. Pages stay hand-editable: this only rewrites
those blocks, so run it after adding a tool or changing groups.

Usage (from the repo root): python3 -I tools/gen/nav.py
"""
import glob
import os
import re
import sys

G = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(os.path.dirname(G))
sys.path.insert(0, G)
from groups import GROUPS, group_of  # noqa: E402
from tools import TOOLS  # noqa: E402

BY = {t[0]: t for t in TOOLS}
GRID = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>'
CARET = '<svg class="caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'


def links(root, hrefs, cls=''):
    # A tool listed in groups.py but not registered yet is left out until it is.
    return ''.join(f'<li><a{cls} href="{root}{h}" data-i18n="{BY[h][4]}"></a></li>' for h in hrefs if h in BY)


def menu(root):
    groups = ''.join(
        f'<div class="menu-group tone-{tone}"><p class="menu-head" data-i18n="{tkey}"></p><ul>{links(root, hrefs)}</ul></div>'
        for gid, tone, tkey, _d, hrefs in GROUPS)
    return f'''      <nav class="nav-links" aria-label="Main">
        <details class="nav-menu">
          <summary data-i18n-attr="aria-label:navMenuOpen,title:navMenuOpen" aria-label="Open the tools menu">{GRID}<span data-i18n="navMenu">All tools</span>{CARET}</summary>
          <div class="menu-panel">
            <div class="menu-groups">{groups}</div>
            <div class="menu-foot"><a href="{root}#tools" data-i18n="navMenuAll">See all tools on the home page →</a><a href="{root}aliran-kerja/" data-i18n="navAdvanced">Advanced mode</a></div>
          </div>
        </details>
        <a class="nav-privacy" href="{root}privasi/" data-i18n="navPrivacy">Privacy</a>
      </nav>'''


def footer(root):
    cols = ''.join(
        f'<div class="footer-col"><p class="footer-head"><a href="{root}#grp-{gid}" data-i18n="{tkey}"></a></p><ul>{links(root, hrefs)}</ul></div>'
        for gid, tone, tkey, _d, hrefs in GROUPS)
    return f'''  <footer class="site-footer">
    <div class="container footer-grid">
      <div class="footer-brand">
        <a class="logo" href="{root}"><img src="{root}icons/icon.svg" alt="" width="28" height="28"><span>Pagewise</span></a>
        <p data-i18n="footerAboutText">Free document tools that work entirely in your browser. Your files never leave your device.</p>
        <p class="footer-links"><a href="{root}privasi/" data-i18n="privacyPage">Privacy</a><a href="{root}aliran-kerja/" data-i18n="navAdvanced">Advanced mode</a><a href="https://github.com/Adib2024/palang-ic" rel="noopener">GitHub</a></p>
      </div>
      <nav class="footer-tools" data-i18n-attr="aria-label:footerTools" aria-label="Tools">{cols}</nav>
    </div>
    <div class="container footer-bottom">
      <p data-i18n="footerGov">Not an official government site.</p>
      <p data-i18n="footerOpen">Open source (MIT)</p>
    </div>
  </footer>'''


def related(href):
    from parts import ICONS
    gid, tone, tkey, _d, hrefs = group_of(href)
    from groups import RELATED
    others = [h for h in RELATED.get(href, hrefs) if h != href and h in BY][:4]
    cards = ''.join(
        f'''
          <a class="rel-tool tone-{BY[h][2]}" href="../{h}"><span class="tool-icon solid" aria-hidden="true">{ICONS[BY[h][3]]}</span><span class="rel-body"><strong data-i18n="{BY[h][4]}"></strong><span data-i18n="{BY[h][5]}"></span></span></a>'''
        for h in others)
    return f'''  <!-- related -->
  <section class="related" aria-labelledby="relTitle">
    <div class="container">
      <h2 id="relTitle"><span data-i18n="relatedTitle">Related tools</span> · <a href="../#grp-{gid}" data-i18n="{tkey}"></a></h2>
      <div class="related-grid">{cards}
      </div>
    </div>
  </section>
  <!-- /related -->
'''


def crumbs(href):
    gid, tone, tkey, _d, _h = group_of(href)
    return f'<p class="crumbs"><a href="../" data-i18n="allTools">All tools</a> <span aria-hidden="true">/</span> <a href="../#grp-{gid}" data-i18n="{tkey}"></a></p>'


def apply(path, href):
    root = '' if href is None else '../'
    s = open(path).read()
    s = re.sub(r'      <nav class="nav-links"[\s\S]*?\n      </nav>', lambda m: menu(root), s, count=1)
    s = re.sub(r'  <footer class="site-footer">[\s\S]*?</footer>', lambda m: footer(root), s, count=1)
    if href in BY:
        s = re.sub(r'<p class="crumbs">[\s\S]*?</p>', lambda m: crumbs(href), s, count=1)
        s = re.sub(r'  <!-- related -->[\s\S]*?<!-- /related -->\n', '', s)
        s = s.replace('  </main>\n', '  </main>\n\n' + related(href), 1)
    open(path, 'w').write(s)


def main():
    apply(f'{R}/index.html', None)
    for p in sorted(glob.glob(f'{R}/*/index.html')):
        slug = os.path.basename(os.path.dirname(p)) + '/'
        if slug in ('tools/', 'tests/', 'vendor/'):
            continue
        apply(p, slug)
    print('navigation updated')


if __name__ == '__main__':
    main()
