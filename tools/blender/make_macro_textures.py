"""Author tileable macro-relief maps for the alpine terrain.

The terrain shader already samples a 2K snow/rock scan every few metres.  What
it lacks is relief at the 10-500 m scale, which is why the distant massif reads
as a smooth white shell.  These maps add wind-carved sastrugi and dunes (snow)
and bedded, cracked gneiss (rock) at a 400-500 m tile.

Each output is a 4K RGBA PNG:
    R, G = tangent-space normal XY   (Z is reconstructed in the shader)
    B    = ambient occlusion
    A    = roughness

Run with:
    /opt/blender/blender -b --python tools/blender/make_macro_textures.py
"""
from __future__ import annotations

import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from lib import normal_from_height, save_rgba_png, log, ROOT  # noqa: E402

SIZE = 4096
OUT = os.path.join(ROOT, "assets", "textures", "terrain")


def value_noise(size, period_x, period_y, seed):
    """Tileable bilinear value noise with independent X/Y periods."""
    rng = np.random.default_rng(seed)
    grid = rng.random((period_y, period_x)).astype(np.float32)
    u = np.arange(size, dtype=np.float32) * period_x / size
    v = np.arange(size, dtype=np.float32) * period_y / size
    iu = np.floor(u).astype(np.int32) % period_x
    iv = np.floor(v).astype(np.int32) % period_y
    ju = (iu + 1) % period_x
    jv = (iv + 1) % period_y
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


def fbm(size, period_x, period_y, seed, octaves=5, gain=0.5):
    out = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    px, py = period_x, period_y
    for octave in range(octaves):
        out += value_noise(size, px, py, seed + octave * 131) * amp
        norm += amp
        amp *= gain
        px *= 2
        py *= 2
    return out / norm


def ridge_wave(size, kx, ky, phase, warp, sharpness=5.0):
    """A tileable wind ridge. kx/ky must be integers."""
    x = np.arange(size, dtype=np.float32)[None, :] / size
    y = np.arange(size, dtype=np.float32)[:, None] / size
    wave = np.sin(2 * math.pi * (kx * x + ky * y) + phase + warp * 5.0)
    return (1.0 - np.abs(wave)) ** sharpness


def blur(field, radius=2):
    """Small separable box blur; periodic so tiles stay seamless."""
    out = field.astype(np.float32)
    for _ in range(radius):
        out = (np.roll(out, 1, 0) + out + np.roll(out, -1, 0)) / 3.0
        out = (np.roll(out, 1, 1) + out + np.roll(out, -1, 1)) / 3.0
    return out


def snow_macro():
    log("snow macro: dunes, sastrugi and crust")
    # Big wind drifts: low frequency along the wind (X), higher across it (Y).
    dunes = fbm(SIZE, 3, 10, 9001, octaves=5, gain=0.52)
    swell = fbm(SIZE, 2, 5, 9007, octaves=4, gain=0.5)
    warp = fbm(SIZE, 4, 7, 9011, octaves=4, gain=0.55) - 0.5

    # Sastrugi: long sharp crests parallel to the wind, broken along their length.
    sastrugi = (
        ridge_wave(SIZE, 1, 54, 1.3, warp, 5.0) * 0.44
        + ridge_wave(SIZE, 3, 83, -2.1, warp * 1.7, 7.0) * 0.34
        + ridge_wave(SIZE, 1, 131, 0.4, warp * 2.3, 9.0) * 0.22
    )
    sastrugi = blur(sastrugi, 1)

    # Fine ripples and a little wind-blown grain.
    ripple = (
        0.5 + 0.5 * np.sin(
            2 * math.pi * (12 * np.arange(SIZE)[None, :] / SIZE
                           + 60 * np.arange(SIZE)[:, None] / SIZE)
            + warp * 9.0
        )
    )
    grain = fbm(SIZE, 96, 160, 9021, octaves=3, gain=0.5)

    height = (
        (dunes - 0.5) * 3.10
        + (swell - 0.5) * 1.80
        + (sastrugi - 0.42) * 0.34
        + (ripple - 0.5) * 0.06
        + (grain - 0.5) * 0.04
    )

    # 420 m tile: 0.10 m per texel.  Relief is exaggerated slightly so the
    # normal map reads at a kilometre as well as it does underfoot.
    slope = 1.0 / (2.0 * (420.0 / SIZE)) * 0.85
    normal = normal_from_height(height, slope)

    cavity = np.clip((height - blur(height, 8)) * 1.55 + 0.5, 0.0, 1.0)
    ao = 0.58 + 0.42 * cavity
    roughness = np.clip(0.52 + 0.34 * (1.0 - cavity) + 0.10 * (grain - 0.5), 0.45, 0.94)

    rgba = np.empty((SIZE, SIZE, 4), dtype=np.uint8)
    rgba[..., 0] = np.clip(normal[..., 0] * 255, 0, 255)
    rgba[..., 1] = np.clip(normal[..., 1] * 255, 0, 255)
    rgba[..., 2] = np.clip(ao * 255, 0, 255)
    rgba[..., 3] = np.clip(roughness * 255, 0, 255)
    save_rgba_png(os.path.join(OUT, "snow_macro_4k.png"), rgba)

    # A matching albedo tile: mostly white, with faint blue in the hollows and
    # a few wind-scoured grey streaks.  This is what stops big snowfields from
    # looking like a flat white card at distance.
    shade = np.clip(height * 0.22 + 0.5, 0.0, 1.0)
    streak = fbm(SIZE, 8, 64, 9033, octaves=4, gain=0.55)
    r = 0.855 + 0.115 * shade + 0.020 * (streak - 0.5)
    g = 0.895 + 0.085 * shade + 0.015 * (streak - 0.5)
    b = 0.955 + 0.045 * shade
    rgb = np.stack([r, g, b], axis=-1)
    rgb = np.clip(rgb, 0, 1) * 255
    from lib import save_jpg  # local import keeps the module importable in tests
    save_jpg(os.path.join(OUT, "snow_macro_4k_albedo.jpg"), rgb.astype(np.uint8), quality=90)


def rock_macro():
    log("rock macro: strata, joints and ledges")
    # Tilted bedding: the plane runs up and across the cliff.
    x = np.arange(SIZE, dtype=np.float32)[None, :] / SIZE
    y = np.arange(SIZE, dtype=np.float32)[:, None] / SIZE
    fold = fbm(SIZE, 4, 4, 12001, octaves=4, gain=0.55) - 0.5
    bed = y * 9.0 + x * 3.0 + fold * 1.4

    def terrace(t):
        f = t - np.floor(t)
        return np.where(f < 0.32, f / 0.32 - 0.5, 0.5 - (f - 0.32) / 0.68)

    strata = terrace(bed) * 0.60 + terrace(bed * 3.1 + 0.27) * 0.22
    broken = np.clip((fbm(SIZE, 12, 12, 12007, octaves=4) - 0.42) * 3.0, 0.0, 1.0)
    strata *= 0.35 + 0.65 * broken

    # Ridged fracture networks and crag-scale relief.
    ridged = 1.0 - np.abs(fbm(SIZE, 10, 10, 12011, octaves=5, gain=0.52) * 2.0 - 1.0)
    crag = fbm(SIZE, 6, 9, 12017, octaves=5, gain=0.55) - 0.5
    fine = fbm(SIZE, 48, 48, 12023, octaves=3) - 0.5
    height = strata * 1.0 + (ridged - 0.5) * 0.85 + crag * 0.55 + fine * 0.10

    slope = 1.0 / (2.0 * (300.0 / SIZE)) * 4.20
    normal = normal_from_height(height, slope)
    cavity = np.clip((height - blur(height, 10)) * 1.15 + 0.5, 0.0, 1.0)
    ao = 0.34 + 0.66 * cavity
    roughness = np.clip(0.62 + 0.30 * (1.0 - cavity) + 0.10 * (fine * 2.0), 0.55, 0.98)

    rgba = np.empty((SIZE, SIZE, 4), dtype=np.uint8)
    rgba[..., 0] = np.clip(normal[..., 0] * 255, 0, 255)
    rgba[..., 1] = np.clip(normal[..., 1] * 255, 0, 255)
    rgba[..., 2] = np.clip(ao * 255, 0, 255)
    rgba[..., 3] = np.clip(roughness * 255, 0, 255)
    save_rgba_png(os.path.join(OUT, "rock_macro_4k.png"), rgba)


def main():
    os.makedirs(OUT, exist_ok=True)
    snow_macro()
    rock_macro()
    log("macro maps complete")


if __name__ == "__main__":
    main()
