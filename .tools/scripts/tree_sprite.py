import bpy, os, math, random, bmesh
from mathutils import Vector, Matrix

SRC = os.environ['SOURCE_BLEND']
OUT = os.environ['OUT_PNG']
VARIANT = os.environ.get('VARIANT','a')
LOD = os.environ.get('LOD','LOD1')
SNOW_COUNT = int(os.environ.get('SNOW_COUNT','1100'))
GOLD = os.environ.get('GOLD','0') == '1'
RES_X = int(os.environ.get('RES_X','1024'))
RES_Y = int(os.environ.get('RES_Y','1536'))

random.seed(9041)
bpy.ops.wm.open_mainfile(filepath=SRC)

# Isolate one tree LOD.
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes:
    o.hide_render = True
obj = next((o for o in meshes if f'{VARIANT}_{LOD}' in o.name), None)
if obj is None:
    obj = next((o for o in meshes if LOD in o.name), None)
if obj is None:
    raise RuntimeError('No tree mesh found')
obj.hide_render = False
obj.hide_set(False)

# Optionally shift foliage toward a golden larch colour.
if GOLD:
    for mat in bpy.data.materials:
        if mat and mat.use_nodes and ('twig' in mat.name or 'dead' in mat.name):
            for node in mat.node_tree.nodes:
                if node.type == 'BSDF_PRINCIPLED':
                    base = node.inputs.get('Base Color')
                    if base and not base.is_linked:
                        base.default_value = (0.42, 0.25, 0.08, 1.0)

# Compute world bounds.
minv = Vector((1e9,1e9,1e9)); maxv = Vector((-1e9,-1e9,-1e9))
for c in obj.bound_box:
    w = obj.matrix_world @ Vector(c)
    for i in range(3):
        minv[i] = min(minv[i], w[i]); maxv[i] = max(maxv[i], w[i])
height = maxv.z - minv.z

# Add irregular snow clumps on upward-facing branches/leaf cards.
snow_mat = bpy.data.materials.new('Snow_Branch_Clumps')
snow_mat.use_nodes = True
nt = snow_mat.node_tree
nodes = nt.nodes; links = nt.links
for n in list(nodes):
    nodes.remove(n)
out = nodes.new('ShaderNodeOutputMaterial'); out.location = (500, 0)
bsdf = nodes.new('ShaderNodeBsdfPrincipled'); bsdf.location = (220, 0)
bsdf.inputs['Base Color'].default_value = (0.80, 0.89, 0.97, 1)
bsdf.inputs['Roughness'].default_value = 0.72
bsdf.inputs['Subsurface Weight'].default_value = 0.12
try: bsdf.inputs['Subsurface Radius'].default_value = (0.4, 0.55, 0.8)
except Exception: pass
links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

# Template icosphere vertices/faces.
bm = bmesh.new()
bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
verts = [v.co.copy() for v in bm.verts]
faces = [[v.index for v in f.verts] for f in bm.faces]
bm.free()

# Candidate polygons: upward-facing and above the lower trunk.
candidates = []
for poly in obj.data.polygons:
    wc = obj.matrix_world @ poly.center
    n = (obj.matrix_world.to_3x3() @ poly.normal).normalized()
    if n.z > 0.15 and wc.z > minv.z + height * 0.16:
        candidates.append((poly, wc, n, max(1e-6, poly.area)))
if not candidates:
    candidates = [(p, obj.matrix_world @ p.center, (obj.matrix_world.to_3x3() @ p.normal).normalized(), 1.0) for p in obj.data.polygons[:SNOW_COUNT]]

weights = [c[3] for c in candidates]
snow_verts = []; snow_faces = []
for i in range(SNOW_COUNT):
    poly, wc, n, area = random.choices(candidates, weights=weights, k=1)[0]
    size = random.uniform(0.045, 0.16) * (1.0 + 0.3 * (wc.z - minv.z) / max(height, 1))
    # Flatten snow clumps along the local up axis.
    rot = n.to_track_quat('Z','Y').to_matrix().to_4x4()
    scale = Matrix.Diagonal(Vector((size, size * random.uniform(0.65, 1.0), size * random.uniform(0.32, 0.55), 1.0)))
    mat = Matrix.Translation(wc + n * (size * 0.25)) @ rot @ scale
    base = len(snow_verts)
    for v in verts:
        snow_verts.append(mat @ v)
    for f in faces:
        snow_faces.append([base + idx for idx in f])

mesh = bpy.data.meshes.new('SnowClumpsMesh')
mesh.from_pydata([tuple(v) for v in snow_verts], [], snow_faces)
mesh.update()
snow_obj = bpy.data.objects.new('SnowClumps', mesh)
bpy.context.scene.collection.objects.link(snow_obj)
snow_obj.data.materials.append(snow_mat)

# Remove cameras/lights.
for o in list(bpy.data.objects):
    if o.type in {'CAMERA','LIGHT'}:
        bpy.data.objects.remove(o, do_unlink=True)

scene = bpy.context.scene
cam_data = bpy.data.cameras.new('Camera'); cam = bpy.data.objects.new('Camera', cam_data)
scene.collection.objects.link(cam); scene.camera = cam
center = (minv + maxv) / 2
cam_data.type = 'ORTHO'
cam_data.ortho_scale = height * 1.09
cam.location = (center.x, center.y - height * 3, center.z)
cam.rotation_euler = (Vector((center.x, center.y, center.z)) - cam.location).to_track_quat('-Z','Y').to_euler()

# HDRI from downloaded asset.
world = bpy.data.worlds.new('Winter World'); scene.world = world; world.use_nodes = True
wnt = world.node_tree
for n in list(wnt.nodes): wnt.nodes.remove(n)
wout = wnt.nodes.new('ShaderNodeOutputWorld')
wbg = wnt.nodes.new('ShaderNodeBackground')
wenv = wnt.nodes.new('ShaderNodeTexEnvironment')
wenv.image = bpy.data.images.load('/data/Sentinel Manager/assets/hdri/horn-koppe_snow_2k.hdr')
wbg.inputs['Strength'].default_value = 0.55
wnt.links.new(wenv.outputs['Color'], wbg.inputs['Color'])
wnt.links.new(wbg.outputs['Background'], wout.inputs['Surface'])

sun_data = bpy.data.lights.new('Sun','SUN'); sun_data.energy = 3.6; sun_data.angle = math.radians(2.5)
sun = bpy.data.objects.new('Sun',sun_data); scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(58), 0, math.radians(35))

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.resolution_x = RES_X
scene.render.resolution_y = RES_Y
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.filepath = OUT
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
bpy.ops.render.render(write_still=True)
print('SPRITE_RENDERED', OUT)
