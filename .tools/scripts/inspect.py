import bpy, os, json, sys
path = os.environ.get('ASSET_PATH','')
kind = os.environ.get('ASSET_KIND','blend')
if kind == 'glb':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
else:
    bpy.ops.wm.open_mainfile(filepath=path)

out = {'path': path, 'kind': kind, 'objects': [], 'materials': [], 'images': [], 'collections': []}
for col in bpy.data.collections:
    out['collections'].append({'name': col.name, 'objects': [o.name for o in col.objects]})
for img in bpy.data.images:
    try:
        out['images'].append({'name': img.name, 'size': list(img.size), 'source': img.source, 'packed': bool(img.packed_file), 'filepath': img.filepath})
    except Exception as e:
        pass
for mat in bpy.data.materials:
    try:
        out['materials'].append({'name': mat.name, 'use_nodes': mat.use_nodes, 'blend_method': getattr(mat,'blend_method',None)})
    except Exception as e:
        pass
for o in bpy.data.objects:
    rec = {'name': o.name, 'type': o.type, 'parent': o.parent.name if o.parent else None, 'hide_render': o.hide_render, 'hide_viewport': o.hide_viewport, 'dimensions': [round(v,3) for v in o.dimensions], 'location': [round(v,3) for v in o.location]}
    if o.type == 'MESH':
        rec['verts'] = len(o.data.vertices)
        rec['polys'] = len(o.data.polygons)
        rec['tris'] = sum(len(p.vertices)-2 for p in o.data.polygons)
        rec['materials'] = [m.name if m else None for m in o.data.materials]
        rec['uv_layers'] = [u.name for u in o.data.uv_layers]
        rec['color_attributes'] = [c.name for c in o.data.color_attributes]
        rec['modifiers'] = [m.type for m in o.modifiers]
    out['objects'].append(rec)
print('INSPECT_JSON_START')
print(json.dumps(out, indent=2))
print('INSPECT_JSON_END')
