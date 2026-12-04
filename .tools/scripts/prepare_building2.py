import bpy, bmesh, os, math, random
from mathutils import Vector

SRC=os.environ['SOURCE_GLB']; OUT=os.environ['OUT_GLB']
TARGET_HEIGHT=float(os.environ.get('TARGET_HEIGHT','8.5'))
TARGET_TRIS=int(os.environ.get('TARGET_TRIS','12000'))
REMOVE=[s.strip() for s in os.environ.get('REMOVE','').split(',') if s.strip()]
ROOF_Z=float(os.environ.get('ROOF_Z','0.50'))
random.seed(7719)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
for obj in list(bpy.data.objects):
    if any(s and s.lower() in obj.name.lower() for s in REMOVE):
        bpy.data.objects.remove(obj, do_unlink=True)
meshes=[o for o in bpy.data.objects if o.type=='MESH']
if not meshes: raise RuntimeError('no meshes')
tot=sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in meshes)
ratio=min(1.0,TARGET_TRIS/max(tot,1))
for o in meshes:
    if ratio<0.985:
        m=o.modifiers.new('Dec','DECIMATE'); m.ratio=max(.2,ratio)
        bpy.context.view_layer.objects.active=o; bpy.ops.object.modifier_apply(modifier=m.name)
bpy.context.view_layer.update()
minv=Vector((1e9,1e9,1e9)); maxv=Vector((-1e9,-1e9,-1e9))
for o in meshes:
    for c in o.bound_box:
        w=o.matrix_world@Vector(c)
        for i in range(3): minv[i]=min(minv[i],w[i]); maxv[i]=max(maxv[i],w[i])
height=maxv.z-minv.z; scale=TARGET_HEIGHT/height
mid=Vector(((minv.x+maxv.x)/2,(minv.y+maxv.y)/2,minv.z))
for o in meshes: o.location-=mid
for o in meshes: o.scale*=scale
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active=meshes[0]
bpy.ops.object.transform_apply(location=True,rotation=False,scale=True)
bpy.context.view_layer.update()
minv=Vector((1e9,1e9,1e9)); maxv=Vector((-1e9,-1e9,-1e9))
for o in meshes:
    for c in o.bound_box:
        w=o.matrix_world@Vector(c)
        for i in range(3): minv[i]=min(minv[i],w[i]); maxv[i]=max(maxv[i],w[i])
height=maxv.z-minv.z
cx=(minv.x+maxv.x)/2; cy=(minv.y+maxv.y)/2
for o in meshes: o.location.x-=cx; o.location.y-=cy
bpy.context.view_layer.update()
width=maxv.x-minv.x; depth=maxv.y-minv.y

def plain_snow():
    mat=bpy.data.materials.new('Snow_Roof_Clean'); mat.use_nodes=True
    b=mat.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value=(0.82,0.89,0.96,1)
    b.inputs['Roughness'].default_value=0.78
    b.inputs['Metallic'].default_value=0.0
    return mat
snowmat=plain_snow()

# ---- Roof snow shell from upward faces, then keep only large welded islands.
verts=[]; faces=[]; uvs=[]; vkeys={}
def key(v):
    return (round(v.x,4),round(v.y,4),round(v.z,4))
for o in meshes:
    mw=o.matrix_world; m3=mw.to_3x3()
    for p in o.data.polygons:
        n=(m3@p.normal).normalized(); c=mw@p.center
        if n.z<0.52: continue
        if c.z<minv.z+height*ROOF_Z: continue
        if p.area<0.008: continue
        idxs=[]
        for vi in p.vertices:
            w=mw@o.data.vertices[vi].co
            w=Vector((w.x,w.y,w.z))
            k=key(w)
            if k not in vkeys:
                vkeys[k]=len(verts); verts.append((w.x,w.y,w.z))
            idxs.append(vkeys[k])
        if len(idxs)>=3:
            faces.append(idxs)
if faces:
    me=bpy.data.meshes.new('Snow_Shell_Mesh'); me.from_pydata(verts,[],faces); me.update()
    snow=bpy.data.objects.new('Snow_Shell',me); bpy.context.scene.collection.objects.link(snow); snow.data.materials.append(snowmat)
    # Weld and keep only substantial connected roof islands.
    bm=bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=0.05)
    bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table()
    seen=set(); remove=set()
    for f in bm.faces:
        if f.index in seen: continue
        stack=[f]; comp=[]; seen.add(f.index)
        while stack:
            cur=stack.pop(); comp.append(cur)
            for e in cur.edges:
                for nf in e.link_faces:
                    if nf.index not in seen:
                        seen.add(nf.index); stack.append(nf)
        area=sum(cf.calc_area() for cf in comp)
        if area<0.5 or len(comp)<4:
            remove.update(comp)
    if remove:
        bmesh.ops.delete(bm,geom=list(remove),context='FACES')
    bm.to_mesh(me); bm.free()
    # Give the snow a soft wind-packed surface.
    tex=bpy.data.textures.new('SnowNoise','CLOUDS'); tex.noise_scale=0.5
    d=snow.modifiers.new('Displace','DISPLACE'); d.texture=tex; d.strength=0.025; d.mid_level=0.5
    bpy.context.view_layer.objects.active=snow; bpy.ops.object.modifier_apply(modifier=d.name)
    s=snow.modifiers.new('Solidify','SOLIDIFY'); s.thickness=0.045; s.offset=1.0
    bpy.ops.object.modifier_apply(modifier=s.name)
    bpy.ops.object.shade_smooth()

    # icicles on lower roof boundaries
    bm=bmesh.new(); bm.from_mesh(me); bm.edges.ensure_lookup_table()
    cand=[]
    for e in bm.edges:
        if not e.is_boundary: continue
        c=(e.verts[0].co+e.verts[1].co)*.5
        if c.z<minv.z+height*(ROOF_Z-0.02): continue
        cand.append(c.copy())
    bm.free(); random.shuffle(cand)
    iv=[]; iff=[]
    for c in cand[:34]:
        L=random.uniform(.12,.48); r=random.uniform(.015,.04); b=len(iv)
        iv += [(c.x-r,c.y,c.z),(c.x+r,c.y,c.z),(c.x,c.y+r,c.z),(c.x,c.y-r,c.z),(c.x,c.y,c.z-L)]
        iff += [[b,b+1,b+4],[b+1,b+2,b+4],[b+2,b+3,b+4],[b+3,b,b+4],[b+1,b,b+3],[b+2,b+1,b+3]]
    if iv:
        im=bpy.data.meshes.new('Icicle_Mesh'); im.from_pydata(iv,[],iff); im.update()
        ice=bpy.data.objects.new('Icicles',im); bpy.context.scene.collection.objects.link(ice)
        mat=bpy.data.materials.new('Clear_Ice'); mat.use_nodes=True
        bs=mat.node_tree.nodes.get('Principled BSDF'); bs.inputs['Base Color'].default_value=(.68,.84,.95,1); bs.inputs['Roughness'].default_value=.12
        try: bs.inputs['Transmission Weight'].default_value=.35
        except Exception: pass
        ice.data.materials.append(mat)

# A few low base drifts, no flying plates.
for i in range(10):
    a=random.random()*math.tau
    radius=random.uniform(0.55,1.15)
    x=math.cos(a)*width*.55*radius; y=math.sin(a)*depth*.55*radius
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=1.0,location=(x,y,0.05))
    o=bpy.context.object; o.name='BaseSnowDrift'; s=random.uniform(.35,.9)
    o.scale=(s,s*random.uniform(.7,1.2),s*random.uniform(.12,.24))
    o.data.materials.append(snowmat)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)

bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    if o.type=='MESH': o.select_set(True)
bpy.context.view_layer.objects.active=next(o for o in bpy.data.objects if o.type=='MESH')
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',use_selection=True,export_apply=True,export_image_format='AUTO',export_texcoords=True,export_normals=True,export_materials='EXPORT',export_yup=True)
print('BUILDING_EXPORTED',OUT)
