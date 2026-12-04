const a = window.__ALPINE__;
const rows = [];
const visit = (o, depth, path) => {
  let meshes = 0, tris = 0;
  o.traverse((c) => { if (c.isMesh) { meshes++; const g = c.geometry; const n = g.index ? g.index.count : g.attributes.position.count; tris += (n / 3) * (c.isInstancedMesh ? c.count : 1); } });
  if (meshes > 0) rows.push({ path: path + '/' + (o.name || o.type), meshes, tris: Math.round(tris) });
  if (depth < 2) for (const c of o.children) if (!c.isMesh) visit(c, depth + 1, path + '/' + (o.name || o.type));
};
visit(a.village.group, 0, '');
rows.sort((x, y) => y.meshes - x.meshes);
return rows.slice(0, 45).map((r) => `${r.meshes} meshes, ${r.tris} tris: ${r.path}`);
