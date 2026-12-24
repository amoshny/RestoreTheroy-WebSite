"""Render the existing blog and fact-checked Restore Theory articles."""
import argparse
import json
import re
from datetime import date
from html import escape
from pathlib import Path

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
articles = json.loads((root / 'blog/articles.json').read_text())
pricing_source = (root / 'pricing.js').read_text()
pricing = json.loads(pricing_source.split("const rtPricing = ", 1)[1].split(";\n", 1)[0])
template = (root / 'tools/results-template.html').read_text()
template = template.replace('<a href="/#about">About</a>', '<a href="/blog/">Blog</a><a href="/#about">About</a>', 1)
template = template.replace('<a href="/#about">Meet Ace</a>', '<a href="/blog/">Blog &amp; Tips</a><a href="/#about">Meet Ace</a>', 1)


def write(relative, content):
    path = root / relative
    if path.exists() and 'data-site-metadata' not in content:
        existing = re.search(r'    <script type="application/ld\+json" data-site-metadata>.*?</script>\n', path.read_text(), re.S)
        if existing:
            content = content.replace('</head>', existing[0] + '</head>', 1)
    if not path.exists() or path.read_text() != content:
        if args.check:
            raise SystemExit('Stale blog page: ' + str(relative))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)


def render(title, description, path, image, main, schema=None, article=False):
    html = template
    html = html.replace('/pgh-redesign.css?v=20261128b', '/pgh-redesign.css?v=blog-20261217')
    values = {'TITLE': title, 'DESCRIPTION': description,
              'URL': 'https://restoretheory.net/' + path,
              'IMAGE': 'https://restoretheory.net' + image}
    for key, value in values.items():
        html = html.replace('{{' + key + '}}', escape(value, quote=True))
    if 'class="rt-price-comparison"' in main:
        html = html.replace('</head>', '    <link rel="stylesheet" href="/blog/price-comparison.css?v=1">\n</head>', 1)
    if article:
        html = html.replace('property="og:type" content="website"', 'property="og:type" content="article"', 1)
    if schema:
        html = html.replace('</head>', '    <script type="application/ld+json" data-site-metadata>\n    '
                            + json.dumps(schema, ensure_ascii=False) + '\n    </script>\n</head>', 1)
    return '\n'.join(line.rstrip() for line in html.replace('{{MAIN}}', main).split('\n'))


def sources(image, preview, width, sizes):
    if not preview:
        return f'src="{escape(image, quote=True)}"'
    return (f'src="{escape(preview, quote=True)}" '
            f'srcset="{escape(preview, quote=True)} 480w, {escape(image, quote=True)} {width}w" '
            f'sizes="{sizes}"')


def card(title, category, summary, image, alt, url, dimensions, preview=None, priority=False):
    return (f'<a class="rt-blog-card" href="{escape(url, quote=True)}">'
            f'<img src="{escape(preview or image, quote=True)}" alt="{escape(alt, quote=True)}" '
            f'width="{dimensions[0]}" height="{dimensions[1]}" '
            f'loading="{"eager" if priority else "lazy"}" '
            f'{"fetchpriority=high " if priority else ""}decoding="async">'
            f'<small>{escape(category)}</small><strong>{escape(title)}</strong>'
            f'<span>{escape(summary)} →</span></a>')


def price_comparison():
    # Generate static, indexable package estimates from the existing calculator data.
    # RVs are specialty quotes and are intentionally excluded from this comparison.
    service_ids = ('interior-only', 'essential')
    vehicle_ids = ('sedan', 'compact-suv', 'mid-suv', 'large-suv', 'truck')
    rows = []
    for vehicle_id in vehicle_ids:
        vehicle = pricing['vehicles'][vehicle_id]
        prices = [
            f"From ${pricing['services'][service_id]['base'] * vehicle['factor'] + vehicle['extra']}"
            if 'factor' in vehicle else 'Request a quote'
            for service_id in service_ids
        ]
        rows.append('<tr><th scope="row">' + escape(vehicle['name']) + '</th>'
                    + ''.join('<td>' + escape(price) + '</td>' for price in prices) + '</tr>')
    return ('<div class="rt-price-comparison" role="region" aria-label="Vehicle size pricing comparison" tabindex="0">'
            '<table><caption>Restore Theory starting prices by vehicle size</caption>'
            '<thead><tr><th scope="col">Vehicle</th>'
            + ''.join('<th scope="col">' + escape(pricing['services'][service_id]['name']) + '</th>'
                      for service_id in service_ids)
            + '</tr></thead><tbody>' + ''.join(rows) + '</tbody></table></div>'
            '<p>These are starting prices before any separately quoted treatments. '
            'For compact SUVs, pickups and <a href="/mobile-rv-detailing/">RV detailing</a>, '
            'send vehicle details to request an individual quote.</p>')


for article in articles:
    publication_date = date.fromisoformat(article['publicationDate'])
    slug = article['slug']
    url = 'https://restoretheory.net/blog/' + slug + '/'
    title = article['title']
    breadcrumbs = [{'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': 'https://restoretheory.net/'},
                   {'@type': 'ListItem', 'position': 2, 'name': 'Blog', 'item': 'https://restoretheory.net/blog/'},
                   {'@type': 'ListItem', 'position': 3, 'name': title, 'item': url}]
    schema = {'@context': 'https://schema.org', '@graph': [
        {'@type': 'BreadcrumbList', 'itemListElement': breadcrumbs},
        {'@type': 'BlogPosting', 'headline': title, 'description': article['description'],
         'url': url, 'image': 'https://restoretheory.net' + article['image'],
         'author': {'@type': 'Person', 'name': 'Ace'},
         'publisher': {'@type': 'Organization', 'name': 'Restore Theory', 'url': 'https://restoretheory.net/'},
         'datePublished': publication_date.isoformat()}]}
    sections = ''.join('<section><h2>' + escape(section['heading']) + '</h2>'
                       + ''.join('<p>' + escape(paragraph) + '</p>' for paragraph in section['paragraphs'])
                       + (price_comparison() if section.get('priceComparison') else '')
                       + '</section>' for section in article['sections'])
    links = ''.join(f'<li><a href="{escape(path, quote=True)}">{escape(label)}</a></li>'
                    for label, path in article['links'])
    hero_answer = (f'<p class="rt-detail-lead">{escape(article["heroAnswer"])}</p>'
                   if article.get('heroAnswer') else '')
    hero_links = ('<div class="rt-hero-actions">' + ''.join(
        f'<a class="{("rt-primary rt-hero-text" if i == 0 else "rt-quote-secondary")}" href="{escape(path, quote=True)}">{escape(label)}</a>'
        for i, (label, path) in enumerate(article.get('heroLinks', []))) + '</div>') if article.get('heroLinks') else ''
    case_links = ('<p>Compare real jobs with different cleaning needs: ' + ' and '.join(
        f'<a href="{escape(path, quote=True)}">{escape(label)}</a>'
        for label, path in article.get('caseLinks', [])) + '. These examples are not fixed-price quotes.</p>') if article.get('caseLinks') else ''
    related = ''.join(f'<a href="/blog/{escape(other["slug"], quote=True)}/">{escape(other["title"])} →</a>'
                      for other in articles if other != article)
    cover_source = sources(article['image'], article.get('imagePreview'), article['imageDimensions'][0], '(max-width: 700px) 90vw, 680px')
    main = f'''<main id="main-content">
      <nav class="container rt-detail-path" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="/blog/">Blog</a><span>/</span><span aria-current="page">{escape(title)}</span></nav>
      <header class="rt-detail-hero" id="top"><div class="container"><p class="rt-section-kicker">{escape(article['category']).upper()} · BY ACE</p><h1>{escape(title)}</h1><p class="rt-detail-lead">{escape(article['summary'])}</p>{hero_answer}{hero_links}<p class="rt-blog-date">Published <time datetime="{publication_date.isoformat()}">{publication_date.strftime('%B %-d, %Y')}</time> · Ace, Restore Theory</p></div></header>
      <article class="rt-detail-section"><div class="container rt-detail-reading"><figure class="rt-detail-photo rt-blog-cover"><img {cover_source} alt="{escape(article['imageAlt'], quote=True)}" width="{article['imageDimensions'][0]}" height="{article['imageDimensions'][1]}" decoding="async" fetchpriority="high"><figcaption>Real Restore Theory work</figcaption></figure>{sections}{case_links}<h2>Explore your options</h2><ul>{links}</ul><p>Send photos of your own vehicle for an assessment. Pricing and results depend on its size, materials and condition.</p></div></article>
      <nav class="rt-detail-section" aria-label="Related detailing advice"><div class="container"><h2>Related articles</h2><div class="rt-detail-link-list">{related}</div><p><a href="/blog/">All detailing tips →</a></p></div></nav>
    </main>'''
    write(Path('blog') / slug / 'index.html', render(title, article['description'], 'blog/' + slug + '/', article['image'], main, schema, True))

existing = [
    ('Will interior detailing remove every stain?', 'Interior care', 'What is included and when extra extraction may be needed.', '/images/results/categories/lexus-interior-preview.webp', 'Real tan cabin after interior detailing', '/blog/interior-stains-and-extraction/', [720, 900]),
    ('How to prepare for a mobile detail', 'Appointment prep', 'Parking, access and a useful photo checklist.', '/images/results/categories/tesla-white-side-preview.webp', 'Vehicle at a mobile detailing appointment', '/guides/prepare-for-mobile-detailing/', [960, 1200]),
    ('Interior or Full Detail?', 'Packages', 'Compare the two packages and their starting prices.', '/images/results/categories/bmw-interior-preview.webp', 'BMW cabin after detailing', '/guides/choose-a-detailing-package/', [720, 900])]
cards = ''.join(card(a['title'], a['category'], a['summary'], a['image'], a['imageAlt'], '/blog/' + a['slug'] + '/', a['imageDimensions'], a.get('imagePreview'), priority=(i == 0)) for i, a in enumerate(articles))
cards += ''.join(card(*item) for item in existing)
main = f'''<main id="main-content"><nav class="container rt-detail-path" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><span aria-current="page">Blog</span></nav><header class="rt-detail-hero" id="top"><div class="container"><p class="rt-section-kicker">DETAILING ADVICE</p><h1>Useful mobile detailing tips.</h1><p class="rt-detail-lead">Clear answers and real work examples for San Diego drivers choosing a detail.</p></div></header><section class="rt-detail-section"><div class="container rt-blog-grid">{cards}</div></section><section class="rt-detail-section"><div class="container rt-detail-reading"><p>Written from Restore Theory's actual services and photographed jobs. Every vehicle is different, so ask Ace to assess your own car before booking extras.</p><p><a href="/service-areas/">See the neighborhoods I serve</a> · <a href="/request-a-quote/">Request a detail</a></p></div></section></main>'''
write(Path('blog/index.html'), render('Mobile Detailing Blog & Tips', 'Practical mobile detailing prices, preparation and real job examples from Restore Theory in San Diego.', 'blog/', '/images/results/categories/tesla-equipment-preview.webp', main))
print(f'{len(articles)} new articles and the existing blog hub match blog/articles.json.')
