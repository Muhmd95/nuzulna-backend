#!/usr/bin/env python3
"""
Fetches CC0 2:1 equirectangular indoor panoramas from Poly Haven's public API,
verifies their 2:1 equirectangular aspect ratio (1.9 <= width/height <= 2.1),
and saves 2048x1024 WebP panoramas + 640x320 WebP thumbnails + manifest.json.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import io
import json
import time
import urllib.request
from pathlib import Path
from PIL import Image, ImageOps

USER_AGENT = 'nuzulna-seed-bot/1.0 (+https://github.com/Muhmd95/nuzulna-backend)'

RESIDENTIAL_KEYWORDS = (
    'living',
    'bed',
    'room',
    'studio',
    'hall',
    'loft',
    'house',
    'home',
    'kitchen',
    'dining',
    'lounge',
    'corridor',
    'hotel',
    'modern',
    'reading',
    'music',
    'attic',
    'library',
)

ROOM_LABELS = [
    'Living Room',
    'Primary Bedroom',
    'Dining & Lounge',
    'Hallway',
    'Study Room',
    'Guest Bedroom',
    'Kitchen & Dining',
    'Sunlit Lounge',
    'Entrance Foyer',
    'Upper Loft',
]


def fetch_json(url: str, timeout: int = 15) -> object:
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode('utf-8'))


def fetch_bytes(url: str, timeout: int = 35) -> bytes:
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def list_interior_asset_ids(target: int) -> list[str]:
    candidates: list[str] = []
    for url in (
        'https://api.polyhaven.com/assets?type=hdris&category=interiors/residential',
        'https://api.polyhaven.com/assets?type=hdris&category=interiors',
    ):
        try:
            payload = fetch_json(url, timeout=15)
            if isinstance(payload, dict):
                for slug, meta in payload.items():
                    if slug in candidates:
                        continue
                    text = f'{slug} {json.dumps(meta)}'.lower()
                    if any(kw in text for kw in RESIDENTIAL_KEYWORDS):
                        candidates.append(slug)
                # Append remaining interior assets if we need more variety
                for slug in payload.keys():
                    if slug not in candidates:
                        candidates.append(slug)
        except Exception as exc:
            print(f'Poly Haven list warning ({url}): {exc}')
        if len(candidates) >= target * 2:
            break
    return candidates[: target * 2]


def resolve_tonemapped_url(slug: str) -> tuple[str, str] | None:
    try:
        files = fetch_json(f'https://api.polyhaven.com/files/{slug}', timeout=12)
        if not isinstance(files, dict):
            return None
        hdri = files.get('hdri')
        if not isinstance(hdri, dict):
            return None
        tonemapped = hdri.get('tonemapped')
        if isinstance(tonemapped, dict) and tonemapped.get('url'):
            return slug, str(tonemapped['url'])
    except Exception:
        return None
    return None


def convert_panorama(args: tuple[int, str, str, Path, int, int, int]) -> dict[str, object] | None:
    idx, slug, url, out_root, width, height, quality = args
    try:
        raw = fetch_bytes(url, timeout=40)
        with Image.open(io.BytesIO(raw)) as img:
            img = ImageOps.exif_transpose(img)
            src_w, src_h = img.size
            if src_h <= 0 or not (1.9 <= (src_w / src_h) <= 2.1):
                return None

            if img.mode != 'RGB':
                img = img.convert('RGB')

            pano_img = img.resize((width, height), Image.Resampling.LANCZOS)
            thumb_img = img.resize((640, 320), Image.Resampling.LANCZOS)

            pano_rel = f'pano_{idx:02d}_{slug[:24]}.webp'
            thumb_rel = f'thumb_{idx:02d}_{slug[:24]}.webp'

            pano_img.save(out_root / pano_rel, format='WEBP', quality=quality, method=4)
            thumb_img.save(out_root / thumb_rel, format='WEBP', quality=min(quality, 75), method=4)

            return {
                'slug': slug,
                'label': ROOM_LABELS[idx % len(ROOM_LABELS)],
                'panorama': pano_rel,
                'thumbnail': thumb_rel,
                'width': width,
                'height': height,
            }
    except Exception:
        return None


def main() -> None:
    parser = argparse.ArgumentParser(description='Prepare 2:1 equirectangular 360 tour panoramas from Poly Haven.')
    parser.add_argument('--output-dir', required=True, help='Target directory for WebP panoramas & manifest.json')
    parser.add_argument('--count', type=int, default=10, help='Number of indoor 360 panoramas to prepare')
    parser.add_argument('--width', type=int, default=2048, help='Output panorama width (2:1 ratio)')
    parser.add_argument('--height', type=int, default=1024, help='Output panorama height (2:1 ratio)')
    parser.add_argument('--quality', type=int, default=80, help='WebP quality (1-100)')
    args = parser.parse_args()

    t0 = time.monotonic()
    out_root = Path(args.output_dir)
    out_root.mkdir(parents=True, exist_ok=True)

    slugs = list_interior_asset_ids(args.count)
    resolved: list[tuple[str, str]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(resolve_tonemapped_url, slugs):
            if res is not None:
                resolved.append(res)
                if len(resolved) >= args.count + 4:
                    break

    jobs = [
        (idx, slug, url, out_root, args.width, args.height, args.quality)
        for idx, (slug, url) in enumerate(resolved)
    ]

    panoramas: list[dict[str, object]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for item in pool.map(convert_panorama, jobs):
            if item is not None:
                panoramas.append(item)
                if len(panoramas) >= args.count:
                    break

    manifest = {'panoramas': panoramas}
    (out_root / 'manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    elapsed = time.monotonic() - t0
    print(f'Prepared {len(panoramas)} 360° equirectangular panoramas in {out_root} ({elapsed:.1f}s)')


if __name__ == '__main__':
    main()
