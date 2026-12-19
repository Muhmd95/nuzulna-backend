#!/usr/bin/env python3
"""
Walks an unzipped Kaggle room image directory (e.g. annielu21/house-rooms),
keeps bathroom, bedroom, living room, and kitchen photos, center-crops to exact
16:9 (1280x720) WebP files (~50-90 KB each), and writes manifest.json.

Doing WebP conversion locally in the cloud runner avoids Cloudinary upload-time
format transformation credits.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
from pathlib import Path
from PIL import Image, ImageOps

IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.bmp'}

CATEGORY_RULES = [
    ('bedroom', ('bedroom', 'bedrooms', 'bed')),
    ('bathroom', ('bathroom', 'bathrooms', 'bath')),
    ('kitchen', ('kitchen', 'kitchens', 'dining', 'dinning')),
    ('living', ('living', 'living_room', 'livingroom', 'lounge', 'salon')),
]


def classify_path(path: Path) -> str | None:
    joined = '/'.join(part.lower() for part in path.parts)
    for category, keywords in CATEGORY_RULES:
        if any(kw in joined for kw in keywords):
            return category
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description='Prepare compact WebP room images for Nuzulna seeding.')
    parser.add_argument('--input-dir', required=True, help='Root directory containing raw Kaggle images')
    parser.add_argument('--output-dir', required=True, help='Target directory for WebP outputs & manifest.json')
    parser.add_argument('--max-per-category', type=int, default=300, help='Max images to convert per category')
    parser.add_argument('--width', type=int, default=1280, help='Output width in pixels (default 1280 for 16:9)')
    parser.add_argument('--height', type=int, default=720, help='Output height in pixels (default 720 for 16:9)')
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
    }

    for file_path in in_root.rglob('*'):
        if not file_path.is_file() or file_path.suffix.lower() not in IMAGE_EXTENSIONS:
            continue
        category = classify_path(file_path.relative_to(in_root))
        if category is None:
            continue
        if len(buckets[category]) < args.max_per_category:
            buckets[category].append(file_path)
            if all(len(items) >= args.max_per_category for items in buckets.values()):
                break

    manifest: dict[str, list[str]] = {k: [] for k in buckets}
    total_converted = 0
    total_bytes = 0

    def convert_one(job: tuple[str, Path, Path]) -> tuple[str, str, int] | None:
        category, src, dst = job
        try:
            with Image.open(src) as img:
                img = ImageOps.exif_transpose(img)
                if img.mode not in ('RGB', 'RGBA'):
                    img = img.convert('RGB')
                elif img.mode == 'RGBA':
                    bg = Image.new('RGB', img.size, (255, 255, 255))
                    bg.paste(img, mask=img.split()[3])
                    img = bg

                fitted = ImageOps.fit(
                    img,
                    (args.width, args.height),
                    method=Image.Resampling.LANCZOS,
                )

                fitted.save(dst, format='WEBP', quality=args.quality, method=4)
                return category, dst.relative_to(out_root).as_posix(), dst.stat().st_size
        except Exception:
            return None

    jobs: list[tuple[str, Path, Path]] = []
    for category, paths in buckets.items():
        cat_dir = out_root / category
        cat_dir.mkdir(parents=True, exist_ok=True)
        for idx, src in enumerate(paths):
            jobs.append((category, src, cat_dir / f'{category}_{idx:04d}.webp'))

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for res in pool.map(convert_one, jobs):
            if res is None:
                continue
            category, rel, size_bytes = res
            manifest[category].append(rel)
            total_converted += 1
            total_bytes += size_bytes

    manifest_path = out_root / 'manifest.json'
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    mb = total_bytes / (1024 * 1024)
    print(f'Prepared {total_converted} WebP images ({mb:.2f} MB) in {out_root}')
    for cat, items in manifest.items():
        print(f'  - {cat}: {len(items)}')


if __name__ == '__main__':
    main()
