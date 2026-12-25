"""Import owner-approved Drive images without storing their PNG originals in Git.

Run with --source-dir pointing to a local folder containing IMG_8319.PNG etc.
The output files are deterministic WebP assets; originals stay in the source folder.
"""
import argparse
from pathlib import Path
from PIL import Image, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parent.parent
PHOTOS = {
    'poway': ('8319', [(1030, 0, 1206, 38)]),
    'carmel-valley': ('8320', [(918, 585, 1005, 651)]),
    'mission-valley': ('8321', [(1110, 670, 1206, 800)]),
    'mira-mesa': ('8322', []),
    'clairemont': ('8325', []),
    'escondido': ('8326', []),
}

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source-dir', type=Path, required=True)
args = parser.parse_args()
target = ROOT / 'images/areas'
target.mkdir(parents=True, exist_ok=True)
for slug, (number, redactions) in PHOTOS.items():
    src = args.source_dir / f'IMG_{number}.PNG'
    with Image.open(src) as original:
        image = ImageOps.exif_transpose(original).convert('RGB')
        for bounds in redactions:
            patch = image.crop(bounds).filter(ImageFilter.GaussianBlur(24))
            image.paste(patch, bounds[:2])
        image.thumbnail((1200, 1500), Image.Resampling.LANCZOS)
        image.save(target / f'owner-{slug}-hero.webp', 'WEBP', quality=78, method=6)
    print(slug, number, image.size, (target / f'owner-{slug}-hero.webp').stat().st_size)
