const a = window.__ALPINE__;
a.setTime(14);
a.step(1 / 60);
const rows = {};
a.scene.traverse((o) => {
  if (!o.isMesh) return;
  let p = o; while (p) { if (!p.visible) return; p = p.parent; }
  const mat = Array.isArray(o.material) ? o.material[0] : o.material;
  if (mat?.type !== 'MeshStandardMaterial' || mat.name) return;
  let top = o; while (top.parent && top.parent !== a.scene) top = top.parent;
  if ((top.name || '') !== 'Snowbound village') return;
  const g = o.geometry;
  const count = g.index ? g.index.count : g.attributes.position.count;
  const key = `${o.parent?.name || '(no parent name)'} | inst=${o.isInstancedMesh ? o.count : 0} | tris=${Math.round(count / 3)} | map=${!!mat.map} | cast=${o.castShadow}`;
  rows[key] = (rows[key] || 0) + 1;
});
return Object.entries(rows).sort((x, y) => y[1] - x[1]).slice(0, 40).map(([k, v]) => `${v} x ${k}`);
