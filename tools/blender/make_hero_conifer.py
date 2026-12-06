"""Build a near-field hero conifer from the original Poly Haven source.

LOD1 is decimated to ~110k triangles (the old runtime asset was 58k) and gets
2,200 fine snow clumps, so trees the camera flies past keep branch structure
instead of turning into a dark cone.  The default is a fir because its full
conical crown matches the billboard forest better than a sparse pine.
"""
from __future__ import annotations

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
from lib import log, ROOT  # noqa: E402

SRC = os.environ.get("SOURCE_BLEND", "/data/Sentinel Manager/assets/models/trees/fir_tree_01_1k.blend")
OUT = os.environ.get("OUT", os.path.join(ROOT, "assets", "models", "trees", "conifer_hero_hi.glb"))
TARGET_TRIS = int(os.environ.get("TARGET_TRIS", "110000"))
TREE_MATCH = os.environ.get("TREE_MATCH", "fir_tree_01_a_LOD1")
SNOW_COUNT = int(os.environ.get("SNOW_COUNT", "2200"))


def snow_material():
    material = bpy.data.materials.new("Snow_Clumps")
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.80, 0.88, 0.96, 1)
    bsdf.inputs["Roughness"].default_value = 0.66
    bsdf.inputs["Subsurface Weight"].default_value = 0.1
    return material


def main():
    random.seed(4412)
    bpy.ops.wm.open_mainfile(filepath=SRC)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    for obj in meshes:
        obj.hide_render = True
    tree = next((o for o in meshes if TREE_MATCH in o.name), None)
    if tree is None:
        raise RuntimeError(f"{TREE_MATCH} not found")
    tree.hide_render = False
    bpy.context.view_layer.objects.active = tree
    tree.select_set(True)

    tris = sum(len(p.vertices) - 2 for p in tree.data.polygons)
    if tris > TARGET_TRIS:
        modifier = tree.modifiers.new("HeroDecimate", "DECIMATE")
        modifier.ratio = TARGET_TRIS / tris
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    log("hero tree decimated", tris, "->", sum(len(p.vertices) - 2 for p in tree.data.polygons))

    bpy.context.view_layer.update()
    minv = Vector((1e9, 1e9, 1e9))
    maxv = Vector((-1e9, -1e9, -1e9))
    for corner in tree.bound_box:
        world = tree.matrix_world @ Vector(corner)
        for i in range(3):
            minv[i] = min(minv[i], world[i])
            maxv[i] = max(maxv[i], world[i])
    tree.location.x -= (minv.x + maxv.x) / 2
    tree.location.y -= (minv.y + maxv.y) / 2
    tree.location.z -= minv.z
    bpy.context.view_layer.update()
    minv.z = 0
    height = maxv.z - minv.z

    # Fine snow, concentrated on upward-facing branches.
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    template_verts = [v.co.copy() for v in bm.verts]
    template_faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    candidates = []
    for poly in tree.data.polygons:
        world = tree.matrix_world @ poly.center
        normal = (tree.matrix_world.to_3x3() @ poly.normal).normalized()
        if normal.z > 0.18 and world.z > height * 0.12:
            candidates.append((world, normal, max(1e-6, poly.area)))
    weights = [c[2] for c in candidates]
    snow_verts = []
    snow_faces = []
    for _ in range(SNOW_COUNT):
        world, normal, _area = random.choices(candidates, weights=weights, k=1)[0]
        size = random.uniform(0.045, 0.13)
        rot = normal.to_track_quat("Z", "Y").to_matrix().to_4x4()
        scale = Matrix.Diagonal(
            Vector((size, size * random.uniform(0.62, 1.0), size * random.uniform(0.25, 0.45), 1.0))
        )
        transform = Matrix.Translation(world + normal * size * 0.18) @ rot @ scale
        base = len(snow_verts)
        for vertex in template_verts:
            snow_verts.append(transform @ vertex)
        for face in template_faces:
            snow_faces.append([base + i for i in face])
    mesh = bpy.data.meshes.new("SnowClumpsMesh")
    mesh.from_pydata([tuple(v) for v in snow_verts], [], snow_faces)
    mesh.update()
    snow = bpy.data.objects.new("SnowClumps", mesh)
    bpy.context.scene.collection.objects.link(snow)
    snow.data.materials.append(snow_material())

    bpy.ops.object.select_all(action="DESELECT")
    tree.select_set(True)
    snow.select_set(True)
    bpy.context.view_layer.objects.active = tree
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=90,
    )
    log("HERO_CONIFER", OUT, os.path.getsize(OUT) // 1024, "KB", "snow", SNOW_COUNT)


if __name__ == "__main__":
    main()
