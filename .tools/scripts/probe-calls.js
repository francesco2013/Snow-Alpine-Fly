// Which meshes make up the draw calls at a film time (main camera frustum).
const a = window.__ALPINE__;
const THREE_Frustum = a.scene.constructor; // not used
const out = {};
function visibleInTree(o) { let p = o; while (p) { if (!p.visible) return false; p = p.parent; } return true; }
for (const t of [14, 20, 26]) {
  a.setTime(t);
  a.step(1 / 60);
  const cam = a.camera;
  cam.updateMatrixWorld(true);
  // frustum from the camera
  const m = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse);
  const e = m.elements;
  const planes = [
    [e[3] - e[0], e[7] - e[4], e[11] - e[8], e[15] - e[12]],
    [e[3] + e[0], e[7] + e[4], e[11] + e[8], e[15] + e[12]],
    [e[3] + e[1], e[7] + e[5], e[11] + e[9], e[15] + e[13]],
    [e[3] - e[1], e[7] - e[5], e[11] - e[9], e[15] - e[13]],
    [e[3] - e[2], e[7] - e[6], e[11] - e[10], e[15] - e[14]],
    [e[3] + e[2], e[7] + e[6], e[11] + e[10], e[15] + e[14]],
  ].map((p) => { const l = Math.hypot(p[0], p[1], p[2]); return p.map((v) => v / l); });
  const inFrustum = (sphere) => {
    if (!sphere) return true;
    const c = sphere.center;
    for (const p of planes) if (p[0] * c.x + p[1] * c.y + p[2] * c.z + p[3] < -sphere.radius) return false;
    return true;
  };
  const byGroup = {};
  const byMaterial = {};
  let total = 0;
  a.scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isSprite)) return;
    if (!visibleInTree(o)) return;
    let sphere = null;
    if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); sphere = o.boundingSphere.clone().applyMatrix4(o.matrixWorld); }
    else if (o.geometry) { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); sphere = o.geometry.boundingSphere.clone().applyMatrix4(o.matrixWorld); }
    if (o.frustumCulled && !inFrustum(sphere)) return;
    let top = o; while (top.parent && top.parent !== a.scene) top = top.parent;
    const g = top.name || top.type;
    byGroup[g] = (byGroup[g] || 0) + 1;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    const key = `${g} / ${mat?.name || mat?.type}`;
    byMaterial[key] = (byMaterial[key] || 0) + 1;
    total++;
  });
  out['film' + t] = {
    mainPassMeshes: total,
    byGroup,
    topMaterials: Object.entries(byMaterial).sort((x, y) => y[1] - x[1]).slice(0, 14).map(([k, v]) => `${k}: ${v}`),
  };
}
return out;
