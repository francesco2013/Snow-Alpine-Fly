import bpy, math, os, random
from mathutils import Vector, noise

# Angular alpine boulder: a noisy icosphere chiselled by random planes so it has flat
# faces and crisp arrises, with the base flattened. One material (RockPBR); snow is
# blended in the shader from the world-space normal, so no snow polygons are exported.
OUT = os.environ['OUT']
SEED = int(os.environ.get('SEED', '3'))
IMAGES = os.environ.get('IMAGES', '1') == '1'
random.seed(SEED)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1.0)
ob = bpy.context.object
ob.name = 'AlpineRock'
me = ob.data
for v in me.vertices:
    p = v.co
    r = 1.0 + noise.noise(Vector((p.x * 1.7 + SEED, p.y * 1.7 - 2.3, p.z * 1.7 + 1.2))) * 0.2
    v.co = Vector((p.x * r * 1.15, p.y * r * 0.85, p.z * r))
cuts = []
for i in range(15):
    n = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-0.3, 0.95))).normalized()
    cuts.append((n, random.uniform(0.5, 0.84)))
for v in me.vertices:
    for n, d in cuts:
        t = v.co.dot(n)
        if t > d:
            v.co -= n * (t - d)
for v in me.vertices:
    if v.co.z < -0.45:
        v.co.z = -0.45 + (v.co.z + 0.45) * 0.25
bpy.context.view_layer.objects.active = ob
bpy.ops.object.shade_smooth()
me.set_sharp_from_angle(angle=math.radians(40))
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
bpy.ops.object.mode_set(mode='OBJECT')


def mat_rock():
    m = bpy.data.materials.new('RockPBR')
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    b = nt.nodes.new('ShaderNodeBsdfPrincipled')
    b.location = (300, 0)
    nt.links.new(b.outputs['BSDF'], out.inputs['Surface'])
    root = '/data/Sentinel Manager/assets/textures/rock/dark_rock/dark_rock'
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(root + '_diffuse_1k.jpg')
    t.image.colorspace_settings.name = 'sRGB'
    tn = nt.nodes.new('ShaderNodeTexImage')
    tn.image = bpy.data.images.load(root + '_normal_1k.jpg')
    tn.image.colorspace_settings.name = 'Non-Color'
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    tr = nt.nodes.new('ShaderNodeTexImage')
    tr.image = bpy.data.images.load(root + '_roughness_1k.jpg')
    tr.image.colorspace_settings.name = 'Non-Color'
    nt.links.new(tr.outputs['Color'], b.inputs['Roughness'])
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    return m


me.materials.append(mat_rock())
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True,
                          export_image_format='AUTO' if IMAGES else 'NONE', export_texcoords=True,
                          export_normals=True, export_materials='EXPORT', export_yup=True)
print('ROCK_EXPORTED', OUT, 'tris', sum(len(p.vertices) - 2 for p in me.polygons))
