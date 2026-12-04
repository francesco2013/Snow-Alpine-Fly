import bpy, math, random, os
from mathutils import Vector, noise
OUT=os.environ['OUT']; SEED=int(os.environ.get('SEED','7')); random.seed(SEED)
bpy.ops.wm.read_factory_settings(use_empty=True)
# Rough cliff wall: X width, Y depth, Z height
nx, nz = 42, 26
W, D, H = 44.0, 9.0, 27.0
verts=[]; faces=[]
for layer in range(2):
    ybase = -D/2 if layer==0 else D/2
    for j in range(nz+1):
        z = H * j / nz
        for i in range(nx+1):
            x = -W/2 + W*i/nx
            edge = 1.0 - min(1.0, abs(x)/(W*0.5)) * 0.35
            n1 = noise.noise(Vector((x*0.16+SEED,z*0.11+2.1,layer*3.2))) * 1.9
            n2 = noise.noise(Vector((x*0.46-2.0,z*0.34+SEED,layer*1.7))) * 0.75
            y = ybase + (n1+n2) * edge
            # jagged broken top edge
            if j == nz:
                z += noise.noise(Vector((x*0.55+1.7,SEED,3.0))) * 3.0
            # taper base
            if j == 0:
                x *= 0.94
            verts.append((x,y,z))
idx = lambda layer,j,i: layer*(nz+1)*(nx+1) + j*(nx+1) + i
for layer in range(2):
    for j in range(nz):
        for i in range(nx):
            a=idx(layer,j,i); b=a+1; c=idx(layer,j+1,i); d=c+1
            if layer==0: faces.append([a,b,d,c])
            else: faces.append([a,c,d,b])
# side rims
for i in range(nx):
    for layer,rev in [(0,False),(1,True)]:
        a=idx(0,0,i); b=idx(0,0,i+1); c=idx(1,0,i+1); d=idx(1,0,i)
        faces.append([a,b,c,d] if not rev else [d,c,b,a])
        a=idx(0,nz,i); b=idx(0,nz,i+1); c=idx(1,nz,i+1); d=idx(1,nz,i)
        faces.append([a,c,d,b] if not rev else [b,d,c,a])
for j in range(nz):
    for i in [0,nx]:
        a=idx(0,j,i); b=idx(0,j+1,i); c=idx(1,j+1,i); d=idx(1,j,i)
        faces.append([a,b,c,d] if i==0 else [d,c,b,a])
me=bpy.data.meshes.new('CliffMesh'); me.from_pydata(verts,[],faces); me.update()
ob=bpy.data.objects.new('AlpineCliff',me); bpy.context.scene.collection.objects.link(ob)
# UVs by world-space box projection
uv=me.uv_layers.new(name='UVMap')
for p in me.polygons:
    nx_,ny_,nz_=p.normal; ax,ay,az=abs(nx_),abs(ny_),abs(nz_)
    for li in p.loop_indices:
        v=me.vertices[me.loops[li].vertex_index].co
        if ax>=ay and ax>=az: u,vv=v.y,v.z
        elif ay>=ax and ay>=az: u,vv=v.x,v.z
        else: u,vv=v.x,v.y
        uv.data[li].uv=(u*0.08+0.5,vv*0.08+0.5)
def pbr(name,folder,ident,nstr=.9):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out=nt.nodes.new('ShaderNodeOutputMaterial'); bs=nt.nodes.new('ShaderNodeBsdfPrincipled'); nt.links.new(bs.outputs['BSDF'],out.inputs['Surface'])
    root=f'/data/Sentinel Manager/assets/textures/{folder}/{ident}'
    d=nt.nodes.new('ShaderNodeTexImage'); d.image=bpy.data.images.load(f'{root}/{ident}_diffuse_1k.jpg'); d.image.colorspace_settings.name='sRGB'
    tn=nt.nodes.new('ShaderNodeTexImage'); tn.image=bpy.data.images.load(f'{root}/{ident}_normal_1k.jpg'); tn.image.colorspace_settings.name='Non-Color'
    r=nt.nodes.new('ShaderNodeTexImage'); r.image=bpy.data.images.load(f'{root}/{ident}_roughness_1k.jpg'); r.image.colorspace_settings.name='Non-Color'
    nm=nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value=nstr
    nt.links.new(d.outputs['Color'],bs.inputs['Base Color']); nt.links.new(tn.outputs['Color'],nm.inputs['Color']); nt.links.new(nm.outputs['Normal'],bs.inputs['Normal']); nt.links.new(r.outputs['Color'],bs.inputs['Roughness'])
    return m
rock=pbr('CliffRock','rock','rock_face')
snow=bpy.data.materials.new('CliffSnow'); snow.use_nodes=True; bs=snow.node_tree.nodes.get('Principled BSDF'); bs.inputs['Base Color'].default_value=(.84,.9,.97,1); bs.inputs['Roughness'].default_value=.85
me.materials.append(rock); me.materials.append(snow)
# snow on upward ledges; rock otherwise
for p in me.polygons:
    if p.normal.z > 0.58 and p.center.z > 1.5:
        p.material_index=1
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active=ob
bpy.ops.object.shade_smooth()
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',use_selection=True,export_apply=True,export_texcoords=True,export_normals=True,export_materials='EXPORT',export_yup=True)
print('CLIFF_EXPORTED',OUT)
