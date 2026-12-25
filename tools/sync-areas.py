"""Keep the two neighborhood card grids aligned with service-areas.json."""
import argparse
import json
import re
from html import escape
from pathlib import Path

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
areas = json.loads((root / 'service-areas.json').read_text())
def card(area):
    image = area.get('card_image', {'src': f'/images/areas/{area["slug"]}.jpg', 'width': 640, 'height': 455})
    return (f'                    <a class="rt-area-image-card" href="/mobile-detailing-{area["slug"]}/">'
            f'<img src="{escape(image["src"])}" width="{image["width"]}" height="{image["height"]}" loading="lazy" decoding="async" '
            f'alt=""><span>{escape(area["name"])}</span></a>')

priority_slugs = ["rancho-penasquitos","scripps-ranch","poway","rancho-bernardo","mira-mesa","4s-ranch","carmel-valley","pacific-beach","la-jolla","del-mar"]
# Stable ordering: high-priority and then medium-priority existing destinations;
# the remaining authentic service areas keep their existing order.
priority = {slug: rank for rank, slug in enumerate(priority_slugs)}
assert set(priority_slugs).issubset({area['slug'] for area in areas})
ordered_areas = sorted(areas, key=lambda area: priority.get(area['slug'], len(priority)))
cards = '\n'.join(card(area) for area in ordered_areas)
for relative in ('index.html', 'service-areas/index.html'):
    path = root / relative
    old = path.read_text()
    pattern = r'(<div class="rt-area-image-grid">).*?(</div>)'
    closing_indent = '                ' if relative.startswith('service-areas/') else '            '
    new, count = re.subn(pattern, lambda match: match[1] + '\n' + cards + '\n' + closing_indent + match[2], old, count=1, flags=re.S)
    if count != 1:
        raise SystemExit(f'Missing area card grid in {relative}')
    if old != new:
        if args.check:
            raise SystemExit(f'Area cards out of date in {relative}')
        path.write_text(new)
print(f'Area cards match {len(areas)} service areas.')
