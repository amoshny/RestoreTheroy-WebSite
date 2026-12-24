"""Build lightweight area-card derivatives from existing portfolio previews."""
import argparse
import json
from pathlib import Path
from PIL import Image, ImageOps

root = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
areas = json.loads((root / 'service-areas.json').read_text())
legacy = {'4s-ranch', 'carmel-mountain-ranch', 'mira-mesa', 'miramar', 'poway',
          'rancho-bernardo', 'rancho-penasquitos', 'sabre-springs',
          'scripps-ranch', 'torrey-highlands'}
for area in areas:
    if area['slug'] not in legacy:
        continue
    source = root / area['hero_image']['src'].lstrip('/')
    target = root / area['card_image']['src'].lstrip('/')
    with Image.open(source) as original:
        thumb = ImageOps.exif_transpose(original).convert('RGB')
        thumb.thumbnail((480, 600), Image.Resampling.LANCZOS)
        if args.check:
            assert target.is_file() and target.stat().st_size < 100_000, target
            with Image.open(target) as actual:
                assert actual.size == thumb.size, target
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            thumb.save(target, 'WEBP', quality=68, method=6)
        assert (area['card_image']['width'], area['card_image']['height']) == thumb.size
print('10 optimized legacy area card images verified.')
