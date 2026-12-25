"""Keep established area pages aligned with service-areas.json photo choices."""
import argparse
import json
import re
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXPANDED = {a['slug'] for a in json.loads((ROOT / 'tools/expanded-area-data.json').read_text())}
PRICES = json.loads((ROOT / 'pricing.js').read_text().split('const rtPricing = ', 1)[1].split(';\n', 1)[0])['services']


def interior_feature(area, index):
    image = area['interior_image']
    assert (ROOT / image['src'].lstrip('/')).is_file(), image['src']
    variant = ('image-left', 'image-right', 'image-wide')[index % 3]
    name = escape(area['name'])
    return (
        f'<section class="rt-detail-section rt-interior-feature rt-interior-feature--{variant}" '
        f'aria-labelledby="interior-{area["slug"]}"><div class="container rt-interior-grid">'
        f'<figure><img src="{escape(image["src"])}" alt="{escape(image["alt"])}" '
        f'width="{image["width"]}" height="{image["height"]}" loading="lazy" decoding="async">'
        '<figcaption>Real Restore Theory work · interior portfolio example</figcaption></figure>'
        f'<div class="rt-interior-copy"><p class="rt-section-kicker">INSIDE THE DETAILS</p>'
        f'<h2 id="interior-{area["slug"]}">A clean cabin, down to the details.</h2>'
        '<p>This finished interior is from the wider Restore Theory portfolio. '
        f'For a car in {name}, Ace can assess the cabin, explain the options and confirm the quote before work begins.</p>'
        '<div class="rt-detail-link-list"><a href="/interior-detailing/">Explore Interior Detail →</a>'
        f'<a href="/request-a-quote/?area={area["slug"]}">Request a quote in {name} →</a></div>'
        '</div></div></section>'
    )


def sync_page(area, index, check):
    slug = area['slug']
    path = ROOT / f'mobile-detailing-{slug}/index.html'
    old = path.read_text()
    new = old
    image = area['hero_image']
    assert (ROOT / image['src'].lstrip('/')).is_file(), image['src']
    pattern = r'(<figure class="rt-detail-photo"><img )[^>]+(?=><figcaption>)'
    match = re.search(pattern, new)
    assert match, path
    alt_match = re.search(r'alt="([^"]*)"', match.group(0))
    alt = image.get('alt', alt_match.group(1) if alt_match else 'Real Restore Theory portfolio vehicle')
    attributes = (f'src="{escape(image["src"])}" alt="{escape(alt)}" '
                  f'width="{image["width"]}" height="{image["height"]}" fetchpriority="high" decoding="async"')
    new, count = re.subn(pattern, lambda m: m.group(1) + attributes, new, count=1)
    assert count == 1
    if image.get('alt'):
        new, count = re.subn(r'(<meta property="og:image" content=")[^"]+',
                             lambda m: m.group(1) + 'https://restoretheory.net' + image['src'], new, count=1)
        assert count == 1
    price_line = (f'<p class="rt-area-hero-prices"><a href="/interior-detailing/">Interior from '
                  f'${PRICES["interior-only"]["base"]}</a><span aria-hidden="true"> · </span>'
                  f'<a href="/essential-detail/">Full from ${PRICES["essential"]["base"]}</a></p>')
    if 'rt-area-hero-prices' not in new:
        action = '<div class="rt-hero-actions">'
        assert action in new
        new = new.replace(action, price_line + action, 1)
    new, count = re.subn(r'(<div class="rt-hero-actions"><a[^>]+>)Request a Detail',
                         r'\1Request a Quote', new, count=1)
    assert count == 1 or 'Request a Quote</a>' in new
    feature = interior_feature(area, index)
    if 'rt-interior-feature' in new:
        new, count = re.subn(r'<section class="rt-detail-section rt-interior-feature .*?</section>', feature, new, count=1)
        assert count == 1
    else:
        marker = '<section class="rt-detail-section" aria-labelledby="area-questions">'
        if marker not in new:
            marker = '<section class="rt-detail-section" aria-labelledby="area-proof">'
        if marker not in new:
            marker = '<nav class="rt-detail-section" aria-label="Next steps">'
        assert marker in new
        new = new.replace(marker, feature + '\n        ' + marker, 1)
    if new != old:
        if check:
            raise SystemExit(f'Area visual out of date: {slug}')
        path.write_text(new)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    areas = json.loads((ROOT / 'service-areas.json').read_text())
    for i, area in enumerate(areas):
        if area['slug'] not in EXPANDED:
            sync_page(area, i, args.check)
    print(f'{len(areas) - len(EXPANDED)} established area pages match their image source.')
