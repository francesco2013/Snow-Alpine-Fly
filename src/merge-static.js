import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

// Folds sibling meshes that share a material into one mesh per material.
// The village is assembled from hundreds of small static meshes (church
// windows, lamps, fences, stalls); each one is a draw call in the main pass
// and again in the shadow pass. Anything that moves or toggles is detected by
// running the scene's own update functions and comparing world matrices, and
// is left alone.
export function mergeStaticMeshes(root, { exclude = new Set(), animate = () => {} } = {}) {
  const meshes = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isSprite) return;
    if (o.children.length || o.morphTargetInfluences) return;
    if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return;
    if (Array.isArray(o.material) || o.geometry.groups.length) return;
    meshes.push(o);
  });

  // Which meshes move or change visibility?
  root.updateMatrixWorld(true);
  const before = meshes.map((m) => ({ matrix: m.matrixWorld.clone(), visible: m.visible }));
  for (const t of [0.4, 1.9, 3.3, 7.7, 12.1]) {
    animate(t);
    root.updateMatrixWorld(true);
  }
  const dynamic = new Set();
  meshes.forEach((m, i) => {
    const a = before[i].matrix.elements;
    const b = m.matrixWorld.elements;
    for (let k = 0; k < 16; k++) {
      if (Math.abs(a[k] - b[k]) > 1e-6) { dynamic.add(m); return; }
    }
    if (m.visible !== before[i].visible) dynamic.add(m);
  });

  const byParent = new Map();
  for (const m of meshes) {
    if (dynamic.has(m) || exclude.has(m)) continue;
    const parent = m.parent;
    if (!parent) continue;
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(m);
  }

  let merged = 0;
  let removed = 0;
  for (const [parent, list] of byParent) {
    const buckets = new Map();
    for (const m of list) {
      const g = m.geometry;
      if (!g.attributes.position || !g.attributes.normal) continue;
      const attrs = Object.keys(g.attributes).sort().join(',');
      const key = [m.material.uuid, m.castShadow, m.receiveShadow, m.renderOrder, attrs, !!g.index].join('|');
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(m);
    }
    for (const group of buckets.values()) {
      if (group.length < 2) continue;
      const geometries = [];
      let ok = true;
      for (const m of group) {
        m.updateMatrix();
        if (m.matrix.determinant() < 0) { ok = false; break; }
        geometries.push(m.geometry.clone().applyMatrix4(m.matrix));
      }
      if (!ok) continue;
      const geometry = BufferGeometryUtils.mergeGeometries(geometries, false);
      for (const g of geometries) g.dispose();
      if (!geometry) continue;
      geometry.computeBoundingSphere();
      const first = group[0];
      const mesh = new THREE.Mesh(geometry, first.material);
      mesh.name = `${first.name || 'static'} x${group.length}`;
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.renderOrder = first.renderOrder;
      parent.add(mesh);
      for (const m of group) {
        parent.remove(m);
        m.geometry.dispose();
      }
      merged++;
      removed += group.length;
    }
  }
  return { merged, removed, dynamic: dynamic.size };
}
