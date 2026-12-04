import bpy, math, random, os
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

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def img(path):
    return bpy.data.images.load(path)


def tex_node(nt, path, noncolor=False):
    n = nt.nodes.new('ShaderNodeTexImage')
    n.image = img(path)
    if noncolor:
        n.image.colorspace_settings.name = 'Non-Color'
    return n


def pbr(name, folder, ident, nstr=0.8):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    out.location = (520, 0)
    bs = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bs.location = (220, 0)
    nt.links.new(bs.outputs['BSDF'], out.inputs['Surface'])
    root = f'{BASE}/{folder}/{ident}'
    d = tex_node(nt, f'{root}/{ident}_diffuse_1k.jpg')
    no = tex_node(nt, f'{root}/{ident}_normal_1k.jpg', True)
    r = tex_node(nt, f'{root}/{ident}_roughness_1k.jpg', True)
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = nstr
    nt.links.new(no.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bs.inputs['Normal'])
    nt.links.new(d.outputs['Color'], bs.inputs['Base Color'])
    nt.links.new(r.outputs['Color'], bs.inputs['Roughness'])
    bs.inputs['Metallic'].default_value = 0.0
    return m


def simple(name, color, rough=0.6, metal=0.0, emit=None, estr=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = estr
    return m


MAT = {
    'stone': pbr('Stone', 'rock', 'rock_face', 1.0),
    'plaster': pbr('Plaster', 'plaster', 'white_stucco_02', 0.55),
    'wood_dark': pbr('DarkWood', 'wood', 'dark_paneled_wood', 0.8),
    'wood_light': pbr('WeatheredWood', 'wood', 'weathered_plank_siding', 0.9),
    'roof': pbr('RoofPlanks', 'wood', 'roof_planks', 0.8),
    'shutter': simple('ShuttersPainted', (0.055, 0.13, 0.075), 0.68),
    'shutter_wood': pbr('Shutters', 'wood', 'wood_shutter', 0.7),
    'snow': pbr('Snow', 'snow', 'snow_01', 0.35),
    'glass': simple('WindowGlass', (0.035, 0.07, 0.09), 0.09, 0.15),
    'glass_lit': simple('WindowGlassLit', (0.12, 0.07, 0.035), 0.24, 0.0, (1.0, 0.55, 0.22), 1.6),
    'iron': simple('Iron', (0.035, 0.04, 0.045), 0.32, 0.82),
    'white': simple('PaintedWhite', (0.78, 0.78, 0.75), 0.52),
    'fabric_red': simple('AwningRed', (0.42, 0.06, 0.04), 0.72),
    'fabric_cream': simple('AwningCream', (0.82, 0.76, 0.62), 0.72),
    'green': simple('FoliageGreen', (0.045, 0.12, 0.055), 0.82),
    'red': simple('FlowerRed', (0.38, 0.025, 0.035), 0.65),
    'ice': simple('Ice', (0.62, 0.82, 0.94), 0.12, 0.0, (0.3, 0.45, 0.55), 0.2),
    'sign': simple('SignGreen', (0.025, 0.12, 0.08), 0.45, 0.1),
    'gold': simple('SignGold', (0.55, 0.42, 0.16), 0.3, 0.75),
    'black': simple('BlackPaint', (0.018, 0.018, 0.02), 0.5, 0.2),
}


def uv_box(obj, scale=0.45):
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    uv = me.uv_layers[0]
    for p in me.polygons:
        nx, ny, nz = p.normal
        ax, ay, az = abs(nx), abs(ny), abs(nz)
        for li in p.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            if ax >= ay and ax >= az:
                u, vv = v.y, v.z
            elif ay >= ax and ay >= az:
                u, vv = v.x, v.z
            else:
                u, vv = v.x, v.y
            uv.data[li].uv = (u * scale + 0.5, vv * scale + 0.5)


def add_box(parts, name, sx, sy, sz, x, y, z, mat, bevel=0.02, rot=(0, 0, 0), uvscale=0.45, smooth=False):
    if LOD >= 2 and name not in KEEP2:
        return None
    if LOD >= 1 and name in SKIP1:
        return None
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(x, y, z), rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    # LOD0: one chamfer segment on visible edges (the bevels are 2-9 cm wide), none on
    # hair-thin trim, and a rounder three-segment edge on snow so roof snow reads soft.
    if bevel >= 0.02 and LOD == 0:
        m = o.modifiers.new('bev', 'BEVEL')
        m.width = bevel
        m.segments = 3 if (mat is not None and mat.name == 'Snow' and bevel >= 0.04) else 1
        m.limit_method = 'ANGLE'
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=m.name)
    if mat:
        o.data.materials.append(mat)
        uv_box(o, uvscale)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    parts.append(o)
    return o


def add_cyl(parts, name, r, depth, x, y, z, mat, rot=(0, 0, 0), verts=12, bevel=0.01):
    if LOD >= 1:
        return None
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=(x, y, z), rotation=rot)
    o = bpy.context.object
    o.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        m = o.modifiers.new('bev', 'BEVEL')
        m.width = bevel
        m.segments = 2
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=m.name)
    o.data.materials.append(mat)
    uv_box(o, 0.35)
    parts.append(o)
    return o


def add_cone(parts, name, r, depth, x, y, z, mat, verts=8):
    if LOD >= 1:
        return None
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=0.0, depth=depth, location=(x, y, z))
    o = bpy.context.object
    o.name = name
    o.data.materials.append(mat)
    parts.append(o)
    return o


def add_log_walls(b, w, d, top, height):
    if LOD >= 2:
        return
    courses = max(5, int(height / 0.28))
    for i in range(courses):
        z = top + 0.17 + i * ((height - 0.30) / max(1, courses - 1))
        m = MAT['wood_dark'] if i % 2 == 0 else MAT['wood_light']
        add_box(b.parts, 'logfront', w + 0.32, 0.22, 0.20, 0, -d / 2 - 0.11, z, m, 0.055, uvscale=0.75)
        add_box(b.parts, 'logback', w + 0.32, 0.22, 0.20, 0, d / 2 + 0.11, z, m, 0.055, uvscale=0.75)
        add_box(b.parts, 'logside', 0.22, d + 0.32, 0.20, -w / 2 - 0.11, 0, z, m, 0.055, uvscale=0.75)
        add_box(b.parts, 'logside', 0.22, d + 0.32, 0.20, w / 2 + 0.11, 0, z, m, 0.055, uvscale=0.75)
        for sx in (-1, 1):
            for sy in (-1, 1):
                add_box(b.parts, 'logend', 0.34, 0.36, 0.22, sx * (w / 2 + 0.14), sy * (d / 2 + 0.14), z, MAT['wood_dark'], 0.03, uvscale=0.8)

def add_text(parts, body, size, x, y, z, mat, extrude=0.025):
    if LOD >= 1:
        return None
    bpy.ops.object.text_add(location=(x, y, z), rotation=(math.pi / 2, 0, 0))
    o = bpy.context.object
    o.data.body = body
    o.data.size = size
    o.data.extrude = extrude
    o.data.align_x = 'CENTER'
    o.data.align_y = 'CENTER'
    bpy.ops.object.convert(target='MESH')
    o = bpy.context.object
    o.data.materials.append(mat)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    parts.append(o)


def add_window(parts, face, x, y, z, w=0.92, h=1.22, lit=False, shutters=True, flower=False):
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


def add_icicles(parts, x0, x1, y0, y1, z, count, seed=0):
    rnd = random.Random(seed)
    for i in range(count):
        x = rnd.uniform(x0, x1)
        y = rnd.uniform(y0, y1)
        L = rnd.uniform(0.15, 0.55)
        r = rnd.uniform(0.015, 0.045)
        add_cone(parts, 'icicle', r, L, x, y, z - L / 2, MAT['ice'], 6)


def balcony(b, w, d, yfront, z, light_wood=True):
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


def add_side_wing(b, w, d, base, ground, plaster=False):
    ww = 4.1; wd = d * 0.62; wh = base + 2.35
    wx = w / 2 + ww / 2 - 0.25
    add_box(b.parts, 'wingfoundation', ww + 0.2, wd + 0.2, 0.65, wx, 0, 0.325, MAT['stone'], 0.03, uvscale=0.7)
    add_box(b.parts, 'wingwall', ww, wd, 2.3, wx, 0, 0.65 + 1.15, MAT['plaster'] if plaster else MAT['wood_light'], 0.02, uvscale=0.45)
    add_box(b.parts, 'wingdoor', 0.95, 0.08, 1.9, wx, -wd / 2 - 0.10, 0.65 + 0.95, MAT['wood_dark'], 0.01, uvscale=0.7)
    add_window(b.parts, 'front', wx + 1.25, -wd / 2 - 0.01, 0.65 + 1.35, w=0.75, h=0.95, lit=False, flower=True)
    eave = 0.65 + 2.43
    rise = 1.15
    ang = math.atan2(rise, ww / 2 + 0.55)
    slope = math.hypot(ww / 2 + 0.55, rise)
    add_box(b.parts, 'wingroof', slope, wd + 1.1, 0.14, wx, 0, eave + rise / 2, MAT['roof'], 0.025, rot=(0, -ang, 0), uvscale=0.5)
    add_box(b.parts, 'wingsnow', slope * 0.98, wd + 1.05, 0.16, wx, 0, eave + rise / 2 + 0.14, MAT['snow'], 0.07, rot=(0, -ang, 0), uvscale=0.6, smooth=True)
    add_box(b.parts, 'wingfascia', 0.16, wd + 1.1, 0.24, wx + ww / 2 + 0.52, 0, eave - 0.02, MAT['wood_dark'], 0.01, uvscale=0.8)
    add_icicles(b.parts, wx - ww / 2, wx + ww / 2, -wd / 2, wd / 2, eave - 0.04, 8, seed=9)

class Building:
    def __init__(self, name, offset):
        self.name = name
        self.offset = offset
        self.parts = []

    def finish(self):
        groups = {}
        for o in self.parts:
            if o.name not in bpy.data.objects:
                continue
            bpy.ops.object.select_all(action='DESELECT')
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            mat = o.data.materials[0].name if o.data.materials else 'none'
            groups.setdefault(mat, []).append(o)
        for mat, objs in groups.items():
            objs = [o for o in objs if o.name in bpy.data.objects]
            if not objs:
                continue
            bpy.ops.object.select_all(action='DESELECT')
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            if len(objs) > 1:
                bpy.ops.object.join()
            j = bpy.context.object
            j.name = f'{self.name}__{mat}{TAG}'
            j.data.name = f'{self.name}__{mat}{TAG}_mesh'
            j.location.x = self.offset
        self.parts = []


def build_base(b, w, d, base=0.75, ground=2.7):
    add_box(b.parts, 'foundation', w + 0.28, d + 0.28, base, 0, 0, base / 2, MAT['stone'], 0.035, uvscale=0.65)
    add_box(b.parts, 'groundwall', w, d, ground, 0, 0, base + ground / 2, MAT['plaster'], 0.025, uvscale=0.40)
    rnd = random.Random(sum(ord(c) for c in b.name))
    for i in range(8):
        sx = rnd.choice([-1, 1])
        sy = rnd.uniform(-d * .4, d * .4)
        add_box(b.parts, 'foundationstone', 0.35, 0.22, 0.18, sx * (w / 2 + 0.12), sy, base * 0.6, MAT['stone'], 0.02, uvscale=1.1)
    return base + ground


def build_roof(b, w, d, eave, rise, over=0.75, thick=0.16):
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


def build_chimney(b, x, y, z, stone=True):
    add_box(b.parts, 'chimney', 0.62, 0.62, 2.2, x, y, z, MAT['stone'] if stone else MAT['plaster'], 0.03, uvscale=0.7)
    add_box(b.parts, 'chimneycap', 0.82, 0.82, 0.16, x, y, z + 1.15, MAT['stone'], 0.03, uvscale=0.8)
    add_box(b.parts, 'chimneysnow', 0.84, 0.84, 0.10, x, y, z + 1.26, MAT['snow'], 0.045, uvscale=1, smooth=True)


def build_chalet(name, offset, large=False, plaster_upper=False, wing=False):
    random.seed(8712 + int(offset))
    b = Building(name, offset)
    w = 10.4 if large else 8.6
    d = 11.2 if large else 9.4
    floors = 3 if large else 2
    base = 0.85
    ground = 2.75
    upper = 2.55
    top = build_base(b, w, d, base, ground)
    for f in range(floors - 1):
        add_box(b.parts, 'upperwall', w + 0.12, d + 0.12, upper, 0, 0, top + upper / 2, MAT['plaster'] if plaster_upper else MAT['wood_light'], 0.025, uvscale=0.44)
        if not plaster_upper:
            add_log_walls(b, w, d, top, upper)
        if plaster_upper:
            for sx in (-1, 1):
                add_box(b.parts, 'timberpost', 0.18, 0.14, upper + 0.06, sx * (w / 2 + 0.02), -d / 2 - 0.04, top + upper / 2, MAT['wood_dark'], 0.012, uvscale=0.8)
            add_box(b.parts, 'timberbeam', w + 0.2, 0.15, 0.16, 0, -d / 2 - 0.03, top + upper * 0.52, MAT['wood_dark'], 0.01, uvscale=0.8)
            add_box(b.parts, 'timberbeam', w + 0.2, 0.15, 0.16, 0, -d / 2 - 0.03, top + 0.1, MAT['wood_dark'], 0.01, uvscale=0.8)
        for sx in (-1, 1):
            add_box(b.parts, 'cornerpost', 0.16, 0.16, upper + 0.1, sx * (w / 2 + 0.04), -d / 2 - 0.02, top + upper / 2, MAT['wood_dark'], 0.012, uvscale=0.8)
        for sz in (0.15, 0.55, 0.95):
            add_box(b.parts, 'seam', w + 0.20, 0.055, 0.045, 0, -d / 2 - 0.06, top + sz, MAT['wood_light'], 0.006, uvscale=1)
        top += upper
        balcony(b, w, d, -d / 2 - 0.06, top - 0.12)
    build_roof(b, w, d, top, 4.0 if large else 3.6, over=0.95)
    add_window(b.parts, 'front', 0, -d / 2 - 0.08, top + (2.05 if large else 1.65), w=0.82, h=1.0, lit=True, shutters=False)
    for sx in (-1, 1):
        for yy in (-d / 3, 0, d / 3):
            add_box(b.parts, 'rafter', 0.95, 0.14, 0.14, sx * (w / 2 + 0.42), yy, top - 0.10, MAT['wood_dark'], 0.01, rot=(0, sx * 0.35, 0), uvscale=1)
    cols = 3 if not large else 4
    for f in range(floors):
        z = base + 1.45 + f * upper
        for c in range(cols):
            x = (c - (cols - 1) / 2) * w * 0.62 / max(1, cols - 1) if cols > 1 else 0
            if f == 0 and abs(x) < 0.8:
                continue
            add_window(b.parts, 'front', x, -d / 2 - 0.01, z, lit=random.random() < 0.22, flower=(f == 0))
    for f in range(floors):
        z = base + 1.45 + f * upper
        for x in (-w * 0.27, w * 0.27):
            add_window(b.parts, 'side', -w / 2 - 0.01, x, z, lit=random.random() < 0.12)
            add_window(b.parts, 'side', w / 2 + 0.01, -x, z, lit=random.random() < 0.12)
        for x in (-w * 0.24, w * 0.24):
            add_window(b.parts, 'back', x, d / 2 + 0.01, z, lit=random.random() < 0.1, shutters=False)
    add_box(b.parts, 'door', 1.18, 0.10, 2.25, 0, -d / 2 - 0.10, base + 1.12, MAT['wood_dark'], 0.015, uvscale=0.7)
    add_box(b.parts, 'doorframe', 0.14, 0.14, 2.5, -0.68, -d / 2 - 0.08, base + 1.25, MAT['wood_light'], 0.01, uvscale=1)
    add_box(b.parts, 'doorframe', 0.14, 0.14, 2.5, 0.68, -d / 2 - 0.08, base + 1.25, MAT['wood_light'], 0.01, uvscale=1)
    add_box(b.parts, 'doorframe', 1.5, 0.14, 0.16, 0, -d / 2 - 0.08, base + 2.45, MAT['wood_light'], 0.01, uvscale=1)
    add_box(b.parts, 'step', 1.7, 0.65, 0.18, 0, -d / 2 - 0.40, base - 0.02, MAT['stone'], 0.03, uvscale=0.8)
    add_box(b.parts, 'step2', 1.9, 0.95, 0.16, 0, -d / 2 - 0.62, base - 0.18, MAT['stone'], 0.03, uvscale=0.8)
    add_box(b.parts, 'canopysnow', 1.9, 1.1, 0.14, 0, -d / 2 - 0.55, base + 2.72, MAT['snow'], 0.04, uvscale=1, smooth=True)
    add_box(b.parts, 'canopy', 1.9, 1.1, 0.08, 0, -d / 2 - 0.55, base + 2.63, MAT['wood_dark'], 0.01, uvscale=0.8)
    if large:
        add_box(b.parts, 'signboard', 3.0, 0.12, 0.55, 0, -d / 2 - 0.08, base + 2.85, MAT['sign'], 0.03, uvscale=1)
        add_text(b.parts, 'HOTEL ALPENROSE', 0.22, 0, -d / 2 - 0.17, base + 2.85, MAT['gold'])
    for sx in (-1.55, 1.55):
        add_box(b.parts, 'lampbracket', 0.16, 0.12, 0.08, sx, -d / 2 - 0.14, base + 2.3, MAT['iron'], 0.008, uvscale=1)
        add_box(b.parts, 'lampglass', 0.22, 0.20, 0.32, sx, -d / 2 - 0.28, base + 2.15, MAT['glass_lit'], 0.02, uvscale=1)
        add_box(b.parts, 'lampcap', 0.28, 0.26, 0.08, sx, -d / 2 - 0.28, base + 2.35, MAT['iron'], 0.01, uvscale=1)
    if wing:
        add_side_wing(b, w, d, base, ground, plaster_upper)
    build_chimney(b, w * 0.24, d * 0.18, top + 1.0)
    add_icicles(b.parts, -w / 2 - 0.35, w / 2 + 0.35, -d / 2 - 0.2, d / 2 + 0.2, top - 0.1, 18 if not large else 26, seed=1)
    b.finish()


def build_shop(name, offset):
    random.seed(8712 + int(offset))
    b = Building(name, offset)
    w = 9.2
    d = 9.0
    base = 0.55
    ground = 3.2
    upper = 2.6
    top = build_base(b, w, d, base, ground)
    add_box(b.parts, 'upperwall', w + 0.1, d + 0.1, upper, 0, 0, top + upper / 2, MAT['wood_light'], 0.025, uvscale=0.45)
    add_log_walls(b, w, d, top, upper)
    top += upper
    balcony(b, w, d, -d / 2 - 0.06, top - 0.12)
    build_roof(b, w, d, top, 3.3, over=0.9)
    for x in (-w * 0.27, w * 0.27):
        add_box(b.parts, 'shopglass', w * 0.34, 0.07, 2.15, x, -d / 2 - 0.05, base + 1.25, MAT['glass_lit'], 0.005, uvscale=1)
        for dx in (-w * 0.17, w * 0.17):
            add_box(b.parts, 'shopframe', 0.10, 0.16, 2.25, x + dx, -d / 2 - 0.10, base + 1.25, MAT['wood_dark'], 0.01, uvscale=1)
        add_box(b.parts, 'shopsill', w * 0.37, 0.25, 0.15, x, -d / 2 - 0.05, base + 0.18, MAT['stone'], 0.02, uvscale=0.8)
    add_box(b.parts, 'door', 1.25, 0.10, 2.2, 0, -d / 2 - 0.12, base + 1.1, MAT['wood_dark'], 0.01, uvscale=0.7)
    for i in range(7):
        add_box(b.parts, 'awning', w * 0.13, 1.15, 0.06, -w * 0.39 + i * w * 0.13, -d / 2 - 0.80, base + 2.50, MAT['fabric_red'] if i % 2 == 0 else MAT['fabric_cream'], 0.01, rot=(0.22, 0, 0), uvscale=1)
    add_box(b.parts, 'awningsnow', w * 0.92, 1.10, 0.05, 0, -d / 2 - 0.80, base + 2.58, MAT['snow'], 0.02, rot=(0.22, 0, 0), uvscale=1)
    for sx in (-1, 1):
        add_box(b.parts, 'awningpole', 0.08, 0.08, 2.1, sx * w * 0.42, -d / 2 - 1.30, base + 1.05, MAT['iron'], 0.005, uvscale=1)
    add_box(b.parts, 'signboard', 3.2, 0.12, 0.55, 0, -d / 2 - 0.10, base + 3.05, MAT['sign'], 0.03, uvscale=1)
    add_text(b.parts, 'ALPEN MARKT', 0.27, 0, -d / 2 - 0.20, base + 3.05, MAT['gold'])
    for x in (-w * 0.26, 0, w * 0.26):
        add_window(b.parts, 'front', x, -d / 2 - 0.01, base + ground + 1.15, lit=random.random() < 0.4)
    for x in (-w * 0.24, w * 0.24):
        add_window(b.parts, 'side', -w / 2 - 0.01, x, base + ground + 1.15)
        add_window(b.parts, 'side', w / 2 + 0.01, -x, base + ground + 1.15)
    build_chimney(b, w * 0.24, d * 0.18, top + 1.0)
    add_icicles(b.parts, -w / 2 - 0.3, w / 2 + 0.3, -d / 2, d / 2, top - 0.1, 14, seed=2)
    b.finish()


def build_barn(name, offset):
    random.seed(8712 + int(offset))
    b = Building(name, offset)
    w = 10.5
    d = 14.0
    base = 0.5
    ground = 3.5
    add_box(b.parts, 'foundation', w + 0.2, d + 0.2, base, 0, 0, base / 2, MAT['stone'], 0.03, uvscale=0.65)
    add_box(b.parts, 'walls', w, d, ground, 0, 0, base + ground / 2, MAT['wood_dark'], 0.03, uvscale=0.42)
    add_log_walls(b, w, d, base, ground)
    top = base + ground
    build_roof(b, w, d, top, 4.2, over=1.0)
    add_box(b.parts, 'bigdoor', 4.6, d * 0.01, 3.1, 0, -d / 2 - 0.32, base + 1.58, MAT['wood_light'], 0.02, uvscale=0.5)
    for sx in (-1.6, 1.6):
        add_box(b.parts, 'doorbrace', 0.16, 0.12, 3.1, sx, -d / 2 - 0.40, base + 1.58, MAT['wood_dark'], 0.01, rot=(0, 0, 0.5), uvscale=1)
    add_box(b.parts, 'loftdoor', 1.4, 0.08, 1.2, 0, -d / 2 - 0.32, base + 3.0, MAT['wood_light'], 0.01, uvscale=0.7)
    add_box(b.parts, 'loftbeam', 3.0, 0.14, 0.14, 0, -d / 2 - 0.36, base + 3.65, MAT['wood_dark'], 0.01, uvscale=1)
    for x in (-w * 0.4, w * 0.4):
        add_window(b.parts, 'side', -w / 2 - 0.01, x, base + 1.6, shutters=False)
        add_window(b.parts, 'side', w / 2 + 0.01, -x, base + 1.6, shutters=False)
        add_window(b.parts, 'back', x, d / 2 + 0.01, base + 1.6, shutters=False)
    build_chimney(b, w * 0.28, d * 0.1, top + 1.1, stone=False)
    add_icicles(b.parts, -w / 2 - 0.3, w / 2 + 0.3, -d / 2, d / 2, top - 0.1, 16, seed=3)
    b.finish()


def build_townhall(name, offset):
    random.seed(8712 + int(offset))
    b = Building(name, offset)
    w = 12.0
    d = 10.0
    base = 0.9
    ground = 3.0
    upper = 2.8
    top = build_base(b, w, d, base, ground)
    add_box(b.parts, 'upperwall', w + 0.14, d + 0.14, upper, 0, 0, top + upper / 2, MAT['plaster'], 0.025, uvscale=0.38)
    top += upper
    add_box(b.parts, 'centerwing', 4.2, 0.8, top, 0, -d / 2 - 0.4, top / 2, MAT['plaster'], 0.02, uvscale=0.4)
    balcony(b, w, d, -d / 2 - 0.06, top - 0.12, light_wood=False)
    build_roof(b, w, d, top, 4.0, over=0.95)
    add_cyl(b.parts, 'clockrim', 0.52, 0.12, 0, -d / 2 - 0.16, top - 0.65, MAT['gold'], rot=(math.pi / 2, 0, 0), verts=24)
    add_cyl(b.parts, 'clockface', 0.44, 0.14, 0, -d / 2 - 0.22, top - 0.65, MAT['white'], rot=(math.pi / 2, 0, 0), verts=24)
    add_box(b.parts, 'hand', 0.05, 0.10, 0.34, 0, -d / 2 - 0.30, top - 0.60, MAT['black'], 0.005)
    add_box(b.parts, 'hand2', 0.28, 0.10, 0.05, 0.12, -d / 2 - 0.31, top - 0.65, MAT['black'], 0.005)
    add_box(b.parts, 'door', 1.5, 0.12, 2.4, 0, -d / 2 - 0.15, base + 1.2, MAT['wood_dark'], 0.02, uvscale=0.6)
    add_box(b.parts, 'doorframe', 0.16, 0.16, 2.7, -0.85, -d / 2 - 0.10, base + 1.35, MAT['stone'], 0.01, uvscale=1)
    add_box(b.parts, 'doorframe', 0.16, 0.16, 2.7, 0.85, -d / 2 - 0.10, base + 1.35, MAT['stone'], 0.01, uvscale=1)
    for f in range(2):
        z = base + 1.4 + f * 2.6
        for x in (-w * 0.32, -w * 0.12, w * 0.12, w * 0.32):
            if f == 0 and abs(x) < 0.9:
                continue
            add_window(b.parts, 'front', x, -d / 2 - 0.01, z, lit=(f == 0 and x < 0), flower=False)
    add_box(b.parts, 'signboard', 4.2, 0.12, 0.55, 0, -d / 2 - 0.12, base + 2.8, MAT['sign'], 0.03, uvscale=1)
    add_text(b.parts, 'GEMEINDE', 0.3, 0, -d / 2 - 0.22, base + 2.8, MAT['gold'])
    build_chimney(b, w * 0.24, d * 0.18, top + 1.0)
    add_icicles(b.parts, -w / 2 - 0.3, w / 2 + 0.3, -d / 2, d / 2, top - 0.1, 20, seed=4)
    b.finish()


build_chalet('chalet', 0, False)
build_chalet('chalet_large', 22, True)
build_shop('shop', 44)
build_barn('barn', 66)
build_townhall('townhall', 88)
build_chalet('chalet_plaster', 112, False, True)
build_chalet('chalet_wing', 134, False, False, True)

if LOD == 0:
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
