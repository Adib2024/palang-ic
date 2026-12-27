"""Tool groups: the dashboard sections, the header menu, the footer and each
tool page's breadcrumb and related tools all come from here.
(id, tone, title key, description key, [tool hrefs in order])"""
GROUPS = [
    ('organize', 'rose', 'grpOrganize', 'grpOrganizeDesc', ['gabung-pdf/', 'pisah-pdf/', 'susun-pdf/', 'putar-pdf/', 'potong-pdf/', 'saiz-kertas/', 'buang-kosong/', 'bookmark-pdf/']),
    ('edit', 'violet', 'grpEdit', 'grpEditDesc', ['tandatangan-pdf/', 'edit-pdf/', 'isi-borang/', 'watermark-pdf/', 'nombor-pdf/']),
    ('convert', 'amber', 'grpConvert', 'grpConvertDesc', ['gambar-pdf/', 'pdf-gambar/', 'ekstrak-gambar/', 'pdf-word/', 'word-pdf/', 'pdf-excel/', 'pdf-powerpoint/', 'imbas/']),
    ('optimize', 'emerald', 'grpOptimize', 'grpOptimizeDesc', ['kecilkan-pdf/', 'ocr-pdf/', 'banding-pdf/']),
    ('security', 'indigo', 'grpSecurity', 'grpSecurityDesc', ['palang/', 'hitamkan-pdf/', 'lindungi-pdf/', 'buka-kunci-pdf/', 'buang-metadata/', 'ratakan-pdf/']),
    ('image', 'sky', 'grpImage', 'grpImageDesc', ['kecil-gambar/', 'tukar-gambar/', 'gambar-pasport/', 'nota-gambar/', 'kolaj-gambar/', 'kod-qr/']),
]
# Shortcuts in the dashboard hero.
POPULAR = ['palang/', 'gabung-pdf/', 'tandatangan-pdf/', 'kecilkan-pdf/']


def group_of(href):
    return next(g for g in GROUPS if href in g[4])


# "Related tools" under a page: the next step people usually need, when that
# is not simply the rest of the tool's own group. Others use their group.
RELATED = {
    'palang/': ['kolaj-gambar/', 'kecil-gambar/', 'hitamkan-pdf/', 'gambar-pdf/'],
    'imbas/': ['buang-kosong/', 'ocr-pdf/', 'kecilkan-pdf/', 'saiz-kertas/'],
    'buang-kosong/': ['saiz-kertas/', 'kecilkan-pdf/', 'ocr-pdf/', 'susun-pdf/'],
    'saiz-kertas/': ['buang-kosong/', 'kecilkan-pdf/', 'potong-pdf/', 'gabung-pdf/'],
    'gambar-pasport/': ['kecil-gambar/', 'tukar-gambar/', 'kolaj-gambar/', 'palang/'],
    'kolaj-gambar/': ['palang/', 'kecil-gambar/', 'gambar-pdf/', 'kecilkan-pdf/'],
    'ocr-pdf/': ['pdf-word/', 'kecilkan-pdf/', 'bookmark-pdf/', 'imbas/'],
}
