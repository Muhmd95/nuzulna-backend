#!/usr/bin/env python3
"""
Fetches SFW cat photos (CATAAS / TheCatAPI) and popular anime character portraits
(Jikan / MyAnimeList), center-crops them to 400x400 WebP avatars (~15-25 KB each),
and writes manifest.json for Cloudinary upload during Nuzulna seeding.
"""

from __future__ import annotations

import argparse
import io
import json
import time
import urllib.request
from pathlib import Path
from PIL import Image, ImageOps

USER_AGENT = 'nuzulna-seed-bot/1.0 (+https://github.com/Muhmd95/nuzulna-backend)'


def fetch_json(url: str, timeout: int = 20) -> object:
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode('utf-8'))


def fetch_bytes(url: str, timeout: int = 20) -> bytes:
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
    try:
        data = fetch_json(f'https://cataas.com/api/cats?limit={target + 15}')
        if isinstance(data, list):
            for item in data:
                if not isinstance(item, dict):
                    continue
                cid = item.get('id') or item.get('_id')
                if cid:
                    urls.append(f'https://cataas.com/cat/{cid}')
    except Exception as exc:
        print(f'CATAAS lookup warning: {exc}')

    if len(urls) < target:
        for _ in range(target - len(urls)):
            try:
                data = fetch_json('https://api.thecatapi.com/v1/images/search')
                if isinstance(data, list) and data and isinstance(data[0], dict) and data[0].get('url'):
                    urls.append(str(data[0]['url']))
            except Exception:
                break

    return urls[: target + 10]


def gather_anime_urls(target: int) -> list[str]:
    urls: list[str] = []
    pages = (target // 25) + 2
    for page in range(1, pages + 1):
        try:
            payload = fetch_json(
                f'https://api.jikan.moe/v4/characters?order_by=favorites&sort=desc&limit=25&page={page}'
            )
            if isinstance(payload, dict) and isinstance(payload.get('data'), list):
                for char in payload['data']:
                    if not isinstance(char, dict):
                        continue
                    images = char.get('images') or {}
                    webp_url = (images.get('webp') or {}).get('image_url')
                    jpg_url = (images.get('jpg') or {}).get('image_url')
                    chosen = webp_url or jpg_url
                    if chosen and 'questionmark' not in str(chosen):
                        urls.append(str(chosen))
            time.sleep(0.45)  # stay well under Jikan 3 req/s rate limit
        except Exception as exc:
            print(f'Jikan page {page} warning: {exc}')
        if len(urls) >= target + 10:
            break

    if len(urls) < target:
        try:
            payload = fetch_json('https://nekos.best/api/v2/neko?amount=20')
            if isinstance(payload, dict) and isinstance(payload.get('results'), list):
                for item in payload['results']:
                    if isinstance(item, dict) and item.get('url'):
                        urls.append(str(item['url']))
        except Exception as exc:
            print(f'nekos.best fallback warning: {exc}')

    return urls[: target + 10]


def download_bucket(urls: list[str], out_dir: Path, prefix: str, target: int) -> list[str]:
    out_dir.mkdir(parents=True, exist_ok=True)
    saved: list[str] = []
    for idx, url in enumerate(urls):
        if len(saved) >= target:
            break
        try:
            raw = fetch_bytes(url, timeout=15)
            dst = out_dir / f'{prefix}_{len(saved):03d}.webp'
            if save_square_webp(raw, dst):
                saved.append(f'{prefix}/{dst.name}')
        except Exception:
            continue
    return saved


def main() -> None:
    parser = argparse.ArgumentParser(description='Prepare cat & anime WebP avatars for Nuzulna profiles.')
    parser.add_argument('--output-dir', required=True, help='Target directory for WebP avatars & manifest.json')
    parser.add_argument('--cats', type=int, default=40, help='Number of cat avatars to prepare')
    parser.add_argument('--anime', type=int, default=40, help='Number of anime character avatars to prepare')
    args = parser.parse_args()

    out_root = Path(args.output_dir)
    out_root.mkdir(parents=True, exist_ok=True)

    cat_urls = gather_cat_urls(args.cats)
    anime_urls = gather_anime_urls(args.anime)

    cats = download_bucket(cat_urls, out_root / 'cats', 'cats', args.cats)
    anime = download_bucket(anime_urls, out_root / 'anime', 'anime', args.anime)

    manifest = {'cats': cats, 'anime': anime}
    (out_root / 'manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print(f'Prepared {len(cats)} cat avatars and {len(anime)} anime avatars in {out_root}')


if __name__ == '__main__':
    main()
