"""Author a tileable high-resolution cloud field for the sky and cloud shadows.

Channel layout (4096 x 4096 PNG):
    R = altocumulus / cumulus density
    G = high cirrus density
    B = broad cloud-bank mask (used for shadow density)
A domain-warped periodic FBM keeps the tile seamless in every direction.

Run:
    /opt/blender/blender -b --python tools/blender/make_cloud_texture.py
"""
from __future__ import annotations

import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from lib import save_rgba_png, save_jpg, log, ROOT  # noqa: E402

SIZE = 4096
OUT = os.path.join(ROOT, "assets", "textures", "sky")


def pnoise(size, px, py, seed):
    rng = np.random.default_rng(seed)
    grid = rng.random((py, px)).astype(np.float32)
    u = np.arange(size, dtype=np.float32) * px / size
    v = np.arange(size, dtype=np.float32) * py / size
    iu = np.floor(u).astype(np.int32) % px
    iv = np.floor(v).astype(np.int32) % py
    ju = (iu + 1) % px
    jv = (iv + 1) % py
    tu = u - np.floor(u)
    tv = v - np.floor(v)
    tu = tu * tu * (3 - 2 * tu)
    tv = tv * tv * (3 - 2 * tv)
    a = grid[np.ix_(iv, iu)]
    b = grid[np.ix_(iv, ju)]
    c = grid[np.ix_(jv, iu)]
    d = grid[np.ix_(jv, ju)]
    top = a * (1 - tu)[None, :] + b * tu[None, :]
    bottom = c * (1 - tu)[None, :] + d * tu[None, :]
    return top * (1 - tv)[:, None] + bottom * tv[:, None]


def fbm(size, px, py, seed, octaves=6, gain=0.5):
    out = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for octave in range(octaves):
        out += pnoise(size, px, py, seed + octave * 97) * amp
        norm += amp
        amp *= gain
        px *= 2
        py *= 2
    return out / norm


def sample_wrap(field, x, y):
    """Bilinear sample of a tileable field at pixel coordinates (wraps)."""
    size = field.shape[0]
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    tx = (x - x0).astype(np.float32)
    ty = (y - y0).astype(np.float32)
    x0 %= size
    y0 %= size
    x1 = (x0 + 1) % size
    y1 = (y0 + 1) % size
    tx = tx * tx * (3 - 2 * tx)
    ty = ty * ty * (3 - 2 * ty)
    top = field[y0, x0] * (1 - tx) + field[y0, x1] * tx
    bottom = field[y1, x0] * (1 - tx) + field[y1, x1] * tx
    return top * (1 - ty) + bottom * ty


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def main():
    os.makedirs(OUT, exist_ok=True)
    log("cloud field", SIZE)
    # Broad cloud banks, slightly stretched along the prevailing wind (X).
    banks = fbm(SIZE, 3, 5, 7001, octaves=6, gain=0.55)
    medium = fbm(SIZE, 9, 13, 7009, octaves=6, gain=0.52)
    fine = fbm(SIZE, 40, 52, 7019, octaves=4, gain=0.5)

    # Domain warp so the cells tear and curl instead of looking like blobs.
    warp_x = fbm(SIZE, 2, 3, 7027, octaves=3) - 0.5
    warp_y = fbm(SIZE, 3, 2, 7031, octaves=3) - 0.5
    ys, xs = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    warped = sample_wrap(medium, xs + warp_x * 220.0, ys + warp_y * 180.0)

    density = smoothstep(0.43, 0.61, banks * 0.62 + warped * 0.30 + fine * 0.08)
    # Sharpen the edges and carve a few holes (blue sky between towers).
    density = np.clip(density * 1.06 - 0.03, 0.0, 1.0)
    holes = smoothstep(0.58, 0.72, fbm(SIZE, 4, 4, 7043, octaves=4))
    density *= 1.0 - holes * 0.55

    # Thin, streaky cirrus high above the deck.
    streak = fbm(SIZE, 2, 18, 7051, octaves=6, gain=0.55)
    cirrus = smoothstep(0.60, 0.76, streak) * (0.5 + 0.5 * fine) * 0.55
    cirrus *= 1.0 - density * 0.4

    data = np.empty((SIZE, SIZE, 4), dtype=np.uint8)
    data[..., 0] = np.clip(density * 255, 0, 255)
    data[..., 1] = np.clip(cirrus * 255, 0, 255)
    data[..., 2] = np.clip(banks * 255, 0, 255)
    data[..., 3] = 255
    save_rgba_png(os.path.join(OUT, "clouds_tile_4k.png"), data)

    # Preview over sky blue.
    blue = np.zeros((SIZE, SIZE, 3), dtype=np.float32)
    blue[..., 0] = 0.18
    blue[..., 1] = 0.42
    blue[..., 2] = 0.78
    cloud_col = np.stack([density * 0.95 + cirrus * 0.7] * 3, axis=-1)
    alpha = np.clip(density + cirrus * 0.55, 0, 1)[..., None]
    preview = blue * (1 - alpha) + cloud_col * alpha
    save_jpg(os.path.join(OUT, "clouds_tile_preview.jpg"), np.clip(preview * 255, 0, 255).astype(np.uint8), 90)
    log("cloud field done", os.path.getsize(os.path.join(OUT, "clouds_tile_4k.png")) // 1024, "KB")


if __name__ == "__main__":
    main()
