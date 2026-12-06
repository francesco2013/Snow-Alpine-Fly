"""Re-export the parametric village kit with 2K PBR textures.

The source GLB embeds 1K Poly Haven maps.  This imports it, swaps the images
for the 2K CC0 originals, keeps the baked vertex AO and node names, and writes
``village_kit_ao_2k.glb``.  The exporter uses WebP so the higher resolution
costs little download size.
"""
from __future__ import annotations

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
from lib import log, ROOT  # noqa: E402

SRC = os.path.join(ROOT, "assets", "models", "buildings", "village_kit_ao.glb")
OUT = os.path.join(ROOT, "assets", "models", "buildings", "village_kit_ao_2k.glb")
SOURCES = os.path.join(ROOT, "assets", "_source", "2k")

MATERIAL_SETS = {
    "Stone": "rock_face",
    "Plaster": "white_stucco_02",
    "WeatheredWood": "weathered_plank_siding",
    "DarkWood": "dark_paneled_wood",
    "Snow": "snow_01",
    "RoofPlanks": "roof_planks",
    "Shutters": "wood_shutter",
}


def channel_of(name):
    name = name.lower()
    if "normal" in name or "nor_" in name or name.endswith("_nor"):
        return "normal"
    if "rough" in name:
        return "roughness"
    return "diffuse"


def load_map(asset, channel, cache):
    key = (asset, channel)
    if key in cache:
        return cache[key]
    path = os.path.join(SOURCES, asset, f"{asset}_{channel}_2k.jpg")
    if not os.path.exists(path):
        return None
    image = bpy.data.images.load(path)
    image.colorspace_settings.name = "Non-Color" if channel in {"normal", "roughness"} else "sRGB"
    cache[key] = image
    return image


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    cache = {}
    replaced = 0
    for material in bpy.data.materials:
        if not material.use_nodes:
            continue
        asset = MATERIAL_SETS.get(material.name)
        if not asset:
            continue
        for node in material.node_tree.nodes:
            if node.type != "TEX_IMAGE" or node.image is None:
                continue
            channel = channel_of(node.image.name)
            # Keep the original 1K roughness PNG: Blender's WebP exporter
            # writes an empty metallic-roughness texture when that pack is
            # re-encoded, which breaks GLTFLoader. Albedo and normal are the
            # maps that actually need the resolution.
            if channel == "roughness":
                continue
            image = load_map(asset, channel, cache)
            if image is None:
                log("missing map", asset, channel)
                continue
            node.image = image
            replaced += 1
    log("replaced", replaced, "texture references")

    # Keep the original node/mesh names for village-kit.js.
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=88,
    )
    log("VILLAGE_KIT", OUT, os.path.getsize(OUT) // (1024 * 1024), "MB")


if __name__ == "__main__":
    main()
