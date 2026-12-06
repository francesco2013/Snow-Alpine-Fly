"""Render high-resolution winter tree sprites with Cycles on the GPU.

The game's forest is billboard based, so the atlas is the single biggest
texture-quality lever for the trees.  This replaces the old 1024x1536 sprites
with 2048x3072 renders from the original Poly Haven tree meshes, adds finer
snow clumps and lights them with the game's sun direction.

Examples:
    SOURCE_BLEND=.../fir_tree_01_1k.blend VARIANTS=a,b,c LOD=LOD1 OUT_DIR=... \\
        /opt/blender/blender -b --python tools/blender/render_tree_sprites.py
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
from lib import setup_cycles_gpu, log, ROOT  # noqa: E402

SRC = os.environ["SOURCE_BLEND"]
VARIANTS = os.environ.get("VARIANTS", "a").split(",")
LOD = os.environ.get("LOD", "LOD1")
OUT_DIR = os.environ.get("OUT_DIR", os.path.join(ROOT, "assets", "models", "trees", "sprites", "trimmed"))
RES_X = int(os.environ.get("RES_X", "2048"))
RES_Y = int(os.environ.get("RES_Y", "3072"))
SNOW_COUNT = int(os.environ.get("SNOW_COUNT", "2200"))
SAMPLES = int(os.environ.get("SAMPLES", "96"))

os.makedirs(OUT_DIR, exist_ok=True)
random.seed(9041)

# Game sun direction is (0.42, 0.50, 0.64) in Y-up; Blender is Z-up.
SUN_DIR = Vector((0.42, 0.64, 0.50)).normalized()


def make_snow_material():
    mat = bpy.data.materials.get("Snow_Branch_Fine") or bpy.data.materials.new("Snow_Branch_Fine")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    for node in list(nodes):
        nodes.remove(node)
    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (520, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (220, 0)
    bsdf.inputs["Base Color"].default_value = (0.78, 0.87, 0.97, 1)
    bsdf.inputs["Roughness"].default_value = 0.58
    bsdf.inputs["Subsurface Weight"].default_value = 0.16
    try:
        bsdf.inputs["Subsurface Radius"].default_value = (0.45, 0.6, 0.9)
    except Exception:
        pass
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def add_snow_clumps(target, min_z):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    verts = [v.co.copy() for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    # Break the icosphere symmetry a little so clumps do not look like beads.
    rng = random.Random(4711)
    for v in verts:
        v *= 0.82 + rng.random() * 0.36

    height = max((target.matrix_world @ v.co).z for v in target.data.vertices) - min_z
    candidates = []
    for poly in target.data.polygons:
        world = target.matrix_world @ poly.center
        normal = (target.matrix_world.to_3x3() @ poly.normal).normalized()
        if normal.z > 0.18 and world.z > min_z + height * 0.14:
            candidates.append((world, normal, max(1e-6, poly.area)))
    if not candidates:
        return None
    weights = [c[2] for c in candidates]
    snow_verts = []
    snow_faces = []
    for _ in range(SNOW_COUNT):
        world, normal, _area = random.choices(candidates, weights=weights, k=1)[0]
        size = random.uniform(0.048, 0.135) * (0.85 + 0.3 * (world.z - min_z) / max(height, 1))
        rot = normal.to_track_quat("Z", "Y").to_matrix().to_4x4()
        scale = Matrix.Diagonal(
            Vector((size, size * random.uniform(0.6, 1.0), size * random.uniform(0.22, 0.42), 1.0))
        )
        transform = Matrix.Translation(world + normal * (size * 0.18)) @ rot @ scale
        base = len(snow_verts)
        for v in verts:
            snow_verts.append(transform @ v)
        for face in faces:
            snow_faces.append([base + i for i in face])

    mesh = bpy.data.meshes.new("SnowClumpsMesh")
    mesh.from_pydata([tuple(v) for v in snow_verts], [], snow_faces)
    mesh.update()
    snow = bpy.data.objects.new("SnowClumps", mesh)
    bpy.context.scene.collection.objects.link(snow)
    snow.data.materials.append(make_snow_material())
    return snow


def isolate(target):
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            obj.hide_render = obj is not target
            try:
                obj.hide_set(obj is not target)
            except RuntimeError:
                pass
    target.hide_render = False
    try:
        target.hide_set(False)
    except RuntimeError:
        pass


def render_variant(variant, lod):
    target = next((o for o in bpy.data.objects if o.type == "MESH" and f"_{variant}_{lod}" in o.name), None)
    if target is None:
        log("no mesh for", variant, lod)
        return
    isolate(target)

    # Clear the previous variant's snow.
    existing = bpy.data.objects.get("SnowClumps")
    if existing:
        bpy.data.objects.remove(existing, do_unlink=True)

    target.data.calc_loop_triangles()
    min_z = min((target.matrix_world @ v.co).z for v in target.data.vertices)
    snow = add_snow_clumps(target, min_z)

    bpy.context.view_layer.update()
    minv = Vector((1e9, 1e9, 1e9))
    maxv = Vector((-1e9, -1e9, -1e9))
    for c in target.bound_box:
        w = target.matrix_world @ Vector(c)
        for i in range(3):
            minv[i] = min(minv[i], w[i])
            maxv[i] = max(maxv[i], w[i])
    center = (minv + maxv) / 2
    height = maxv.z - minv.z

    scene = bpy.context.scene
    cam = bpy.data.objects.get("SpriteCamera")
    if cam is None:
        cam_data = bpy.data.cameras.new("SpriteCamera")
        cam = bpy.data.objects.new("SpriteCamera", cam_data)
        scene.collection.objects.link(cam)
        scene.camera = cam
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = height * 1.10
    cam.location = (center.x, center.y - height * 3.0, center.z)
    cam.rotation_euler = (Vector((center.x, center.y, center.z)) - cam.location).to_track_quat("-Z", "Y").to_euler()

    species = "pine" if "pine_tree" in os.path.basename(SRC) else "fir"
    path = os.path.join(OUT_DIR, f"{species}_{variant}.png")
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "16"
    scene.render.filepath = path
    setup_cycles_gpu(samples=SAMPLES, resolution=(RES_X, RES_Y), denoise=True)
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    log("RENDER_SPRITE", variant, path)
    bpy.ops.render.render(write_still=True)
    log("SPRITE_DONE", variant, path)


def main():
    bpy.ops.wm.open_mainfile(filepath=SRC)
    scene = bpy.context.scene
    scene.render.film_transparent = True

    world = bpy.data.worlds.new("Winter World") if not scene.world else scene.world
    scene.world = world
    world.use_nodes = True
    nodes = world.node_tree.nodes
    links = world.node_tree.links
    for node in list(nodes):
        nodes.remove(node)
    out = nodes.new("ShaderNodeOutputWorld")
    background = nodes.new("ShaderNodeBackground")
    env = nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(os.path.join(ROOT, "assets", "hdri", "horn-koppe_snow_2k.hdr"))
    background.inputs["Strength"].default_value = 0.62
    links.new(env.outputs["Color"], background.inputs["Color"])
    links.new(background.outputs["Background"], out.inputs["Surface"])

    sun_data = bpy.data.lights.new("Sun", "SUN")
    sun_data.energy = 4.2
    sun_data.angle = math.radians(2.2)
    sun = bpy.data.objects.new("Sun", sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = SUN_DIR.to_track_quat("Z", "Y").to_euler()

    for variant in VARIANTS:
        render_variant(variant.strip(), LOD)


if __name__ == "__main__":
    main()
