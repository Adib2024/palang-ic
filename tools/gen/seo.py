"""Search engines: a canonical URL and og:url on every page, plus sitemap.xml
and robots.txt. Run after adding a page: python3 -I tools/gen/seo.py
(register.py runs it too)."""
import datetime
import glob
import os
import re

G = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(os.path.dirname(G))
BASE = 'https://adib2024.github.io/palang-ic/'
# Pages that only make sense after sharing a file to the app.
NOINDEX = {'kongsi/'}


def pages():
    out = ['']
    for p in sorted(glob.glob(f'{R}/*/index.html')):
        slug = os.path.basename(os.path.dirname(p)) + '/'
        if slug not in ('tools/', 'tests/', 'vendor/'):
            out.append(slug)
    return out


def tag_page(slug):
    path = f'{R}/{slug}index.html'
    s = open(path).read()
    url = BASE + slug
    s = re.sub(r'\n  <link rel="canonical"[^>]*>', '', s)
    s = re.sub(r'\n  <meta property="og:url"[^>]*>', '', s)
    s = re.sub(r'\n  <meta name="robots"[^>]*>', '', s)
    extra = f'\n  <link rel="canonical" href="{url}">\n  <meta property="og:url" content="{url}">'
    if slug in NOINDEX:
        extra += '\n  <meta name="robots" content="noindex">'
    s = s.replace('\n  <meta property="og:type"', extra + '\n  <meta property="og:type"', 1)
    # Speed: fetch the shared modules alongside the page's own script instead
    # of discovering them one import at a time.
    root = '' if slug == '' else '../'
    s = re.sub(r'\n  <link rel="modulepreload"[^>]*>', '', s)
    hints = ''.join(f'\n  <link rel="modulepreload" href="{root}js/{m}">' for m in ('page.js', 'i18n.js', 'storage.js'))
    s = s.replace('\n  <script type="module"', hints + '\n  <script type="module"', 1)
    open(path, 'w').write(s)


def main():
    today = datetime.date.today().isoformat()
    urls = []
    for slug in pages():
        tag_page(slug)
        if slug not in NOINDEX:
            prio = '1.0' if slug == '' else '0.8'
            urls.append(f'  <url><loc>{BASE}{slug}</loc><lastmod>{today}</lastmod><priority>{prio}</priority></url>')
    open(f'{R}/sitemap.xml', 'w').write(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + '\n'.join(urls) + '\n</urlset>\n')
    open(f'{R}/robots.txt', 'w').write(f'User-agent: *\nAllow: /\nDisallow: /palang-ic/kongsi/\n\nSitemap: {BASE}sitemap.xml\n')
    print(f'seo: {len(urls)} pages in sitemap.xml')


if __name__ == '__main__':
    main()
