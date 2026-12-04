import bpy, bmesh, os, math, random
from mathutils import Vector, Matrix

SRC = os.environ['SOURCE_GLB']
OUT = os.environ['OUT_GLB']
TARGET_HEIGHT = float(os.environ.get('TARGET_HEIGHT','8.5'))
TARGET_TRIS = int(os.environ.get('TARGET_TRIS','12000'))
REMOVE = [s.strip() for s in os.environ.get('REMOVE','').split(',') if s.strip()]
ADD_SNOW = os.environ.get('ADD_SNOW','1') == '1'
random.seed(8841)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)

for obj in list(bpy.data.objects):
    if any(s and s.lower() in obj.name.lower() for s in REMOVE):
        bpy.data.objects.remove(obj, do_unlink=True)

mesh_objs = [o for o in bpy.data.objects if o.type == 'MESH']
if not mesh_objs:
    raise RuntimeError('No mesh in source')

total_tris = sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in mesh_objs)
ratio = min(1.0, TARGET_TRIS / max(total_tris, 1))
for o in mesh_objs:
    if ratio < 0.985:
        mod = o.modifiers.new('LOD_Decimate','DECIMATE')
        mod.ratio = max(0.18, ratio)
        mod.use_collapse_triangulate = False
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=mod.name)

bpy.context.view_layer.update()
minv = Vector((1e9,1e9,1e9)); maxv = Vector((-1e9,-1e9,-1e9))
for o in mesh_objs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        for i in range(3):
            minv[i] = min(minv[i], w[i]); maxv[i] = max(maxv[i], w[i])
height = maxv.z - minv.z
if height <= 0.001:
    raise RuntimeError('Degenerate bounds')
scale = TARGET_HEIGHT / height

for o in mesh_objs:
    o.location -= Vector(((minv.x+maxv.x)/2, (minv.y+maxv.y)/2, minv.z))
for o in mesh_objs:
    o.scale *= scale
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT')
for o in mesh_objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = mesh_objs[0]
bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)

bpy.context.view_layer.update()
minv = Vector((1e9,1e9,1e9)); maxv = Vector((-1e9,-1e9,-1e9))
for o in mesh_objs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        for i in range(3):
            minv[i] = min(minv[i], w[i]); maxv[i] = max(maxv[i], w[i])
height = maxv.z - minv.z
center_x = (minv.x + maxv.x) / 2
center_y = (minv.y + maxv.y) / 2
for o in mesh_objs:
    o.location.x -= center_x
    o.location.y -= center_y
bpy.context.view_layer.update()

def make_snow_material():
    mat = bpy.data.materials.get('Winter_Snow_PBR')
    if mat:
        return mat
    mat = bpy.data.materials.new('Winter_Snow_PBR')
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (650,0)
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled'); bsdf.location = (380,0)
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.location = (-450,120)
    tex.image = bpy.data.images.load('/data/Sentinel Manager/assets/textures/snow/snow_01/snow_01_diffuse_2k.jpg')
    tex.image.colorspace_settings.name = 'sRGB'
    ntex = nt.nodes.new('ShaderNodeTexImage'); ntex.location = (-450,-180)
    ntex.image = bpy.data.images.load('/data/Sentinel Manager/assets/textures/snow/snow_01/snow_01_normal_2k.jpg')
    ntex.image.colorspace_settings.name = 'Non-Color'
    nmap = nt.nodes.new('ShaderNodeNormalMap'); nmap.location = (-150,-180)
    rtex = nt.nodes.new('ShaderNodeTexImage'); rtex.location = (-450,-420)
    rtex.image = bpy.data.images.load('/data/Sentinel Manager/assets/textures/snow/snow_01/snow_01_roughness_2k.jpg')
    rtex.image.colorspace_settings.name = 'Non-Color'
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.location = (-700,120); uv.uv_map = 'SnowUV'
    nt.links.new(uv.outputs['UV'], tex.inputs['Vector'])
    nt.links.new(uv.outputs['UV'], ntex.inputs['Vector'])
    nt.links.new(uv.outputs['UV'], rtex.inputs['Vector'])
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    nt.links.new(ntex.outputs['Color'], nmap.inputs['Color'])
    nt.links.new(rtex.outputs['Color'], bsdf.inputs['Roughness'])
    bsdf.inputs['Metallic'].default_value = 0.0
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat

def make_ice_material():
    mat = bpy.data.materials.new('Icicle_Ice')
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (0.73,0.86,0.96,1)
    bsdf.inputs['Roughness'].default_value = 0.12
    bsdf.inputs['Metallic'].default_value = 0.0
    try: bsdf.inputs['Transmission Weight'].default_value = 0.25
    except Exception: pass
    return mat

snow = None
snow_material = make_snow_material()
if ADD_SNOW:
    verts = []; faces = []; uvs = []
    for o in mesh_objs:
        mw = o.matrix_world
        m3 = mw.to_3x3()
        for p in o.data.polygons:
            n = (m3 @ p.normal).normalized()
            c = mw @ p.center
            if n.z < 0.42: continue
            if c.z < minv.z + height * 0.34: continue
            if p.area < 0.004: continue
            base = len(verts)
            for vi in p.vertices:
                w = mw @ o.data.vertices[vi].co
                verts.append((w.x, w.y, w.z + 0.035))
            ax = abs(n.x); ay = abs(n.y); az = abs(n.z)
            for vi in p.vertices:
                w = mw @ o.data.vertices[vi].co
                if az >= ax and az >= ay:
                    u, v = w.x / 2.2, w.y / 2.2
                elif ax >= ay:
                    u, v = w.y / 2.2, w.z / 2.2
                else:
                    u, v = w.x / 2.2, w.z / 2.2
                uvs.append((u, v))
            faces.append(list(range(base, base + len(p.vertices))))
    if verts:
        me = bpy.data.meshes.new('Snow_Shell_Mesh')
        me.from_pydata(verts, [], faces)
        me.update()
        snow = bpy.data.objects.new('Snow_Shell', me)
        bpy.context.scene.collection.objects.link(snow)
        snow.data.materials.append(snow_material)
        uv = snow.data.uv_layers.new(name='SnowUV')
        for li, loop in enumerate(snow.data.loops):
            uv.data[li].uv = uvs[li]
        tex = bpy.data.textures.new('Snow_Noise','CLOUDS'); tex.noise_scale = 0.35
        disp = snow.modifiers.new('Snow_Displace','DISPLACE'); disp.texture = tex; disp.strength = 0.055; disp.mid_level = 0.5
        bpy.context.view_layer.objects.active = snow
        bpy.ops.object.modifier_apply(modifier=disp.name)
        sol = snow.modifiers.new('Snow_Thickness','SOLIDIFY'); sol.thickness = 0.055; sol.offset = 1.0
        bpy.ops.object.modifier_apply(modifier=sol.name)
        ice_mat = make_ice_material()
        bm = bmesh.new(); bm.from_mesh(snow.data)
        bm.edges.ensure_lookup_table()
        candidates = []
        for e in bm.edges:
            if not e.is_boundary: continue
            c = (e.verts[0].co + e.verts[1].co) * 0.5
            if c.z < minv.z + height * 0.34: continue
            if c.z > maxv.z: continue
            candidates.append(c.copy())
        bm.free()
        random.shuffle(candidates)
        ice_verts=[]; ice_faces=[]
        for c in candidates[:46]:
            length = random.uniform(0.14,0.55)
            rad = random.uniform(0.018,0.045)
            base = len(ice_verts)
            ice_verts.extend([
                (c.x-rad,c.y,c.z), (c.x+rad,c.y,c.z), (c.x,c.y+rad,c.z), (c.x,c.y-rad,c.z),
                (c.x,c.y,c.z-length)
            ])
            ice_faces.extend([
                [base,base+1,base+4],[base+1,base+2,base+4],[base+2,base+3,base+4],[base+3,base,base+4],
                [base+1,base,base+3],[base+2,base+1,base+3]
            ])
        if ice_verts:
            im = bpy.data.meshes.new('Icicle_Mesh'); im.from_pydata(ice_verts,[],ice_faces); im.update()
            ice = bpy.data.objects.new('Icicles', im); bpy.context.scene.collection.objects.link(ice)
            ice.data.materials.append(ice_mat)
        base_clumps=[]
        xmin,xmax = minv.x-center_x, maxv.x-center_x
        ymin,ymax = minv.y-center_y, maxv.y-center_y
        for i in range(26):
            side=random.randrange(4)
            if side==0: x=xmin+random.random()*(xmax-xmin); y=ymin-random.uniform(0,1.0)
            elif side==1: x=xmin+random.random()*(xmax-xmin); y=ymax+random.uniform(0,1.0)
            elif side==2: x=xmin-random.uniform(0,1.0); y=ymin+random.random()*(ymax-ymin)
            else: x=xmax+random.uniform(0,1.0); y=ymin+random.random()*(ymax-ymin)
            s=random.uniform(0.35,1.0)
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1.0, location=(x,y,0.07))
            cl=bpy.context.object; cl.name='BaseSnowDrift'
            cl.scale=(s, s*random.uniform(.7,1.2), s*random.uniform(.15,.3))
            cl.data.materials.append(snow_material)
            base_clumps.append(cl)
        if base_clumps:
            bpy.ops.object.select_all(action='DESELECT')
            for cl in base_clumps: cl.select_set(True)
            bpy.context.view_layer.objects.active=base_clumps[0]
            bpy.ops.object.transform_apply(location=True,rotation=False,scale=True)

bpy.ops.object.select_all(action='DESELECT')
export_objs = [o for o in bpy.data.objects if o.type=='MESH']
for o in export_objs: o.select_set(True)
bpy.context.view_layer.objects.active = export_objs[0]
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_image_format='AUTO',
    export_texcoords=True,
    export_normals=True,
    export_materials='EXPORT',
    export_yup=True,
)
print('BUILDING_EXPORTED', OUT)
