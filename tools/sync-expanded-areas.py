"""Generate approved expanded-area pages using the existing neighborhood layout."""
import argparse
import json
import re
from html import escape
from pathlib import Path

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
origin = 'https://restoretheory.net'
areas = json.loads((root / 'service-areas.json').read_text())
by_slug = {a['slug']: a for a in areas}
copy = json.loads((root / 'tools/expanded-area-data.json').read_text())
template = (root / 'tools/expanded-area-template.html').read_text()
from sync_area_visuals import interior_feature
prices = json.loads((root / 'pricing.js').read_text().split('const rtPricing = ', 1)[1].split(';\n', 1)[0])['services']
assert len(by_slug) == len(areas), 'Duplicate service area slug'
assert set(a['slug'] for a in copy).issubset(by_slug), 'Expanded area data must reference existing service areas'
assert len({a['description'] for a in copy}) == len(copy), 'Duplicate area metadata'
assert len({by_slug[a['slug']]['hero_image']['src'] for a in copy}) == len(copy), 'Reuse of area portfolio hero'
for a in copy:
    slug = a['slug']
    area = by_slug[slug]
    assert a['name'] == area['name'] and re.fullmatch(r'[a-z0-9-]+', slug)
    img = area['hero_image']
    assert img['src'].startswith('/images/') and (root / img['src'][1:]).is_file()
    assert img['width'] > 0 and img['height'] > 0 and a['image_alt']
    name = a['name']
    url = origin + '/mobile-detailing-' + slug + '/'
    title = 'Mobile Auto Detailing ' + name
    metadata = {'@context': 'https://schema.org', '@graph': [
        {'@type': 'BreadcrumbList', 'itemListElement': [
            {'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': origin + '/'},
            {'@type': 'ListItem', 'position': 2, 'name': 'Service Areas', 'item': origin + '/service-areas/'},
            {'@type': 'ListItem', 'position': 3, 'name': title, 'item': url}]},
        {'@type': 'Service', '@id': url + '#service', 'name': 'Mobile auto detailing in ' + name,
         'serviceType': 'Mobile auto detailing', 'provider': {'@id': origin + '/#business'},
         'areaServed': {'@type': 'Place', 'name': name + ', California'}, 'url': url}
    ]}
    planning = ''.join('<p' + (' class="rt-detail-lead"' if i == 0 else '') + '>' + escape(p) + '</p>'
                       for i, p in enumerate(a['planning']))
    if a.get('neighborNote'):
        note = a['neighborNote']
        assert note['slug'] in by_slug and note['slug'] != slug
        planning += (f'<p>{escape(note["text"])} <a href="/mobile-detailing-{note["slug"]}/">'
                     f'Mobile detailing in {escape(note["label"])} →</a></p>')
    source_link = (f'<a class="rt-inline-link" href="{escape(a["source"])}">{escape(a["sourceLabel"])} ↗</a> · '
                   if a.get('source') else '')
    planning += ('<p>' + source_link + '<a href="/guides/prepare-for-mobile-detailing/">Mobile appointment checklist</a></p>')
    questions = ''.join(f'<details class="rt-faq-item"><summary>{escape(q)}</summary><div>{escape(answer)}</div></details>'
                        for q, answer in a['questions'])
    links = ''.join(f'<a href="/mobile-detailing-{other}/">Mobile detailing in {escape(by_slug[other]["name"])} →</a>'
                    for other in a['related'])
    local_case = ''
    if a.get('localCase'):
        case = a['localCase']
        assert len(case['images']) == 2, slug
        figures = ''
        for photo in case['images']:
            assert photo['src'].startswith('/images/') and (root / photo['src'][1:]).is_file(), photo['src']
            assert photo['width'] > 0 and photo['height'] > 0
            figures += (f'<figure class="rt-detail-photo"><img src="{escape(photo["src"])}" '
                        f'width="{photo["width"]}" height="{photo["height"]}" '
                        f'loading="lazy" decoding="async" alt="{escape(photo["alt"])}">'
                        f'<figcaption>{escape(photo["caption"])}</figcaption></figure>')
        local_case = (
            '        <section class="rt-detail-section" aria-labelledby="area-local-case"><div class="container">'
            f'<h2 id="area-local-case">{escape(case["title"])}</h2>'
            f'<p class="rt-detail-lead">{escape(case["description"])}</p>'
            f'<div class="rt-detail-compare">{figures}</div>'
            f'<p><a class="rt-inline-link" href="/request-a-quote/?area={slug}">Request your own detail →</a></p>'
            '</div></section>\n'
        )
    values = {
        'TITLE': escape(title + ' | Restore Theory'), 'DESCRIPTION': escape(a['description']),
        'CANONICAL': url, 'OG_IMAGE': origin + img['src'],
        'METADATA': json.dumps(metadata, ensure_ascii=False, separators=(',', ':')),
        'QUOTE_URL': '/request-a-quote/?area=' + slug, 'AREA_NAME': escape(name),
        'HERO': escape(a['hero']), 'IMAGE_SRC': img['src'], 'IMAGE_ALT': escape(img.get('alt', a['image_alt'])),
        'IMAGE_WIDTH': img['width'], 'IMAGE_HEIGHT': img['height'],
        'PLANNING_TITLE': escape(a['planningTitle']), 'PLANNING': planning,
        'INTERIOR_PRICE': prices['interior-only']['base'], 'FULL_PRICE': prices['essential']['base'],
        'QUESTIONS': questions, 'PROOF': escape(a['proof']), 'PROOF_URL': a['proofURL'],
        'PROOF_LABEL': escape(a['proofLabel']), 'RELATED_LINKS': links,
        'INTERIOR_FEATURE': interior_feature(area, areas.index(area)), 'LOCAL_CASE': local_case,
    }
    page = re.sub(r'\{\{([A-Z_]+)\}\}', lambda m: str(values[m[1]]), template)
    assert '{{' not in page, slug
    path = root / ('mobile-detailing-' + slug) / 'index.html'
    if not path.is_file() or path.read_text() != page:
        if args.check:
            raise SystemExit('Expanded area page out of date: ' + slug)
        path.parent.mkdir(exist_ok=True)
        path.write_text(page)
print(f'{len(copy)} expanded area pages match the approved content and shared layout.')
