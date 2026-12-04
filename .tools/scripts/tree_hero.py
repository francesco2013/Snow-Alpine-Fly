import bpy, bmesh, os, math, random
from mathutils import Vector, Matrix
SRC=os.environ['SRC']; OUT=os.environ['OUT']; TARGET_TRIS=int(os.environ.get('TARGET_TRIS','45000'))
random.seed(4412)
bpy.ops.wm.open_mainfile(filepath=SRC)
meshes=[o for o in bpy.data.objects if o.type=='MESH']
for o in meshes: o.hide_render=True
obj=next((o for o in meshes if 'pine_tree_01_a_LOD2' in o.name),None) or next(o for o in meshes if 'LOD2' in o.name)
obj.hide_render=False
bpy.context.view_layer.objects.active=obj; obj.select_set(True)
tris=sum(len(p.vertices)-2 for p in obj.data.polygons)
if tris>TARGET_TRIS:
    mod=obj.modifiers.new('HeroDecimate','DECIMATE'); mod.ratio=TARGET_TRIS/tris
    bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.context.view_layer.update()
minv=Vector((1e9,1e9,1e9)); maxv=Vector((-1e9,-1e9,-1e9))
for c in obj.bound_box:
    w=obj.matrix_world@Vector(c)
    for i in range(3): minv[i]=min(minv[i],w[i]); maxv[i]=max(maxv[i],w[i])
# root at ground and center
obj.location.x-= (minv.x+maxv.x)/2; obj.location.y-=(minv.y+maxv.y)/2; obj.location.z-=minv.z
bpy.context.view_layer.update()
minv.z=0
height=maxv.z-minv.z
# Snow clumps
bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=1,radius=1.0)
tverts=[v.co.copy() for v in bm.verts]; tfaces=[[v.index for v in f.verts] for f in bm.faces]; bm.free()
cands=[]
for p in obj.data.polygons:
    wc=obj.matrix_world@p.center
    n=(obj.matrix_world.to_3x3()@p.normal).normalized()
    if n.z>0.18 and wc.z>height*0.12: cands.append((wc,n,p.area))
weights=[c[2] for c in cands]
sv=[]; sf=[]
for i in range(800):
    wc,n,area=random.choices(cands,weights=weights,k=1)[0]
    s=random.uniform(.04,.16)
    rot=n.to_track_quat('Z','Y').to_matrix().to_4x4()
    scale=Matrix.Diagonal(Vector((s,s*random.uniform(.65,1.0),s*random.uniform(.3,.5),1)))
    mat=Matrix.Translation(wc+n*s*.25)@rot@scale
    b=len(sv)
    for v in tverts: sv.append(mat@v)
    for f in tfaces: sf.append([b+i for i in f])
me=bpy.data.meshes.new('SnowClumpsMesh'); me.from_pydata([tuple(v) for v in sv],[],sf); me.update()
so=bpy.data.objects.new('SnowClumps',me); bpy.context.scene.collection.objects.link(so)
mat=bpy.data.materials.new('Snow_Clumps'); mat.use_nodes=True
bs=mat.node_tree.nodes.get('Principled BSDF'); bs.inputs['Base Color'].default_value=(.78,.87,.95,1); bs.inputs['Roughness'].default_value=.8
so.data.materials.append(mat)
# export only this tree and snow
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True); so.select_set(True)
bpy.context.view_layer.objects.active=obj
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',use_selection=True,export_apply=True,export_image_format='AUTO',export_texcoords=True,export_normals=True,export_materials='EXPORT',export_yup=True)
print('HERO_EXPORTED',OUT, 'tris', sum(len(p.vertices)-2 for p in obj.data.polygons))
