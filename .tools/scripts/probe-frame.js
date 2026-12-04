// Per-frame draw calls and triangles at several film times (5 frames each).
const a = window.__ALPINE__;
const out = {};
for (const t of [2, 14, 20, 26, 38]) {
  a.setTime(t);
  a.renderer.info.autoReset = false;
  a.renderer.info.reset();
  const frames = 3;
  for (let i = 0; i < frames; i++) { a.step(1 / 60); a.composer.render(); }
  out['film' + t] = { calls: Math.round(a.renderer.info.render.calls / frames), triangles: Math.round(a.renderer.info.render.triangles / frames) };
  a.renderer.info.autoReset = true;
}
const rows = [];
a.scene.traverse((o) => {
  if (!o.isMesh) return;
  const g = o.geometry;
  const count = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0);
  const tris = (count / 3) * (o.isInstancedMesh ? o.count : 1);
  let top = o; while (top.parent && top.parent !== a.scene) top = top.parent;
  rows.push({ group: top.name || top.type, tris: Math.round(tris), cast: !!o.castShadow });
});
const byGroup = {};
for (const r of rows) { const k = r.group; byGroup[k] ||= { tris: 0, shadow: 0, meshes: 0 }; byGroup[k].tris += r.tris; if (r.cast) byGroup[k].shadow += r.tris; byGroup[k].meshes++; }
out.groups = Object.entries(byGroup).sort((x, y) => y[1].tris - x[1].tris).slice(0, 12).map(([k, v]) => `${k}: ${v.tris} tris (${v.shadow} cast), ${v.meshes} meshes`);
return out;
