import sys
sys.path.insert(0, sys.argv[2])  # usage: home.py OUT.html GEN_DIR
from tools import TOOLS
from groups import GROUPS, POPULAR as SHORTCUTS
from parts import head, header, footer, ICONS, SHIELD
root = ''
def tool(href, tone, icon, tkey, dkey, soon=False):
    tag = 'div' if soon else 'a'
    attrs = f'class="tool tone-{tone} soon" aria-disabled="true"' if soon else f'class="tool tone-{tone}" href="{href}"'
    extra = '<em class="badge" data-i18n="soon">Coming soon</em>' if soon else '<span class="go"><span data-i18n="openTool">Open tool</span> →</span>'
    return f'''        <{tag} {attrs}>
          <span class="tool-icon" aria-hidden="true">{ICONS[icon]}</span>
          <span class="tool-body">
            <strong data-i18n="{tkey}"></strong>
            <span data-i18n="{dkey}"></span>
          </span>
          {extra}
        </{tag}>'''

# Highlighted on the dashboard with a "Popular" badge.
POPULAR = ['palang/', 'gabung-pdf/', 'tandatangan-pdf/']
# Added recently: a "New" badge so returning visitors notice them.
# Drop a tool from this list after a release or two.
NEW = ['kod-qr/', 'bookmark-pdf/', 'buang-kosong/', 'saiz-kertas/', 'ekstrak-gambar/']
BY = {t[0]: t for t in TOOLS}

def tool2(href, cat, tone, icon, tkey, dkey):
    cls = f'tool tone-{tone}' + (' popular' if href in POPULAR else ' is-new' if href in NEW else '')
    badge = ('\n            <em class="pop-badge" data-i18n="popular">Popular</em>' if href in POPULAR
             else '\n            <em class="pop-badge new-badge" data-i18n="newBadge">New</em>' if href in NEW else '')
    return f'''          <a class="{cls}" href="{href}" data-cat="{cat}">{badge}
            <span class="tool-icon solid" aria-hidden="true">{ICONS[icon]}</span>
            <span class="tool-body">
              <strong data-i18n="{tkey}"></strong>
              <span data-i18n="{dkey}"></span>
            </span>
          </a>
'''

def group(gid, tone, tkey, dkey, hrefs):
    cards = ''.join(tool2(*BY[h]) for h in hrefs if h in BY)
    return f'''        <section class="tool-group tone-{tone}" id="grp-{gid}" data-group="{gid}" aria-labelledby="grpT-{gid}">
          <div class="group-head">
            <h3 id="grpT-{gid}" data-i18n="{tkey}"></h3>
            <p data-i18n="{dkey}"></p>
          </div>
          <div class="tool-grid">
{cards}          </div>
        </section>
'''

def shortcut(href):
    _, cat, tone, icon, tkey, _d = BY[href]
    return f'''        <a class="shortcut tone-{tone}" href="{href}"><span class="tool-icon solid" aria-hidden="true">{ICONS[icon]}</span><span data-i18n="{tkey}"></span></a>
'''

html = head(root, 'Pagewise — Document tools that keep your files private',
  'Alat dokumen percuma yang jaga privasi: palang IC, gambar ke PDF dan lain-lain. Semua diproses dalam peranti anda — tiada apa-apa dimuat naik.',
  'home.js') + f'''
<body>
{header(root, 'tools')}

  <section class="hero home-hero">
    <div class="container">
      <p class="eyebrow">{SHIELD}<span data-i18n="pillLocal">100% on your device</span></p>
      <h1><span data-i18n="heroTitleA">All your document tools.</span> <span class="grad" data-i18n="heroTitleB">Zero uploads.</span></h1>
      <p class="lead" data-i18n="heroLead"></p>
      <div class="hero-cta">
        <a class="btn primary lg" href="#tools" data-i18n="heroBrowse">Browse all tools</a>
        <label class="btn lg hero-open"><input type="file" id="homeFiles" multiple accept="application/pdf,.pdf,image/*,.heic,.heif,.docx,.xlsx,.pptx"><span data-i18n="heroOpen">Open a file</span></label>
        <a class="btn lg" href="aliran-kerja/" data-i18n="navAdvanced">Advanced mode</a>
      </div>
      <p class="hero-drop-hint" data-i18n="heroDropHint">Or drop a file anywhere on this page — we'll show the tools that fit.</p>
      <p class="shortcut-title" data-i18n="heroPopular">Popular</p>
      <nav class="shortcuts" data-i18n-attr="aria-label:heroPopular" aria-label="Popular">
{''.join(shortcut(h) for h in SHORTCUTS)}      </nav>
      <div class="pills">
        <span class="pill">{SHIELD}<span data-i18n="pillFree">Free, no sign-up</span></span>
        <span class="pill">{SHIELD}<span data-i18n="pillOffline">Works offline</span></span>
        <span class="pill">{SHIELD}<span data-i18n="pillCount">36 tools</span></span>
      </div>
    </div>
  </section>

  <main class="page">
    <div class="container stack">
      <section id="tools" aria-labelledby="toolsTitle">
        <h2 id="toolsTitle" class="section-title" data-i18n="toolsHeading">Choose a tool</h2>
        <p class="section-sub" data-i18n="toolsSub"></p>
        <div class="tool-search" role="search">
          <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16 16 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          <input type="search" id="toolSearch" autocomplete="off" enterkeyhint="search"
                 data-i18n-attr="placeholder:searchTools,aria-label:searchToolsLabel" placeholder="Search tools… (e.g. compress, sign, word)" aria-label="Search tools">
          <kbd aria-hidden="true">/</kbd>
        </div>
        <div class="recent" id="recent" hidden></div>
        <div class="cat-chips" role="toolbar" data-i18n-attr="aria-label:catLabel" aria-label="Categories">
          <button type="button" class="chip" data-cat="all" aria-pressed="true" data-i18n="catAll">All</button>
          <button type="button" class="chip" data-cat="organize" aria-pressed="false" data-i18n="catOrganize"></button>
          <button type="button" class="chip" data-cat="edit" aria-pressed="false" data-i18n="catEdit"></button>
          <button type="button" class="chip" data-cat="convert" aria-pressed="false" data-i18n="catConvert"></button>
          <button type="button" class="chip" data-cat="optimize" aria-pressed="false" data-i18n="catOptimize"></button>
          <button type="button" class="chip" data-cat="security" aria-pressed="false" data-i18n="catSecurity"></button>
          <button type="button" class="chip" data-cat="image" aria-pressed="false" data-i18n="catImage"></button>
        </div>
        <p class="no-tools" id="noTools" role="status" hidden></p>
        <div class="tool-groups">
{''.join(group(*g) for g in GROUPS)}        </div>
      </section>

      <section id="privacy" class="card why" aria-labelledby="privacyTitle">
        <h2 id="privacyTitle" class="section-title" data-i18n="privacyHeading">Privacy, not just a promise</h2>
        <p class="section-sub" data-i18n="privacySub"></p>
        <ul class="features">
          <li class="feature tone-emerald"><span class="tool-icon" aria-hidden="true">{ICONS['lock']}</span><strong data-i18n="why1Title"></strong><span data-i18n="why1"></span></li>
          <li class="feature tone-indigo"><span class="tool-icon" aria-hidden="true">{ICONS['gift']}</span><strong data-i18n="why2Title"></strong><span data-i18n="why2"></span></li>
          <li class="feature tone-sky"><span class="tool-icon" aria-hidden="true">{ICONS['plane']}</span><strong data-i18n="why3Title"></strong><span data-i18n="why3"></span></li>
        </ul>
        <p class="pv-more"><a href="privasi/" data-i18n="pvMore">Read the full privacy page →</a></p>
        <details class="verify">
          <summary data-i18n="verifyTitle">How to verify it yourself</summary>
          <ul>
            <li data-i18n="how1"></li>
            <li data-i18n="how2"></li>
            <li data-i18n="how3"></li>
            <li data-i18n="how4"></li>
          </ul>
        </details>
      </section>
    </div>
  </main>
  <div class="drop-veil" id="dropVeil" hidden><p data-i18n="heroDropVeil">Drop to choose a tool</p></div>

{footer(root)}
</body>
</html>
'''
open(sys.argv[1], 'w').write(html)
