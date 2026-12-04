import bpy, bmesh, math, os, random
from mathutils import Vector, noise
OUT=os.environ['OUT']; SEED=int(os.environ.get('SEED','3')); random.seed(SEED)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1.0)
ob=bpy.context.object; ob.name='AlpineRock'
me=ob.data
for v in me.vertices:
    p=v.co
    r=1.0+noise.noise(Vector((p.x*2.1+SEED,p.y*2.1-2.3,p.z*2.1+1.2)))*0.24
    v.co = Vector((p.x*r*1.15, p.y*r*0.82, p.z*r))
for v in me.vertices:
    if v.co.z < -0.45: v.co.z = -0.45 + (v.co.z+0.45)*0.25
bpy.context.view_layer.objects.active=ob
bpy.ops.object.shade_smooth()
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02); bpy.ops.object.mode_set(mode='OBJECT')
def mat_rock():
    m=bpy.data.materials.new('RockPBR'); m.use_nodes=True
    nt=m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out=nt.nodes.new('ShaderNodeOutputMaterial'); b=nt.nodes.new('ShaderNodeBsdfPrincipled'); b.location=(300,0)
    nt.links.new(b.outputs['BSDF'],out.inputs['Surface'])
    t=nt.nodes.new('ShaderNodeTexImage'); t.image=bpy.data.images.load('/data/Sentinel Manager/assets/textures/rock/dark_rock/dark_rock_diffuse_1k.jpg'); t.image.colorspace_settings.name='sRGB'
    tn=nt.nodes.new('ShaderNodeTexImage'); tn.image=bpy.data.images.load('/data/Sentinel Manager/assets/textures/rock/dark_rock/dark_rock_normal_1k.jpg'); tn.image.colorspace_settings.name='Non-Color'
    nm=nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tn.outputs['Color'],nm.inputs['Color']); nt.links.new(nm.outputs['Normal'],b.inputs['Normal'])
    tr=nt.nodes.new('ShaderNodeTexImage'); tr.image=bpy.data.images.load('/data/Sentinel Manager/assets/textures/rock/dark_rock/dark_rock_roughness_1k.jpg'); tr.image.colorspace_settings.name='Non-Color'; nt.links.new(tr.outputs['Color'],b.inputs['Roughness'])
    nt.links.new(t.outputs['Color'],b.inputs['Base Color'])
    return m
def mat_snow():
    m=bpy.data.materials.new('RockSnow'); m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF'); b.inputs['Base Color'].default_value=(.83,.9,.97,1); b.inputs['Roughness'].default_value=.82
    return m
me.materials.append(mat_rock()); me.materials.append(mat_snow())
for p in me.polygons:
    if p.normal.z>0.52 and p.center.z>-0.15:
        p.material_index=1
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',use_selection=True,export_apply=True,export_image_format='AUTO',export_texcoords=True,export_normals=True,export_materials='EXPORT',export_yup=True)
print('ROCK_EXPORTED',OUT)
