import bpy, os, math, random
from mathutils import Vector
from mathutils.bvhtree import BVHTree
SRC=os.environ['SRC']; OUT=os.environ['OUT']; RAYS=int(os.environ.get('RAYS','24'))
random.seed(7321)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
objs=[o for o in bpy.data.objects if o.type=='MESH']
bpy.context.view_layer.update()
verts=[]; faces=[]
for o in objs:
    mw=o.matrix_world
    off=len(verts)
    verts.extend([mw@v.co for v in o.data.vertices])
    for p in o.data.polygons:
        faces.append([off+i for i in p.vertices])
n=len(verts)
verts += [Vector((-160,-160,0)),Vector((160,-160,0)),Vector((160,160,0)),Vector((-160,160,0))]
faces += [[n,n+1,n+2],[n,n+2,n+3]]
bvh=BVHTree.FromPolygons(verts,faces,all_triangles=False)
dirs=[]
for i in range(RAYS):
    u1=(i+0.5)/RAYS; u2=(i*0.61803398875)%1.0
    r=math.sqrt(u1); phi=2*math.pi*u2
    dirs.append(Vector((r*math.cos(phi), r*math.sin(phi), math.sqrt(max(0,1-u1)))))
for o in objs:
    mw=o.matrix_world; nmat=mw.to_3x3()
    me=o.data
    if not me.color_attributes:
        me.color_attributes.new(name='BakedAO', type='BYTE_COLOR', domain='CORNER')
    ca=me.color_attributes.active_color or me.color_attributes[0]
    ca.name='BakedAO'
    aos=[]
    for v in me.vertices:
        p=mw@v.co; nrm=(nmat@v.normal).normalized()
        up=Vector((0,0,1)) if abs(nrm.z)<0.9 else Vector((1,0,0))
        t=nrm.cross(up).normalized(); b=nrm.cross(t).normalized()
        origin=p+nrm*0.025
        occ=0
        for d in dirs:
            wd=(t*d.x+b*d.y+nrm*d.z).normalized()
            hit=bvh.ray_cast(origin, wd, 9.0)
            if hit[0] is not None and hit[3] > 0.04:
                occ+=1
        ao=1.0-0.68*(occ/RAYS)
        aos.append(max(0.28,min(1.0,ao)))
    for loop in me.loops:
        a=aos[loop.vertex_index]
        ca.data[loop.index].color=(a,a,a,1.0)
    print('AO',o.name,'verts',len(me.vertices),'mean',sum(aos)/max(1,len(aos)))
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.select_set(True)
bpy.context.view_layer.objects.active=objs[0]
bpy.ops.export_scene.gltf(filepath=OUT,export_format='GLB',use_selection=True,export_apply=True,export_image_format='AUTO',export_texcoords=True,export_normals=True,export_materials=os.environ.get('MATS','EXPORT'),export_yup=True,export_vertex_color='ACTIVE',export_all_vertex_colors=True)
print('AO_EXPORTED',OUT)
