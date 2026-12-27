#!/usr/bin/env python3
"""tools/encode-photo-sky.py: grade and pack a photographed sky for src/engine/photoSky.ts (288).

  python3 -I tools/encode-photo-sky.py --src <folder of 8k Radiance files> [--out public/textures/sky] [name ...]

Each name is a Poly Haven HDRI (CC0; docs/ATTRIBUTION.md): <src>/<name>.hdr or <src>/<name>_puresky.hdr, 8192 wide. Without
names, every sky of SKIES is written. Out come the upper half of the sphere at 8192 x 2048 (<out>/<name>.webp) and its half
(<out>/half/<name>.webp, 4096 x 1024, the low tiers' and the phones'), and one line per sky: where its sun stands (the
sunEl and sunAz of src/engine/photoSkyCatalog.ts, which may be corrected by hand there), its white balance and percentiles.

The grade, in stops: whites pulled to neutral (by day; a sunset's half as far), the wide glow compressed and the clouds' own
contrast raised (a guided filter splits the two), and a sunset's gold, rose and mauve put back where the white balance took
them. A texel holds (r / (r + 3))^(1/2.2), r the radiance over the photo's own middle: photoSkyCatalog.ts PHOTO_SKY_SHOULDER.
Needs numpy, ffmpeg and cwebp. The noise that hides the 8-bit steps is seeded, so a rerun writes the same bytes.
"""
import argparse
import os
import subprocess
import tempfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np

LUMA = np.array([.2126, .7152, .0722], np.float32)
W, H = 8192, 2048

SKIES = (
    'kloofendal_48d_partly_cloudy', 'kloofendal_38d_partly_cloudy', 'clarens_midday', 'sunflowers', 'ingwe_beach_sunny',
    'waterkloof_farm', 'quarry_cloudy', 'snow_field',
    'kloppenheim_06', 'grasslands_sunset', 'klippad_dawn_2', 'citrus_orchard_road', 'umhlanga_sunrise', 'industrial_sunset',
)
# photos with land in them: the elevation (degrees) their sky starts at; the rows above it are stretched down to the horizon
TRIM = {
    'clarens_midday': 7.8, 'ingwe_beach_sunny': 3, 'waterkloof_farm': 4, 'quarry_cloudy': 12.5,
    'grasslands_sunset': 6.5, 'umhlanga_sunrise': 10, 'klippad_dawn_2': 13,
}
SUNSET = {'kloppenheim_06', 'grasslands_sunset', 'klippad_dawn_2', 'citrus_orchard_road', 'umhlanga_sunrise', 'industrial_sunset'}


def box(a, r):
    """Mean over a (2r+1) square: round the horizon, clamped at the zenith and the horizon."""
    p = np.concatenate([a[:, -r:], a, a[:, :r]], 1)
    c = np.cumsum(np.pad(p, ((0, 0), (1, 0))), 1)
    a = (c[:, 2 * r + 1:] - c[:, :-2 * r - 1]) / (2 * r + 1)
    p = np.pad(a, ((r, r), (0, 0)), mode='edge')
    c = np.cumsum(np.pad(p, ((1, 0), (0, 0))), 0)
    return (c[2 * r + 1:] - c[:-2 * r - 1]) / (2 * r + 1)


def down(a):
    return a.reshape(H // 8, 8, W // 8, 8, *a.shape[2:]).mean((1, 3))


def up(a):
    y = (np.arange(H) + .5) / 8 - .5
    x = (np.arange(W) + .5) / 8 - .5
    y0, x0 = np.floor(y).astype(int), np.floor(x).astype(int)
    fy = (y - y0)[:, None].astype(np.float32)
    fx = (x - x0)[None].astype(np.float32)
    h, w = a.shape
    r = a[np.clip(y0, 0, h - 1)] * (1 - fy) + a[np.clip(y0 + 1, 0, h - 1)] * fy
    return r[:, x0 % w] * (1 - fx) + r[:, (x0 + 1) % w] * fx


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def read(src, name):
    file = next(p for p in (os.path.join(src, f'{name}.hdr'), os.path.join(src, f'{name}_puresky.hdr')) if os.path.exists(p))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', file, '-vf', f'crop={W}:{H}:0:0', '-f', 'rawvideo',
                          '-pix_fmt', 'gbrpf32le', '-'], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.float32).reshape(3, H, W)
    rgb = np.maximum(np.stack([a[2], a[0], a[1]], -1), 1e-5)
    if name in TRIM:
        y = (np.arange(H) + .5) * (90 - TRIM[name]) / 90 - .5
        y0 = np.clip(np.floor(y).astype(int), 0, H - 2)
        f = np.clip(y - y0, 0, 1)[:, None, None].astype(np.float32)
        rgb = rgb[y0] * (1 - f) + rgb[y0 + 1] * f
    return rgb


def write(texels, file):
    with tempfile.TemporaryDirectory() as folder:
        ppm = os.path.join(folder, 'sky.ppm')
        with open(ppm, 'wb') as f:
            f.write(b'P6\n%d %d\n255\n' % (texels.shape[1], texels.shape[0]) + texels.tobytes())
        os.makedirs(os.path.dirname(file), exist_ok=True)
        subprocess.run(['cwebp', '-quiet', '-q', '95', '-m', '4', '-sharp_yuv', '-mt', ppm, '-o', file], check=True)


def encode(job):
    src, out, name = job
    rgb = read(src, name)
    sunset = name in SUNSET
    small = down(rgb)
    lum = small @ LUMA
    peak = np.unravel_index(lum.argmax(), lum.shape)
    sun_el, sun_az = 90 - (peak[0] + .5) / 256 * 90, (peak[1] + .5) / 1024 * 360
    el = np.radians(90 - (np.arange(256) + .5) / 256 * 90)[:, None]
    az = np.radians((np.arange(1024) + .5) / 1024 * 360)[None]
    cos = np.sin(el) * np.sin(np.radians(sun_el)) + np.cos(el) * np.cos(np.radians(sun_el)) * np.cos(az - np.radians(sun_az))
    far = np.degrees(np.arccos(np.clip(cos, -1, 1)))
    # white balance: the whites (bright, unsaturated for their row) away from the sun
    sat = 1 - small.min(-1) / small.max(-1)
    ok = (far > 35) & (np.degrees(el) > 6) & (lum > np.percentile(lum[far > 35], 70))
    ok &= sat <= np.percentile(sat[ok], 50)
    white = small[ok].mean(0)
    white /= white @ LUMA
    wb = (1 / white) ** (.5 if sunset else .8)
    rgb = rgb * wb.astype(np.float32)
    small = small * wb
    # the wide glow (a guided filter's base, in stops) at 0.55 of its range, the clouds' detail over it at 1.18
    lg = np.log2(np.minimum(small @ LUMA, np.percentile(small @ LUMA, 99.7)))
    r, eps = 48, 1.0
    m = box(lg, r)
    v = box(lg * lg, r) - m * m
    ka = v / (v + eps)
    base = box(ka, r) * lg + box(m - ka * m, r)
    mid = float(np.median(base[(np.degrees(el)[:, 0] > 4) & (np.degrees(el)[:, 0] < 50)]))
    lf = np.log2(rgb @ LUMA)
    wide = up(base.astype(np.float32))
    graded = mid + (wide - mid) * .55 + np.clip(lf - wide, -4, 3) * 1.18
    rgb = rgb * np.exp2(graded - lf)[..., None]
    grey = (rgb @ LUMA)[..., None]
    rgb = np.maximum(grey + (rgb - grey) * (1.1 if sunset else 1.18), 1e-5)
    if sunset:
        # the hour's colour, which a neutral white balance took out: the clouds gold toward the sun and rose away from it,
        # their dark sides mauve, an ember band along the horizon
        near = up(np.exp(-(far / 42) ** 2).astype(np.float32))
        low = up((np.exp(-np.degrees(el.astype(np.float32)) / 13) * np.ones_like(far)).astype(np.float32))
        light = rgb @ LUMA
        cloud = smoothstep(.62, 1.0, rgb[..., 0] / rgb[..., 2])
        lit = smoothstep(-1.2, .9, np.log2(light) - mid)
        w = np.maximum(cloud, low * .9)
        t = np.clip(near * .75 + low * .6, 0, 1)[..., None]
        gold = np.array([1.62, .88, .36], np.float32)
        rose = np.array([1.42, .86, .74], np.float32)
        mauve = np.array([1.10, .93, 1.12], np.float32)
        c = (rose * (1 - t) + gold * t) * lit[..., None] + (mauve * (1 - t * .6) + gold * t * .6) * (1 - lit[..., None])
        q = rgb * (1 + (c - 1) * w[..., None])
        rgb = q * (light / (q @ LUMA))[..., None]
    v = rgb / 2.0 ** mid
    rng = np.random.default_rng(1)

    def texels(radiance):
        q = (radiance / (3 + radiance)) ** (1 / 2.2)
        noise = rng.random(radiance.shape[:2], dtype=np.float32)[..., None]
        return np.clip(np.floor(q * 255 + noise), 0, 255).astype(np.uint8)
    full, half = os.path.join(out, f'{name}.webp'), os.path.join(out, 'half', f'{name}.webp')
    write(texels(v), full)
    write(texels(v.reshape(H // 2, 2, W // 2, 2, 3).mean((1, 3))), half)
    level = down(v) @ LUMA
    return (f'{name}: sunEl {sun_el:.1f} sunAz {sun_az:.1f} wb {np.round(wb, 3).tolist()} '
            f'p5/p50/p95 {np.round(np.percentile(level, (5, 50, 95)), 2).tolist()} '
            f'{os.path.getsize(full) / 1e6:.2f} MB, half {os.path.getsize(half) / 1e6:.2f} MB')


if __name__ == '__main__':
    args = argparse.ArgumentParser(description='Grade and pack photographed skies.')
    args.add_argument('--src', required=True)
    args.add_argument('--out', default='public/textures/sky')
    args.add_argument('names', nargs='*', default=[])
    a = args.parse_args()
    with ProcessPoolExecutor(4) as pool:
        for line in pool.map(encode, [(a.src, a.out, n) for n in (a.names or SKIES)]):
            print(line)
