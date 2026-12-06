"""Download the CC0 source textures used by the Snow Alpine Fly upgrade.

Usage:
    /opt/blender/blender -b --python tools/blender/fetch_sources.py

Poly Haven maps are addressed through the manifests that already live in
``assets/_manifests``; ambientCG packs are fetched from their public API.
Downloads land in ``assets/_source`` (git-ignored), while the runtime copies
are written next to the existing 2K assets by ``process_textures.py``.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import urllib.request
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SOURCE = os.path.join(ROOT, "assets", "_source")
MANIFESTS = os.path.join(ROOT, "assets", "_manifests")


def manifest_url(asset, channel, res="4k", fmt="jpg"):
    path = os.path.join(MANIFESTS, f"{asset}.json")
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as handle:
        data = json.load(handle)
    try:
        return data[channel][res][fmt]["url"]
    except KeyError:
        return None


def download(url, dest, retries=3):
    if url is None:
        raise ValueError("no URL")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) > 1024:
        print(f"[fetch] have {os.path.relpath(dest, ROOT)}", flush=True)
        return dest
    for attempt in range(retries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "SnowAlpineFly/1.0"})
            with urllib.request.urlopen(request, timeout=120) as response, open(dest + ".part", "wb") as out:
                total = int(response.headers.get("Content-Length") or 0)
                done = 0
                while True:
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    out.write(chunk)
                    done += len(chunk)
                    if total:
                        print(f"\r[fetch] {os.path.basename(dest)} {done * 100 // total}%", end="", flush=True)
            os.replace(dest + ".part", dest)
            print(f"\n[fetch] {os.path.relpath(dest, ROOT)} {os.path.getsize(dest) // 1024} KB", flush=True)
            return dest
        except Exception as exc:
            print(f"\n[fetch] attempt {attempt + 1} failed for {url}: {exc}", flush=True)
    raise RuntimeError(f"could not download {url}")


def poly_set(asset, channels, res="4k", out_dir=None, prefix=None):
    """Fetch a Poly Haven set and return {channel: URL}."""
    out_dir = out_dir or os.path.join(SOURCE, res, asset)
    result = {}
    suffix = {"Diffuse": "diff", "nor_gl": "nor_gl", "Rough": "rough", "AO": "ao"}
    for channel, target in channels.items():
        url = manifest_url(asset, channel, res)
        if not url:
            url = (
                "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/"
                f"{res}/{asset}/{asset}_{suffix.get(channel, channel.lower())}_{res}.jpg"
            )
        if not url:
            print(f"[fetch] missing {asset}/{channel}/{res}", flush=True)
            continue
        name = f"{prefix or asset}_{target}_{res}.jpg"
        result[target] = download(url, os.path.join(out_dir, name))
    return result


def main():
    os.makedirs(SOURCE, exist_ok=True)
    provenance = {}

    # Terrain and prop PBR sets, shipped at 4K.
    terrain_sets = {
        "snow_01": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness", "AO": "ao"},
        "rock_face": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness", "AO": "ao"},
        "cliff_side": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness"},
        "dark_rock": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness"},
        "asphalt_snow": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness", "AO": "ao"},
    }
    for asset, channels in terrain_sets.items():
        provenance[asset] = poly_set(asset, channels, "4k")

    # 4K forest floor (Poly Haven's manifest is not in the old download folder).
    leaves = {
        "diffuse": "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/4k/forest_leaves_04/forest_leaves_04_diff_4k.jpg",
        "normal": "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/4k/forest_leaves_04/forest_leaves_04_nor_gl_4k.jpg",
        "roughness": "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/4k/forest_leaves_04/forest_leaves_04_rough_4k.jpg",
    }
    forest_dir = os.path.join(SOURCE, "4k", "forest_leaves_04")
    provenance["forest_leaves_04"] = {
        key: download(url, os.path.join(forest_dir, f"forest_leaves_04_{key}_4k.jpg"))
        for key, url in leaves.items()
    }

    # 2K building sets for the village kit GLB.
    building_sets = {
        "rock_face": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness"},
        "white_stucco_02": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness"},
        "weathered_plank_siding": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness"},
        "dark_paneled_wood": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness"},
        "roof_planks": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness"},
        "wood_shutter": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness"},
        "snow_01": {"Diffuse": "diffuse", "nor_gl": "normal", "Rough": "roughness"},
    }
    for asset, channels in building_sets.items():
        provenance["village_" + asset] = poly_set(asset, channels, "2k")

    # ambientCG Ice002 at 4K (PBR photogrammetry, CC0).
    ice_zip = download("https://ambientcg.com/get?file=Ice002_4K-JPG.zip",
                       os.path.join(SOURCE, "ambientcg", "Ice002_4K-JPG.zip"))
    ice_dir = os.path.join(SOURCE, "4k", "ice002")
    os.makedirs(ice_dir, exist_ok=True)
    with zipfile.ZipFile(ice_zip) as archive:
        for member in archive.namelist():
            base = os.path.basename(member)
            if base.lower().endswith(".jpg"):
                with archive.open(member) as src, open(os.path.join(ice_dir, base), "wb") as dst:
                    dst.write(src.read())
    provenance["Ice002"] = {
        "source": "https://ambientcg.com/view?id=Ice002",
        "license": "CC0",
        "files": sorted(os.listdir(ice_dir)),
    }

    with open(os.path.join(SOURCE, "provenance.json"), "w", encoding="utf-8") as handle:
        json.dump(provenance, handle, indent=2)

    # The original Poly Haven tree meshes are very large (~220 MB and ~570 MB).
    # They are only needed when re-rendering the sprites or the hero pine, so
    # fetch them on demand with FETCH_TREES=1.
    if os.environ.get("FETCH_TREES") == "1":
        for asset in ("fir_tree_01", "pine_tree_01"):
            with open(os.path.join(MANIFESTS, f"{asset}.json"), encoding="utf-8") as handle:
                manifest = json.load(handle)
            url = manifest["blend"]["1k"]["blend"]["url"]
            dest = os.path.join(SOURCE, "models", "trees", f"{asset}_1k.blend")
            download(url, dest)
            provenance[asset] = {"blend": url, "license": "CC0"}
    print("[fetch] done", flush=True)


if __name__ == "__main__":
    main()
