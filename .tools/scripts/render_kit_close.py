import bpy, os, math
from mathutils import Vector
SRC=os.environ['SRC']; OUT=os.environ['OUT']; PREFIX=os.environ.get('PREFIX','chalet__')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
for o in list(bpy.data.objects):
    if o.type=='MESH' and not o.name.startswith(PREFIX):
        bpy.data.objects.remove(o,do_unlink=True)
meshes=[o for o in bpy.data.objects if o.type=='MESH']
minv=Vector((1e9,1e9,1e9)); maxv=Vector((-1e9,-1e9,-1e9))
for o in meshes:
    for c in o.bound_box:
        w=o.matrix_world@Vector(c)
        for i in range(3): minv[i]=min(minv[i],w[i]); maxv[i]=max(maxv[i],w[i])
center=(minv+maxv)/2; size=max(maxv.x-minv.x,maxv.y-minv.y,maxv.z-minv.z)
for o in list(bpy.data.objects):
    if o.type in {'CAMERA','LIGHT'}: bpy.data.objects.remove(o,do_unlink=True)
cam_data=bpy.data.cameras.new('Camera'); cam=bpy.data.objects.new('Camera',cam_data); bpy.context.scene.collection.objects.link(cam); bpy.context.scene.camera=cam
cam.location=(center.x+size*1.45, center.y-size*1.95, center.z+size*0.48)
cam.rotation_euler=(center-cam.location).to_track_quat('-Z','Y').to_euler(); cam_data.lens=40
scene=bpy.context.scene
world=bpy.data.worlds.new('World'); scene.world=world; world.use_nodes=True
wnt=world.node_tree; bg=wnt.nodes.get('Background'); bg.inputs['Color'].default_value=(.45,.6,.8,1); bg.inputs['Strength'].default_value=1.0
sun_data=bpy.data.lights.new('Sun','SUN'); sun_data.energy=4.0; sun_data.angle=math.radians(3); sun=bpy.data.objects.new('Sun',sun_data); scene.collection.objects.link(sun); sun.rotation_euler=(math.radians(52),0,math.radians(35))
bpy.ops.mesh.primitive_plane_add(size=size*6, location=(center.x,center.y,minv.z-.01)); ground=bpy.context.object
mat=bpy.data.materials.new('SnowGround'); mat.use_nodes=True; bsdf=mat.node_tree.nodes.get('Principled BSDF'); bsdf.inputs['Base Color'].default_value=(.82,.88,.95,1); bsdf.inputs['Roughness'].default_value=.82; ground.data.materials.append(mat)
scene.render.engine='CYCLES'; scene.cycles.device='CPU'; scene.cycles.samples=32; scene.cycles.use_denoising=True
scene.render.resolution_x=1000; scene.render.resolution_y=700; scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'; scene.render.filepath=OUT
scene.view_settings.view_transform='AgX'; scene.view_settings.look='AgX - Medium High Contrast'
bpy.ops.render.render(write_still=True)
print('KIT_CLOSE',OUT)
