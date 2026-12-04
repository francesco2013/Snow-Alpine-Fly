import bpy, math
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(name,color,rough=0.8):
    m=bpy.data.materials.new(name); m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF'); b.inputs['Base Color'].default_value=(*color,1); b.inputs['Roughness'].default_value=rough
    return m
brown=mat('DeerBrown',(0.22,0.13,0.065),0.92)
cream=mat('DeerCream',(0.46,0.36,0.24),0.9)
dark=mat('Hoof',(0.025,0.018,0.012),0.65)
antler=mat('Antler',(0.32,0.26,0.17),0.75)
eye=mat('Eye',(0.006,0.004,0.003),0.2)
white=mat('CowWhite',(0.78,0.76,0.7),0.88)
black=mat('CowBlack',(0.025,0.022,0.02),0.85)
pink=mat('CowPink',(0.48,0.25,0.24),0.8)
horn=mat('Horn',(0.5,0.45,0.32),0.55)

def add(parts,o,m):
    o.data.materials.append(m); parts.append(o)
def sphere(parts,name,sx,sy,sz,x,y,z,m,seg=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg,ring_count=max(6,seg//2),radius=1,location=(x,y,z))
    o=bpy.context.object; o.name=name; o.scale=(sx,sy,sz); bpy.ops.object.transform_apply(scale=True); add(parts,o,m); return o
def box(parts,name,sx,sy,sz,x,y,z,m,rot=(0,0,0)):
    bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z),rotation=rot); o=bpy.context.object; o.name=name; o.scale=(sx,sy,sz); bpy.ops.object.transform_apply(rotation=True,scale=True); add(parts,o,m); return o
def cyl(parts,name,r,d,x,y,z,m,rot=(0,0,0),v=10):
    bpy.ops.mesh.primitive_cylinder_add(vertices=v,radius=r,depth=d,location=(x,y,z),rotation=rot); o=bpy.context.object; o.name=name; add(parts,o,m); return o
def cone(parts,name,r,d,x,y,z,m,rot=(0,0,0),v=8):
    bpy.ops.mesh.primitive_cone_add(vertices=v,radius1=r,radius2=0,depth=d,location=(x,y,z),rotation=rot); o=bpy.context.object; o.name=name; add(parts,o,m); return o
def export(parts,path):
    groups={}
    for o in parts:
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
        bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
        mn=o.data.materials[0].name
        groups.setdefault(mn,[]).append(o)
    for mn,objs in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active=objs[0]
        if len(objs)>1: bpy.ops.object.join()
        bpy.context.object.name=mn
    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active=[o for o in bpy.data.objects if o.type=='MESH'][0]
    bpy.ops.export_scene.gltf(filepath=path,export_format='GLB',use_selection=True,export_apply=True,export_texcoords=True,export_normals=True,export_materials='EXPORT',export_yup=True)

# deer: origin ground, side profile along Y
p=[]
sphere(p,'body',0.62,1.15,0.62,0,0.15,1.0,brown,20)
sphere(p,'chest',0.56,0.55,0.62,0,-0.65,1.03,brown,16)
sphere(p,'neck',0.28,0.28,0.72,0,-0.98,1.35,brown,12)
sphere(p,'head',0.26,0.42,0.28,0,-1.15,1.78,brown,14)
sphere(p,'muzzle',0.17,0.30,0.16,0,-1.40,1.68,cream,10)
for sx in (-1,1):
    cone(p,'ear',0.10,0.25,sx*0.22,-1.02,1.98,brown,rot=(0.2,0,0.35))
    sphere(p,'eye',0.035,0.035,0.04,sx*0.16,-1.32,1.82,eye,8)
    for i in range(3):
        cyl(p,'antler',0.025,0.55,sx*(0.13+i*0.05),-1.05,2.15+i*0.22,antler,rot=(0.2,0, sx*0.45),v=6)
        cyl(p,'antlerbranch',0.018,0.30,sx*(0.26+i*0.06),-1.18,2.30+i*0.22,antler,rot=(0.4,0,sx*0.9),v=5)
for sx in (-1,1):
    for sy in (-0.72,0.78):
        cyl(p,'leg',0.075,1.0,sx*0.34,sy,0.52,brown,v=8)
        cyl(p,'hoof',0.09,0.18,sx*0.34,sy,0.06,dark,v=8)
cone(p,'tail',0.12,0.30,0,1.30,1.15,cream,rot=(0.4,0,0))
export(p,'/data/Sentinel Manager/assets/models/props/deer.glb')

bpy.ops.wm.read_factory_settings(use_empty=True)
def matx(name,color,rough=0.8):
    m=bpy.data.materials.new(name); m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF'); b.inputs['Base Color'].default_value=(*color,1); b.inputs['Roughness'].default_value=rough
    return m
white=matx('CowWhite',(0.78,0.76,0.7),0.88)
black=matx('CowBlack',(0.025,0.022,0.02),0.85)
pink=matx('CowPink',(0.48,0.25,0.24),0.8)
horn=matx('Horn',(0.5,0.45,0.32),0.55)
eye2=matx('Eye',(0.006,0.004,0.003),0.2)
p=[]
sphere(p,'body',0.72,1.12,0.72,0,0.05,1.0,white,20)
sphere(p,'head',0.40,0.48,0.40,0,-1.18,1.15,white,16)
sphere(p,'muzzle',0.27,0.26,0.22,0,-1.55,1.02,pink,10)
for sx in (-1,1):
    sphere(p,'ear',0.16,0.08,0.08,sx*0.38,-1.10,1.35,white,8)
    cone(p,'horn',0.05,0.25,sx*0.20,-1.23,1.52,horn,rot=(0.3,0,sx*0.7),v=6)
    sphere(p,'eye',0.04,0.04,0.045,sx*0.27,-1.43,1.22,eye2,8)
for sx in (-1,1):
    for sy in (-0.68,0.68):
        cyl(p,'leg',0.10,1.0,sx*0.38,sy,0.52,white,v=8)
        cyl(p,'hoof',0.11,0.16,sx*0.38,sy,0.06,black,v=8)
sphere(p,'udder',0.28,0.30,0.25,0,0.45,0.55,pink,12)
sphere(p,'spot1',0.28,0.38,0.20,-0.45,0.1,1.34,black,10)
sphere(p,'spot2',0.34,0.28,0.18,0.42,-0.4,1.35,black,10)
sphere(p,'spot3',0.25,0.3,0.2,0.38,0.7,1.28,black,10)
cone(p,'tail',0.09,0.35,0,1.25,1.12,white,rot=(0.6,0,0))
export(p,'/data/Sentinel Manager/assets/models/props/cow.glb')
print('ANIMALS_EXPORTED')
