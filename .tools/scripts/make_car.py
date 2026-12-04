import bpy, math
from mathutils import Vector
OUT='/data/Sentinel Manager/assets/models/props/car.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
parts=[]
def mat(name,color,rough=0.4,metal=0.0,emit=None):
    m=bpy.data.materials.new(name); m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF'); b.inputs['Base Color'].default_value=(*color,1); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    if emit:
        b.inputs['Emission Color'].default_value=(*emit,1); b.inputs['Emission Strength'].default_value=2.0
    return m
paint=mat('CarPaint',(0.28,0.035,0.03),0.32,0.25)
glass=mat('CarGlass',(0.025,0.045,0.06),0.08,0.1)
tire=mat('Tire',(0.012,0.012,0.014),0.88)
rim=mat('Rim',(0.38,0.4,0.42),0.28,0.85)
chrome=mat('Chrome',(0.55,0.57,0.6),0.2,0.95)
head=mat('Headlight',(0.95,0.92,0.78),0.15,0.0,(1.0,0.9,0.65))
tail=mat('Taillight',(0.35,0.02,0.02),0.2,0.0,(1.0,0.04,0.02))
snow=mat('CarSnow',(0.82,0.88,0.95),0.7)
black=mat('BlackTrim',(0.015,0.015,0.017),0.55,0.2)
def box(name,sx,sy,sz,x,y,z,m,bev=0.04,rot=(0,0,0)):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z),rotation=rot)
    o=bpy.context.object; o.name=name; o.scale=(sx,sy,sz)
    bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
    if bev>0:
        md=o.modifiers.new('b','BEVEL'); md.width=bev; md.segments=3
        bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_apply(modifier=md.name)
    o.data.materials.append(m); parts.append(o); return o
def cyl(name,r,d,x,y,z,m,rot=(0,0,0),v=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=v,radius=r,depth=d,location=(x,y,z),rotation=rot)
    o=bpy.context.object; o.name=name; o.data.materials.append(m); parts.append(o); return o
# body
box('body',1.92,4.35,0.62,0,0,0.62,paint,0.10)
box('hood',1.78,1.30,0.25,0,-1.35,1.02,paint,0.06)
box('trunk',1.80,0.95,0.25,0,1.55,1.02,paint,0.05)
box('cabin',1.68,2.25,0.72,0,0.10,1.30,paint,0.12)
box('roof',1.60,2.0,0.10,0,0.10,1.70,paint,0.05)
# windows
box('windshield',1.46,0.06,0.62,0,-1.15,1.38,glass,0.02,rot=(-0.35,0,0))
box('rearwindow',1.42,0.06,0.56,0,1.30,1.38,glass,0.02,rot=(0.35,0,0))
for sx in (-1,1):
    box('sidewindow',0.05,0.82,0.52,sx*0.855,-0.42,1.38,glass,0.02)
    box('sidewindow',0.05,0.75,0.52,sx*0.855,0.52,1.38,glass,0.02)
    box('mirror',0.24,0.12,0.12,sx*1.02,-0.82,1.22,black,0.02)
# wheels
for sx in (-1,1):
    for sy in (-1.35,1.35):
        cyl('tire',0.37,0.26,sx*0.98,sy,0.40,tire,rot=(0,math.pi/2,0),v=20)
        cyl('rim',0.20,0.28,sx*0.985,sy,0.40,rim,rot=(0,math.pi/2,0),v=12)
        cyl('hub',0.07,0.30,sx*0.99,sy,0.40,chrome,rot=(0,math.pi/2,0),v=8)
# bumpers, grille, lights
box('frontbumper',1.92,0.22,0.28,0,-2.18,0.42,black,0.05)
box('rearbumper',1.92,0.22,0.28,0,2.18,0.42,black,0.05)
box('grille',1.1,0.08,0.25,0,-2.20,0.72,chrome,0.02)
for sx in (-0.68,0.68):
    box('headlight',0.34,0.08,0.20,sx,-2.20,0.83,head,0.03)
    box('taillight',0.30,0.08,0.22,sx,2.20,0.83,tail,0.03)
# roof rack and cargo box
for sx in (-0.62,0.62):
    box('rackrail',0.07,1.9,0.08,sx,0.05,1.78,black,0.01)
box('cargobox',1.18,1.65,0.30,0,0.05,1.94,black,0.10)
box('cargosnow',1.18,1.65,0.08,0,0.05,2.12,snow,0.03)
# snow on roof/hood/windshield
box('roofsnow',1.50,1.8,0.08,0,0.1,1.78,snow,0.04)
box('hoodsnow',1.6,1.1,0.06,0,-1.25,1.16,snow,0.03)
box('windshieldsnow',1.4,0.12,0.04,0,-1.15,1.69,snow,0.02,rot=(-0.35,0,0))
# door seams and handles
for sx in (-1,1):
    box('doorline',0.02,0.055,1.0,sx*0.965,0.1,0.95,black,0.005)
    box('handle',0.03,0.22,0.06,sx*0.975,-0.2,1.05,chrome,0.01)
# join by material
groups={}
for o in parts:
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    mn=o.data.materials[0].name if o.data.materials else 'none'
    groups.setdefault(mn,[]).append(o)
for mn,objs in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]
    if len(objs)>1: bpy.ops.object.join()
    j=bpy.context.object; j.name=mn
bpy.ops.object.select_all(action='SELECT')
bpy.context.view_layer.objects.active=[o for o in bpy.data.objects if o.type=='MESH'][0]
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',use_selection=True,export_apply=True,export_image_format='AUTO',export_texcoords=True,export_normals=True,export_materials='EXPORT',export_yup=True)
print('CAR_EXPORTED',OUT)
