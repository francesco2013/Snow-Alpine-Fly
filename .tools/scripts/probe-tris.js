const a = window.__ALPINE__;
a.setTime(14);
const rows = [];
a.scene.traverse((o) => {
  if (!o.isMesh && !o.isPoints && !o.isSprite) return;
  const g = o.geometry;
  let tris = 0;
  if (g) {
    const count = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0);
    tris = (o.isPoints ? count : count / 3) * (o.isInstancedMesh ? o.count : 1);
  }
  let top = o; while (top.parent && top.parent !== a.scene) top = top.parent;
  rows.push({ name: (o.name || o.material?.name || o.type), group: top.name || top.type, tris: Math.round(tris), inst: o.isInstancedMesh ? o.count : 1, cast: !!o.castShadow, visible: o.visible, mat: o.material?.type });
});
rows.sort((x, y) => y.tris - x.tris);
const total = rows.reduce((s, r) => s + r.tris, 0);
const shadowTotal = rows.filter((r) => r.cast).reduce((s, r) => s + r.tris, 0);
return { total, shadowTotal, meshCount: rows.length, top: rows.slice(0, 28) };
