#!/usr/bin/env python3
"""
Walks an unzipped Kaggle room/interior image directory, categorizes photos into
living / bedroom / bathroom / kitchen / exterior, resizes to <= 1000px width,
and writes compact WebP files (~40-80 KB each) plus a manifest.json.

Doing WebP conversion locally in the cloud runner avoids Cloudinary upload-time
format transformation credits.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from PIL import Image, ImageOps

IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.bmp'}

CATEGORY_RULES = [
    ('bedroom', ('bed', 'bedroom')),
    ('bathroom', ('bath', 'bathroom', 'wc', 'toilet')),
    ('kitchen', ('kitchen', 'cook')),
    ('living', ('living', 'din', 'dining', 'lounge', 'salon', 'interior')),
    ('exterior', ('apartment', 'building', 'exterior', 'facade', 'house', 'street', 'frontal')),
]


def classify_path(path: Path) -> str:
    joined = '/'.join(part.lower() for part in path.parts)
    for category, keywords in CATEGORY_RULES:
        if any(kw in joined for kw in keywords):
            return category
    return 'living'


def main() -> None:
    parser = argparse.ArgumentParser(description='Prepare compact WebP room images for Nuzulna seeding.')
    parser.add_argument('--input-dir', required=True, help='Root directory containing raw Kaggle images')
    parser.add_argument('--output-dir', required=True, help='Target directory for WebP outputs & manifest.json')
    parser.add_argument('--max-per-category', type=int, default=250, help='Max images to convert per category')
    parser.add_argument('--max-width', type=int, default=1000, help='Max pixel width/height')
    parser.add_argument('--quality', type=int, default=78, help='WebP quality (1-100)')
    args = parser.parse_args()

    in_root = Path(args.input_dir)
    out_root = Path(args.output_dir)
    out_root.mkdir(parents=True, exist_ok=True)

    buckets: dict[str, list[Path]] = {
        'living': [],
        'bedroom': [],
        'bathroom': [],
        'kitchen': [],
        'exterior': [],
    }

    for file_path in sorted(in_root.rglob('*')):
        if not file_path.is_file() or file_path.suffix.lower() not in IMAGE_EXTENSIONS:
            continue
        category = classify_path(file_path.relative_to(in_root))
        if len(buckets[category]) < args.max_per_category:
            buckets[category].append(file_path)

    manifest: dict[str, list[str]] = {k: [] for k in buckets}
    total_converted = 0
    total_bytes = 0

    for category, paths in buckets.items():
        cat_dir = out_root / category
        cat_dir.mkdir(parents=True, exist_ok=True)
        for idx, src in enumerate(paths):
            dst = cat_dir / f'{category}_{idx:04d}.webp'
            try:
                with Image.open(src) as img:
                    img = ImageOps.exif_transpose(img)
                    if img.mode not in ('RGB', 'RGBA'):
                        img = img.convert('RGB')
                    elif img.mode == 'RGBA':
                        bg = Image.new('RGB', img.size, (255, 255, 255))
                        bg.paste(img, mask=img.split()[3])
                        img = bg

                    w, h = img.size
                    if max(w, h) > args.max_width:
                        img.thumbnail((args.max_width, args.max_width), Image.Resampling.LANCZOS)

                    img.save(dst, format='WEBP', quality=args.quality, method=4)
                    rel = dst.relative_to(out_root).as_posix()
                    manifest[category].append(rel)
                    total_converted += 1
                    total_bytes += dst.stat().st_size
            except Exception:
                # Skip corrupt/unreadable source images cleanly
                continue

    manifest_path = out_root / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    mb = total_bytes / (1024 * 1024)
    print(f'Prepared {total_converted} WebP images ({mb:.2f} MB) in {out_root}')
    for cat, items in manifest.items():
        print(f'  - {cat}: {len(items)}')


if __name__ == '__main__':
    main()
