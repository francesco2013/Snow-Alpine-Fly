// Generates .tools/scripts/make_village_kit_lod.py from make_village_kit.py by applying
// LOD-aware patches (LOD=0 full detail with cheaper bevels, LOD=1 no bevels/no small parts,
// LOD=2 main volumes only). Run:  node .tools/scripts/make_village_kit2.mjs
import fs from 'node:fs';
let src = fs.readFileSync('.tools/scripts/make_village_kit.py', 'utf8');
const rep = (old, nw) => {
  if (!src.includes(old)) throw new Error('missing: ' + old.slice(0, 70));
  src = src.replace(old, nw);
};
const cut = (from, to, text) => {
  const a = src.indexOf(from), b = to === null ? src.length : src.indexOf(to);
  if (a < 0 || b < 0 || b < a) throw new Error('cut failed: ' + from);
  src = src.slice(0, a) + text + src.slice(b);
};

rep(`import bpy, math, random
from mathutils import Vector

random.seed(8712)
BASE = '/data/Sentinel Manager/assets/textures'
OUT = '/data/Sentinel Manager/assets/models/buildings/village_kit.glb'
`, `import bpy, math, random, os
from mathutils import Vector

LOD = int(os.environ.get('LOD', '0'))
TAG = os.environ.get('TAG', '')
OUT = os.environ['OUT']
BASE = '/data/Sentinel Manager/assets/textures'
random.seed(8712)

# LOD1 drops trim that is invisible beyond ~80 m; LOD2 keeps only the main volumes.
SKIP1 = {'foundationstone', 'seam', 'rafter', 'doorframe', 'step2', 'lampbracket', 'lampglass', 'lampcap',
         'doorbrace', 'loftbeam', 'hand', 'hand2', 'awningpole', 'shutterbar', 'mullion', 'frame', 'snowsill',
         'flowerbox', 'flowersnow', 'balusters', 'sidebaluster', 'brace', 'bracket', 'balflowerbox',
         'gabletrim', 'gabletrim2', 'rakingboard', 'collartie', 'kingpost', 'gablestud', 'gablebrace',
         'timberpost', 'timberbeam', 'cornerpost', 'shopsill', 'shopframe', 'siderail', 'sidetoprail',
         'sidesnow', 'snowrail', 'snowdeck', 'wingdoor', 'wingfascia', 'loftdoor', 'canopy', 'canopysnow',
         'eavefascia', 'snowlip', 'ridge', 'balconypost'}
KEEP2 = {'foundation', 'groundwall', 'upperwall', 'walls', 'wingfoundation', 'wingwall', 'wingroof', 'wingsnow',
         'roofpanel', 'snowpanel', 'ridgesnow', 'chimney', 'chimneysnow', 'glass', 'shopglass', 'balconydeck',
         'toprail', 'balconypanel', 'centerwing', 'bigdoor', 'door', 'awning', 'awningsnow', 'signboard'}
`);

rep(`def add_box(parts, name, sx, sy, sz, x, y, z, mat, bevel=0.02, rot=(0, 0, 0), uvscale=0.45, smooth=False):
    bpy.ops.mesh.primitive_cube_add`, `def add_box(parts, name, sx, sy, sz, x, y, z, mat, bevel=0.02, rot=(0, 0, 0), uvscale=0.45, smooth=False):
    if LOD >= 2 and name not in KEEP2:
        return None
    if LOD >= 1 and name in SKIP1:
        return None
    bpy.ops.mesh.primitive_cube_add`);

rep(`    if bevel > 0:
        m = o.modifiers.new('bev', 'BEVEL')
        m.width = bevel
        m.segments = 2
        m.limit_method = 'ANGLE'
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=m.name)
    if mat:`, `    # LOD0: one chamfer segment on visible edges (the bevels are 2-9 cm wide), none on
    # hair-thin trim, and a rounder three-segment edge on snow so roof snow reads soft.
    if bevel >= 0.02 and LOD == 0:
        m = o.modifiers.new('bev', 'BEVEL')
        m.width = bevel
        m.segments = 3 if (mat is not None and mat.name == 'Snow' and bevel >= 0.04) else 1
        m.limit_method = 'ANGLE'
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=m.name)
    if mat:`);

rep(`def add_cyl(parts, name, r, depth, x, y, z, mat, rot=(0, 0, 0), verts=12, bevel=0.01):
    bpy.ops.mesh.primitive_cylinder_add`, `def add_cyl(parts, name, r, depth, x, y, z, mat, rot=(0, 0, 0), verts=12, bevel=0.01):
    if LOD >= 1:
        return None
    bpy.ops.mesh.primitive_cylinder_add`);

rep(`def add_cone(parts, name, r, depth, x, y, z, mat, verts=8):
    bpy.ops.mesh.primitive_cone_add`, `def add_cone(parts, name, r, depth, x, y, z, mat, verts=8):
    if LOD >= 1:
        return None
    bpy.ops.mesh.primitive_cone_add`);

rep(`def add_log_walls(b, w, d, top, height):
    courses`, `def add_log_walls(b, w, d, top, height):
    if LOD >= 2:
        return
    courses`);

rep(`def add_text(parts, body, size, x, y, z, mat, extrude=0.025):
    bpy.ops.object.text_add`, `def add_text(parts, body, size, x, y, z, mat, extrude=0.025):
    if LOD >= 1:
        return None
    bpy.ops.object.text_add`);

cut('def add_window(', 'def add_icicles(', `def add_window(parts, face, x, y, z, w=0.92, h=1.22, lit=False, shutters=True, flower=False):
    if face in ('front', 'back'):
        y += -0.25 if y < 0 else 0.25
    else:
        x += -0.25 if x < 0 else 0.25
    g = MAT['glass_lit'] if lit else MAT['glass']
    trim = MAT['white']
    if face in ('front', 'back'):
        add_box(parts, 'glass', w, h, 0.055, x, y, z, g, 0.005, uvscale=1)
        if LOD <= 1:
            add_box(parts, 'sill', w + 0.34, 0.16, 0.20, x, y + (-0.02 if y < 0 else 0.02), z - h / 2 - 0.14, MAT['stone'], 0.015, uvscale=1)
        if LOD >= 1:
            return
        for dx in (-w / 2 - 0.045, w / 2 + 0.045):
            add_box(parts, 'frame', 0.09, h + 0.18, 0.10, x + dx, y, z, trim, 0.008, uvscale=1)
        for dz in (-h / 2 - 0.045, h / 2 + 0.045):
            add_box(parts, 'frame', w + 0.18, 0.09, 0.10, x, y, z + dz, trim, 0.008, uvscale=1)
        add_box(parts, 'snowsill', w + 0.28, 0.10, 0.035, x, y + (-0.02 if y < 0 else 0.02), z - h / 2 - 0.05, MAT['snow'], 0.02, uvscale=1)
        add_box(parts, 'mullion', 0.045, h, 0.065, x, y + 0.035, z, trim, 0.004, uvscale=1)
        add_box(parts, 'mullion', w, 0.045, 0.065, x, y + 0.035, z, trim, 0.004, uvscale=1)
        if shutters:
            for dx in (-w / 2 - 0.30, w / 2 + 0.30):
                add_box(parts, 'shutter', 0.34, h + 0.02, 0.07, x + dx, y + (-0.04 if y < 0 else 0.04), z, MAT['shutter'], 0.01, uvscale=0.8)
                for sz in (-h / 2 + 0.12, 0.0, h / 2 - 0.12):
                    add_box(parts, 'shutterbar', 0.30, 0.035, 0.025, x + dx, y + (-0.09 if y < 0 else 0.09), z + sz, MAT['wood_dark'], 0.004, uvscale=1)
        if flower:
            add_box(parts, 'flowerbox', w + 0.24, 0.30, 0.22, x, y + (-0.16 if y < 0 else 0.16), z - h / 2 - 0.25, MAT['wood_dark'], 0.02, uvscale=1)
            add_box(parts, 'flowersnow', w + 0.2, 0.26, 0.05, x, y + (-0.16 if y < 0 else 0.16), z - h / 2 - 0.14, MAT['snow'], 0.02, uvscale=1)
            for i in range(4):
                fx = x - w * 0.3 + i * w * 0.2
                add_cone(parts, 'flowergreen', 0.10, 0.24, fx, y + (-0.16 if y < 0 else 0.16), z - h / 2 - 0.11, MAT['green'], 6)
                add_cone(parts, 'flowerred', 0.045, 0.10, fx, y + (-0.22 if y < 0 else 0.22), z - h / 2 - 0.03, MAT['red'], 5)
    else:
        add_box(parts, 'glass', 0.055, w, h, x, y, z, g, 0.005, uvscale=1)
        if LOD <= 1:
            add_box(parts, 'sill', 0.20, 0.16, w + 0.34, x + 0.02, y, z - h / 2 - 0.14, MAT['stone'], 0.015, uvscale=1)
        if LOD >= 1:
            return
        for dy in (-w / 2 - 0.045, w / 2 + 0.045):
            add_box(parts, 'frame', 0.10, h + 0.18, 0.09, x, y + dy, z, trim, 0.008, uvscale=1)
        for dz in (-h / 2 - 0.045, h / 2 + 0.045):
            add_box(parts, 'frame', 0.10, 0.09, w + 0.18, x, y, z + dz, trim, 0.008, uvscale=1)
        add_box(parts, 'snowsill', 0.10, 0.10, w + 0.28, x + 0.02, y, z - h / 2 - 0.05, MAT['snow'], 0.02, uvscale=1)
        add_box(parts, 'mullion', 0.065, h, 0.045, x + 0.035, y, z, trim, 0.004, uvscale=1)
        add_box(parts, 'mullion', 0.065, 0.045, w, x + 0.035, y, z, trim, 0.004, uvscale=1)
        if shutters:
            for dy in (-w / 2 - 0.30, w / 2 + 0.30):
                add_box(parts, 'shutter', 0.07, h + 0.02, 0.34, x + 0.04, y + dy, z, MAT['shutter'], 0.01, uvscale=0.8)


`);

cut('def balcony(', 'def add_side_wing(', `def balcony(b, w, d, yfront, z, light_wood=True):
    parts = b.parts
    wood = MAT['wood_light'] if light_wood else MAT['wood_dark']
    depth = 1.35
    youter = yfront - depth
    add_box(parts, 'balconydeck', w * 0.92, depth, 0.16, 0, yfront - depth * 0.5, z, wood, 0.03, uvscale=0.5)
    add_box(parts, 'balconyfascia', w * 0.92, 0.14, 0.30, 0, youter - 0.05, z - 0.14, MAT['wood_dark'], 0.02, uvscale=0.8)
    if LOD == 0:
        for sx in (-1, 1):
            add_box(parts, 'balconypost', 0.14, 0.14, 1.18, sx * w * 0.44, youter + 0.10, z + 0.55, MAT['wood_dark'], 0.012, uvscale=0.8)
        for i in range(1, 8):
            px = -w * 0.44 + i * (w * 0.88 / 8)
            add_box(parts, 'balusters', 0.075, 0.075, 0.95, px, youter + 0.10, z + 0.47, wood, 0.006, uvscale=1)
    add_box(parts, 'toprail', w * 0.92, 0.16, 0.12, 0, youter + 0.10, z + 0.98, MAT['wood_dark'], 0.02, uvscale=0.7)
    if LOD >= 2:
        # one solid panel stands in for the balustrade so the silhouette and shadow survive
        add_box(parts, 'balconypanel', w * 0.90, 0.08, 0.95, 0, youter + 0.10, z + 0.50, wood, 0.0, uvscale=0.5)
        return
    add_box(parts, 'snowrail', w * 0.90, 0.12, 0.04, 0, youter + 0.10, z + 1.06, MAT['snow'], 0.02, uvscale=1)
    for sx in (-1, 1):
        add_box(parts, 'siderail', 0.13, 0.13, 0.98, sx * w * 0.45, youter + depth * 0.5, z + 0.50, MAT['wood_dark'], 0.01, uvscale=0.9)
        add_box(parts, 'sidetoprail', 0.14, depth * 0.92, 0.12, sx * w * 0.45, youter + depth * 0.5, z + 0.98, MAT['wood_dark'], 0.02, uvscale=0.8)
        add_box(parts, 'sidesnow', 0.10, depth * 0.9, 0.04, sx * w * 0.45, youter + depth * 0.5, z + 1.06, MAT['snow'], 0.02, uvscale=1)
        if LOD == 0:
            for i in range(1, 4):
                add_box(parts, 'sidebaluster', 0.075, 0.075, 0.86, sx * w * 0.45, youter + 0.12 + i * depth * 0.22, z + 0.44, wood, 0.006, uvscale=1)
    if LOD == 0:
        for i in range(4):
            px = -w * 0.36 + i * (w * 0.72 / 3)
            add_box(parts, 'brace', 0.10, 0.10, 0.08, px, youter + 0.18, z - 0.08, MAT['wood_dark'], 0.005, uvscale=1)
            add_box(parts, 'bracket', 0.12, 0.78, 0.12, px, youter + 0.48, z - 0.22, MAT['wood_dark'], 0.005, rot=(0.55, 0, 0), uvscale=1)
    add_box(parts, 'snowdeck', w * 0.9, 0.18, 0.04, 0, youter - 0.02, z + 0.06, MAT['snow'], 0.02, uvscale=1)
    if LOD == 0:
        for i in range(3):
            px = -w * 0.28 + i * w * 0.28
            add_box(parts, 'balflowerbox', 0.9, 0.30, 0.24, px, youter - 0.02, z + 0.18, MAT['wood_dark'], 0.02, uvscale=1)
            for j in range(3):
                add_cone(parts, 'balflower', 0.08, 0.20, px - 0.22 + j * 0.22, youter - 0.02, z + 0.30, MAT['green'], 5)
                add_cone(parts, 'balflowerred', 0.035, 0.08, px - 0.22 + j * 0.22, youter - 0.14, z + 0.36, MAT['red'], 4)


`);

cut('def build_roof(', 'def build_chimney(', `def build_roof(b, w, d, eave, rise, over=0.75, thick=0.16):
    pitch = math.atan2(rise, w / 2 + over)
    slope = math.hypot(w / 2 + over, rise)
    dep = d + over * 2
    for side in (-1, 1):
        cx = side * (w / 4 + over / 2)
        cz = eave + rise / 2
        add_box(b.parts, 'roofpanel', slope, dep, thick, cx, 0, cz, MAT['roof'], 0.03, rot=(0, side * pitch, 0), uvscale=0.55)
        # deep, rounded snow blanket with a lip that curls over the eave
        add_box(b.parts, 'snowpanel', slope * 0.985, dep * 0.995, 0.27, cx, 0, cz + 0.185, MAT['snow'], 0.11, rot=(0, side * pitch, 0), uvscale=0.5, smooth=True)
        if LOD <= 1:
            add_box(b.parts, 'eavefascia', 0.18, dep, 0.32, side * (w / 2 + over), 0, eave, MAT['wood_dark'], 0.02, uvscale=0.8)
            add_box(b.parts, 'snowlip', 0.30, dep * 1.01, 0.20, side * (w / 2 + over), 0, eave + 0.07, MAT['snow'], 0.08, uvscale=0.8, smooth=True)
    if LOD <= 1:
        add_box(b.parts, 'ridge', 0.22, d + over * 2 + 0.2, 0.20, 0, 0, eave + rise + 0.03, MAT['wood_dark'], 0.03, uvscale=1)
    add_box(b.parts, 'ridgesnow', 0.34, d + over * 2 + 0.1, 0.16, 0, 0, eave + rise + 0.16, MAT['snow'], 0.07, uvscale=1, smooth=True)
    for side in (-1, 1):
        yy = side * (d / 2)
        tr = 0.18
        verts = [(-w / 2, yy, eave), (w / 2, yy, eave), (0, yy, eave + rise),
                 (-w / 2, yy + side * tr, eave), (w / 2, yy + side * tr, eave), (0, yy + side * tr, eave + rise)]
        faces = [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
        me = bpy.data.meshes.new('gablemesh')
        me.from_pydata(verts, [], faces)
        me.update()
        o = bpy.data.objects.new('gable', me)
        scene.collection.objects.link(o)
        o.data.materials.append(MAT['wood_light'])
        uv_box(o, 0.45)
        b.parts.append(o)
        if LOD >= 1:
            continue
        add_box(b.parts, 'gabletrim', w + 0.1, 0.10, 0.20, 0, yy + side * tr * .5, eave, MAT['wood_dark'], 0.02, uvscale=1)
        add_box(b.parts, 'gabletrim2', 0.16, 0.10, rise * 0.95, 0, yy + side * tr * .5, eave + rise * 0.55, MAT['wood_dark'], 0.02, uvscale=1)
        for sx in (-1, 1):
            add_box(b.parts, 'rakingboard', slope, 0.10, 0.13, sx * (w / 4), yy + side * tr * .6, eave + rise / 2, MAT['wood_dark'], 0.01, rot=(0, sx * pitch, 0), uvscale=1)
        add_box(b.parts, 'collartie', w * 0.55, 0.12, 0.14, 0, yy + side * tr * .6, eave + rise * 0.42, MAT['wood_dark'], 0.01, uvscale=1)
        add_box(b.parts, 'kingpost', 0.13, 0.13, rise * 0.40, 0, yy + side * tr * .6, eave + rise * 0.28, MAT['wood_dark'], 0.01, uvscale=1)
        for fx in (-0.28, 0.0, 0.28):
            fxw = 0.14 if fx == 0.0 else 0.12
            topz = eave + rise * (1.0 - abs(fx))
            add_box(b.parts, 'gablestud', fxw, 0.10, max(0.25, topz - eave), fx * w, yy + side * tr * .7, (eave + topz) / 2, MAT['wood_dark'], 0.01, uvscale=1)
        for fx in (-1, 1):
            blen = math.hypot(w * 0.26, rise * 0.46)
            add_box(b.parts, 'gablebrace', blen, 0.10, 0.11, fx * w * 0.24, yy + side * tr * .7, eave + rise * 0.47, MAT['wood_dark'], 0.01, rot=(0, fx * math.atan2(rise * 0.46, w * 0.26), 0), uvscale=1)


`);

rep(`            j.name = f'{self.name}__{mat}'
            j.data.name = f'{self.name}__{mat}_mesh'`, `            j.name = f'{self.name}__{mat}{TAG}'
            j.data.name = f'{self.name}__{mat}{TAG}_mesh'`);
rep(`    rnd = random.Random(abs(hash(b.name)) % 10000)`, `    rnd = random.Random(sum(ord(c) for c in b.name))`);
rep(`def build_chalet(name, offset, large=False, plaster_upper=False, wing=False):
    b = Building(name, offset)
`, `def build_chalet(name, offset, large=False, plaster_upper=False, wing=False):
    random.seed(8712 + int(offset))
    b = Building(name, offset)
`);
rep(`def build_shop(name, offset):
    b = Building(name, offset)
`, `def build_shop(name, offset):
    random.seed(8712 + int(offset))
    b = Building(name, offset)
`);
rep(`def build_barn(name, offset):
    b = Building(name, offset)
`, `def build_barn(name, offset):
    random.seed(8712 + int(offset))
    b = Building(name, offset)
`);
rep(`def build_townhall(name, offset):
    b = Building(name, offset)
`, `def build_townhall(name, offset):
    random.seed(8712 + int(offset))
    b = Building(name, offset)
`);

cut('for image in bpy.data.images:', null, `if LOD == 0:
    for image in bpy.data.images:
        if image.source == 'FILE' and image.filepath:
            image.pack()
bpy.ops.object.select_all(action='SELECT')
bpy.context.view_layer.objects.active = [o for o in bpy.data.objects if o.type == 'MESH'][0]
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True,
                          export_image_format='AUTO', export_texcoords=True, export_normals=True,
                          export_materials='EXPORT' if LOD == 0 else 'NONE', export_yup=True,
                          export_vertex_color='ACTIVE')
print('KIT_EXPORTED', OUT, 'LOD', LOD, 'objects', len([o for o in bpy.data.objects if o.type == 'MESH']))
`);
fs.writeFileSync('.tools/scripts/make_village_kit_lod.py', src);
console.log('wrote make_village_kit_lod.py', src.length);
