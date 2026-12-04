import bpy, bmesh, math, os, random
from mathutils import Vector, noise
OUT=os.environ['OUT']
bpy.ops.wm.read_factory_settings(use_empty=True)
nx, ny = 56, 36
sx, sy = 5.0, 3.2
verts=[]; faces=[]; uvs=[]
for j in range(ny+1):
    y=-sy/2 + sy*j/ny
    for i in range(nx+1):
        x=-sx/2 + sx*i/nx
        ex=1-min(1,abs(x)/(sx*.5)); ey=1-min(1,abs(y)/(sy*.5))
        fall=max(0,ex)*max(0,ey)
        base=0.65*math.exp(-((x/2.0)**2+(y/1.15)**2))*fall
        n=noise.noise(Vector((x*0.7+4,y*0.7-2,0.3)))*0.12
        h=max(0.02,base+n*fall)
        verts.append((x,y,h)); uvs.append((x*0.55+0.5,y*0.55+0.5))
for j in range(ny):
    for i in range(nx):
        a=j*(nx+1)+i; b=a+1; c=a+nx+1; d=c+1
        faces.append([a,c,b,b,c,d])
me=bpy.data.meshes.new('DriftMesh'); me.from_pydata(verts,[],faces); me.update()
uv=me.uv_layers.new(name='UVMap')
for idx,loop in enumerate(me.loops): uv.data[idx].uv=uvs[loop.vertex_index]
ob=bpy.data.objects.new('SnowDrift',me); bpy.context.scene.collection.objects.link(ob)
mat=bpy.data.materials.new('DriftSnow'); mat.use_nodes=True
nt=mat.node_tree
for n in list(nt.nodes): nt.nodes.remove(n)
out=nt.nodes.new('ShaderNodeOutputMaterial'); bsdf=nt.nodes.new('ShaderNodeBsdfPrincipled'); bsdf.location=(250,0)
nt.links.new(bsdf.outputs['BSDF'],out.inputs['Surface'])
tex=nt.nodes.new('ShaderNodeTexImage'); tex.image=bpy.data.images.load('/data/Sentinel Manager/assets/textures/snow/snow_01/snow_01_diffuse_1k.jpg'); tex.image.colorspace_settings.name='sRGB'
ntex=nt.nodes.new('ShaderNodeTexImage'); ntex.image=bpy.data.images.load('/data/Sentinel Manager/assets/textures/snow/snow_01/snow_01_normal_1k.jpg'); ntex.image.colorspace_settings.name='Non-Color'
nmap=nt.nodes.new('ShaderNodeNormalMap')
rtex=nt.nodes.new('ShaderNodeTexImage'); rtex.image=bpy.data.images.load('/data/Sentinel Manager/assets/textures/snow/snow_01/snow_01_roughness_1k.jpg'); rtex.image.colorspace_settings.name='Non-Color'
uvnode=nt.nodes.new('ShaderNodeUVMap'); uvnode.uv_map='UVMap'
for node in (tex,ntex,rtex): nt.links.new(uvnode.outputs['UV'],node.inputs['Vector'])
nt.links.new(tex.outputs['Color'],bsdf.inputs['Base Color'])
nt.links.new(ntex.outputs['Color'],nmap.inputs['Color'])
nt.links.new(nmap.outputs['Normal'],bsdf.inputs['Normal'])
nt.links.new(rtex.outputs['Color'],bsdf.inputs['Roughness'])
bsdf.inputs['Base Color'].default_value=(0.88,0.93,0.98,1)
bsdf.inputs['Roughness'].default_value=0.82
ob.data.materials.append(mat)
m=ob.modifiers.new('Solidify','SOLIDIFY'); m.thickness=.08; m.offset=-1
bpy.context.view_layer.objects.active=ob; bpy.ops.object.modifier_apply(modifier=m.name)
bpy.ops.object.shade_smooth()
bpy.ops.object.select_all(action='DESELECT')
ob.select_set(True)
bpy.context.view_layer.objects.active=ob
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',use_selection=True,export_apply=True,export_image_format='AUTO',export_texcoords=True,export_normals=True,export_materials='EXPORT',export_yup=True)
print('DRIFT_EXPORTED',OUT)
