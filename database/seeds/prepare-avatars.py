#!/usr/bin/env python3
"""
Fetches cat photos (CATAAS with TheCatAPI fallback) in parallel, center-crops them
to 400x400 WebP avatars (~15-25 KB each), and writes manifest.json.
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


def fetch_json(url: str, timeout: int = 8) -> object:
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode('utf-8'))


def fetch_bytes(url: str, timeout: int = 8) -> bytes:
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def save_square_webp(raw_bytes: bytes, dest: Path, size: int = 400, quality: int = 80) -> bool:
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            if img.mode not in ('RGB', 'RGBA'):
                img = img.convert('RGB')
            elif img.mode == 'RGBA':
                bg = Image.new('RGB', img.size, (255, 255, 255))
                bg.paste(img, mask=img.split()[3])
                img = bg

            cropped = ImageOps.fit(img, (size, size), method=Image.Resampling.LANCZOS)
            cropped.save(dest, format='WEBP', quality=quality, method=4)
            return True
    except Exception:
        return False


def gather_cat_urls(target: int) -> list[str]:
    urls: list[str] = []
    seen_ids: set[str] = set()
    seen_urls: set[str] = set()
    skip = 0
    max_skip = max(target * 4, 2000)

    while len(urls) < target + 50 and skip <= max_skip:
        try:
            batch_limit = min(100, target + 50 - len(urls))
            data = fetch_json(
                f'https://cataas.com/api/cats?skip={skip}&limit={batch_limit}',
                timeout=12,
            )
            if not isinstance(data, list) or len(data) == 0:
                break
            added = 0
            for item in data:
                if not isinstance(item, dict):
                    continue
                cid = item.get('id') or item.get('_id')
                if cid and str(cid) not in seen_ids:
                    seen_ids.add(str(cid))
                    u = f'https://cataas.com/cat/{cid}?width=400&height=400'
                    seen_urls.add(u)
                    urls.append(u)
                    added += 1
            if added == 0:
                break
            skip += len(data)
        except Exception as exc:
            print(f'CATAAS lookup warning (skip={skip}): {exc}')
            break

    if len(urls) < target:
        needed = target - len(urls)
        batch_calls = max(1, (needed + 9) // 10)
        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
            futs = [
                pool.submit(
                    fetch_json,
                    'https://api.thecatapi.com/v1/images/search?limit=10',
                    8,
                )
                for _ in range(min(batch_calls, 120))
            ]
            for fut in concurrent.futures.as_completed(futs):
                try:
                    data = fut.result()
                    if isinstance(data, list):
                        for item in data:
                            if isinstance(item, dict) and item.get('url'):
                                u = str(item['url'])
                                if u not in seen_urls:
                                    seen_urls.add(u)
                                    urls.append(u)
                except Exception:
                    continue

    # Final fallback: deterministic seeded CATAAS endpoints to hit exact target
    seed_idx = 0
    while len(urls) < target + 20:
        u = f'https://cataas.com/cat?width=400&height=400&seed={seed_idx}'
        seed_idx += 1
        if u not in seen_urls:
            seen_urls.add(u)
            urls.append(u)

    return urls[: target + 50]


def download_one(args: tuple[str, Path, int]) -> Path | None:
    url, dest, timeout = args
    try:
        raw = fetch_bytes(url, timeout=timeout)
        if save_square_webp(raw, dest):
            return dest
    except Exception:
        return None
    return None


def download_cats(urls: list[str], out_dir: Path, target: int) -> list[str]:
    out_dir.mkdir(parents=True, exist_ok=True)
    jobs = [
        (url, out_dir / f'cat_{idx:04d}.webp', 10)
        for idx, url in enumerate(urls[: target + 50])
    ]
    saved: list[str] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:
        for result in pool.map(download_one, jobs):
            if result is not None:
                saved.append(f'cats/{result.name}')
                if len(saved) >= target:
                    break
    return saved


def main() -> None:
    parser = argparse.ArgumentParser(description='Prepare cat WebP avatars for Nuzulna profiles.')
    parser.add_argument('--output-dir', required=True, help='Target directory for WebP avatars & manifest.json')
    parser.add_argument('--cats', type=int, default=1000, help='Number of cat avatars to prepare')
    args = parser.parse_args()

    t0 = time.monotonic()
    out_root = Path(args.output_dir)
    out_root.mkdir(parents=True, exist_ok=True)

    cat_urls = gather_cat_urls(args.cats)
    cats = download_cats(cat_urls, out_root / 'cats', args.cats)

    manifest = {'cats': cats}
    (out_root / 'manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    elapsed = time.monotonic() - t0
    print(f'Prepared {len(cats)} cat avatars in {out_root} ({elapsed:.1f}s)')


if __name__ == '__main__':
    main()
