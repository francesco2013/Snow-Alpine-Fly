import bpy, os, math
from mathutils import Vector
src = os.environ['ASSET_PATH']
out = os.environ['OUT_PATH']
which = os.environ.get('WHICH','LOD1')
snow = os.environ.get('SNOW','0') == '1'
bpy.ops.wm.open_mainfile(filepath=src)
# Remove non-mesh / hide all, then show one tree object
mesh_objs=[o for o in bpy.data.objects if o.type=='MESH']
for o in bpy.data.objects:
    if o.type == 'MESH':
        o.hide_render = True
targets=[o for o in mesh_objs if ('a_'+which) in o.name]
if not targets:
    targets=[o for o in mesh_objs if which in o.name]
for o in targets: o.hide_render=False
# remove cameras/lights existing
for o in list(bpy.data.objects):
    if o.type in {'CAMERA','LIGHT'}:
        bpy.data.objects.remove(o, do_unlink=True)
# camera
scene=bpy.context.scene
cam_data=bpy.data.cameras.new('Camera')
cam=bpy.data.objects.new('Camera',cam_data); scene.collection.objects.link(cam)
scene.camera=cam
# bounding box of visible meshes
minv=Vector((1e9,1e9,1e9)); maxv=Vector((-1e9,-1e9,-1e9))
for o in targets:
    for c in o.bound_box:
        w=o.matrix_world @ Vector(c)
        minv.x=min(minv.x,w.x); minv.y=min(minv.y,w.y); minv.z=min(minv.z,w.z)
        maxv.x=max(maxv.x,w.x); maxv.y=max(maxv.y,w.y); maxv.z=max(maxv.z,w.z)
center=(minv+maxv)/2; height=maxv.z-minv.z
cam.location=(center.x+height*0.65, center.y-height*1.05, center.z+height*0.1)
direction=center-cam.location
cam.rotation_euler=direction.to_track_quat('-Z','Y').to_euler()
cam.data.lens=55
# world gray
world=bpy.data.worlds.new('World') if not bpy.context.scene.world else bpy.context.scene.world
bpy.context.scene.world=world
world.use_nodes=True
bg=world.node_tree.nodes.get('Background')
if bg:
    bg.inputs['Color'].default_value=(0.55,0.62,0.7,1)
    bg.inputs['Strength'].default_value=0.8
# sun
sun_data=bpy.data.lights.new('Sun','SUN'); sun_data.energy=3.0; sun_data.angle=math.radians(5)
sun=bpy.data.objects.new('Sun',sun_data); scene.collection.objects.link(sun)
sun.rotation_euler=(math.radians(50),0,math.radians(35))
# fill area
area_data=bpy.data.lights.new('Fill','AREA'); area_data.energy=700; area_data.size=8
area=bpy.data.objects.new('Fill',area_data); scene.collection.objects.link(area)
area.location=(height*0.6, height*0.8, height*0.8)
area.rotation_euler=(math.radians(60),0,math.radians(140))
# ground
bpy.ops.mesh.primitive_plane_add(size=height*4, location=(center.x, center.y, minv.z-0.02))
plane=bpy.context.object
mat=bpy.data.materials.new('Ground'); mat.use_nodes=True
bsdf=mat.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Base Color'].default_value=(0.6,0.65,0.7,1)
bsdf.inputs['Roughness'].default_value=0.9
plane.data.materials.append(mat)
# render
scene.render.engine='CYCLES'
scene.cycles.device='CPU'
scene.cycles.samples=24
scene.render.resolution_x=600
scene.render.resolution_y=600
scene.render.resolution_percentage=100
scene.render.film_transparent=False
scene.render.image_settings.file_format='PNG'
scene.render.filepath=out
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
bpy.ops.render.render(write_still=True)
print('RENDERED',out)
