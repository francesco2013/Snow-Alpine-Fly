"""Generate high-detail alpine boulders with 2K PBR maps.

The old props were 1,280-triangle icospheres with 1K textures.  These are
displaced, fractured boulder meshes (about 30k triangles each) that keep the
same normalized footprint the game expects, so they drop into props.js.
"""
from __future__ import annotations

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector, noise

sys.path.insert(0, os.path.dirname(__file__))
from lib import log, ROOT  # noqa: E402

OUT = os.path.join(ROOT, "assets", "models", "props")
TEX = os.path.join(ROOT, "assets", "textures", "rock", "dark_rock")


def pbr_material():
    material = bpy.data.materials.new("RockPBR")
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    for node in list(nodes):
        nodes.remove(node)
    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (620, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (320, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    diffuse = nodes.new("ShaderNodeTexImage")
    diffuse.location = (-320, 220)
    diffuse.image = bpy.data.images.load(os.path.join(TEX, "dark_rock_diffuse_2k.webp"))
    diffuse.image.colorspace_settings.name = "sRGB"
    normal = nodes.new("ShaderNodeTexImage")
    normal.location = (-320, -20)
    normal.image = bpy.data.images.load(os.path.join(TEX, "dark_rock_normal_2k.webp"))
    normal.image.colorspace_settings.name = "Non-Color"
    normal_map = nodes.new("ShaderNodeNormalMap")
    normal_map.location = (0, -60)
    normal_map.inputs["Strength"].default_value = 1.1
    rough = nodes.new("ShaderNodeTexImage")
    rough.location = (-320, -260)
    rough.image = bpy.data.images.load(os.path.join(TEX, "dark_rock_roughness_2k.webp"))
    rough.image.colorspace_settings.name = "Non-Color"
    links.new(diffuse.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(normal.outputs["Color"], normal_map.inputs["Color"])
    links.new(normal_map.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(rough.outputs["Color"], bsdf.inputs["Roughness"])
    return material


def make_boulder(name, seed, scale, target_tris=32000):
    random.seed(seed)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=7, radius=1.0)
    obj = bpy.context.object
    obj.name = name
    mesh = obj.data
    for vertex in mesh.vertices:
        p = vertex.co.copy()
        n = p.normalized()
        # Broad shape, broken facets, then a finer fracture network.
        broad = noise.noise(Vector((n.x * 1.7 + seed, n.y * 1.7 - 2.3, n.z * 1.7 + 1.2)))
        facet = noise.noise(Vector((n.x * 4.1 - 1.1, n.y * 4.1 + 3.7, n.z * 4.1 - 4.2)))
        crack = 1.0 - abs(noise.noise(Vector((n.x * 7.3 + 9.1, n.y * 7.3 - 5.4, n.z * 7.3 + 2.8))))
        radius = 1.0 + broad * 0.30 + facet * 0.12 - (crack ** 5) * 0.07
        # A few flattened shear faces keep it from reading as a potato.
        for axis, amount in ((n.x, 0.16), (n.z, 0.22)):
            radius -= max(0.0, axis) ** 6 * amount
        vertex.co = Vector((p.x * radius * scale[0], p.y * radius * scale[1], p.z * radius * scale[2]))

    # Flatten the base so the rock sits in the snow.
    for vertex in mesh.vertices:
        if vertex.co.z < -0.42:
            vertex.co.z = -0.42 + (vertex.co.z + 0.42) * 0.18

    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    if len(mesh.polygons) > target_tris:
        modifier = obj.modifiers.new("Decimate", "DECIMATE")
        modifier.ratio = target_tris / len(mesh.polygons)
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(58), island_margin=0.012)
    bpy.ops.object.mode_set(mode="OBJECT")
    mesh.materials.clear()
    mesh.materials.append(pbr_material())

    # Center X/Y and put the base at Z=0, matching props.loadTemplate.
    bpy.context.view_layer.update()
    minv = Vector((1e9, 1e9, 1e9))
    maxv = Vector((-1e9, -1e9, -1e9))
    for corner in obj.bound_box:
        w = obj.matrix_world @ Vector(corner)
        for i in range(3):
            minv[i] = min(minv[i], w[i])
            maxv[i] = max(maxv[i], w[i])
    center = (minv + maxv) / 2
    for vertex in mesh.vertices:
        vertex.co.x -= center.x
        vertex.co.y -= center.y
        vertex.co.z -= minv.z
    mesh.update()
    bpy.context.view_layer.update()
    return obj


def export(obj, path):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=88,
    )
    log("BOULDER", path, os.path.getsize(path) // 1024, "KB", len(obj.data.polygons), "faces")


def main():
    os.makedirs(OUT, exist_ok=True)
    specs = [
        ("rock_1", 3, (1.15, 0.90, 0.92)),
        ("rock_2", 11, (0.95, 0.78, 1.18)),
        ("rock_3", 29, (1.35, 1.00, 0.72)),
    ]
    for name, seed, scale in specs:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = make_boulder(name, seed, scale)
        export(obj, os.path.join(OUT, f"{name}.glb"))


if __name__ == "__main__":
    main()
