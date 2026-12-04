import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VILLAGE_ROADS, SQUARE } from './valley-config.js';

const PAINTS = [0x8f1d22, 0x1e3a5a, 0xd7d8d6, 0x2c3a30, 0x7d2f1e, 0xb6b1a4, 0x1c1f22];

export async function loadTraffic({ base, terrain, group }) {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(`${base}models/props/car.glb`);
  const template = gltf.scene;
  template.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(template);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const normalize = new THREE.Matrix4().makeTranslation(-center.x, -box.min.y, -center.z);
  const parts = [];
  template.traverse((child) => {
    if (!child.isMesh) return;
    const geometry = child.geometry.clone();
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(normalize, child.matrixWorld));
    geometry.computeBoundingSphere();
    parts.push({ geometry, material: child.material.clone(), name: child.material.name });
  });

  const curves = VILLAGE_ROADS.map((road) => new THREE.CatmullRomCurve3(
    road.map((p) => new THREE.Vector3(p.x, 0, p.z)), false, 'catmullrom', 0.4
  ));
  const laneAssignments = [
    [0, 1.1, 1, 0.13], [0, -1.1, -1, 0.37], [0, 1.1, 1, 0.61], [0, -1.1, -1, 0.84],
    [1, 1.1, 1, 0.21], [1, -1.1, -1, 0.58], [1, 1.1, 1, 0.79],
    [2, 1.1, 1, 0.31], [2, -1.1, -1, 0.72],
    [3, 1.1, 1, 0.44], [3, -1.1, -1, 0.83],
    [6, 1.1, 1, 0.18], [6, -1.1, -1, 0.52], [6, 1.1, 1, 0.86],
    [7, 1.1, 1, 0.25], [7, -1.1, -1, 0.67],
    [8, 1.1, 1, 0.39], [8, -1.1, -1, 0.76],
    [9, 1.1, 1, 0.29], [9, -1.1, -1, 0.66],
  ];
  const moving = [];
  for (const [roadIndex, lane, direction, offset] of laneAssignments) {
    const curve = curves[roadIndex];
    if (!curve) continue;
    moving.push({ curve, lane, direction, offset, speed: 7 + (moving.length % 4) * 2.1, length: curve.getLength() });
  }

  // Parked cars around the square and on side streets.
  const parked = [
    [SQUARE.x - 22, SQUARE.z - 24, 0.4], [SQUARE.x + 25, SQUARE.z + 18, 2.4],
    [SQUARE.x - 30, SQUARE.z + 22, 1.1], [SQUARE.x + 20, SQUARE.z - 30, -0.6],
    [150, 556, 0.3], [225, 600, 1.5], [355, 500, -0.6],
    [420, 300, 0.9], [90, 430, 2.0], [270, 430, 0.2],
  ].map(([x, z, yaw]) => ({ x, y: terrain.sampleHeight(x, z) + 0.03, z, yaw }));

  // Every car shares one instanced mesh per part; a box stands in for the shadow.
  const count = moving.length + parked.length;
  const meshes = parts.map((part) => {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, count);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = true;
    group.add(mesh);
    return mesh;
  });
  const proxyGeometry = new THREE.BoxGeometry(size.x * 0.9, size.y * 0.7, size.z * 0.92);
  proxyGeometry.translate(0, size.y * 0.35 + 0.06, 0);
  const proxy = new THREE.InstancedMesh(proxyGeometry, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), count);
  proxy.castShadow = true;
  proxy.frustumCulled = true;
  group.add(proxy);

  const white = new THREE.Color(1, 1, 1);
  const paint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    paint.setHex(PAINTS[i % PAINTS.length]);
    for (const mesh of meshes) mesh.setColorAt(i, mesh.material.name === 'CarPaint' ? paint : white);
  }
  for (const mesh of meshes) mesh.instanceColor.needsUpdate = true;

  const dummy = new THREE.Object3D();
  const place = (index, x, y, z, yaw, roll) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, roll);
    dummy.updateMatrix();
    for (const mesh of meshes) mesh.setMatrixAt(index, dummy.matrix);
    proxy.setMatrixAt(index, dummy.matrix);
  };
  parked.forEach((p, i) => place(moving.length + i, p.x, p.y, p.z, p.yaw, 0));

  const point = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const update = (time) => {
    for (let i = 0; i < moving.length; i++) {
      const m = moving[i];
      const t = ((m.offset + (time * m.speed) / m.length) % 1 + 1) % 1;
      m.curve.getPointAt(t, point);
      m.curve.getTangentAt(t, tangent).normalize();
      const x = point.x - tangent.z * m.lane;
      const z = point.z + tangent.x * m.lane;
      forward.copy(tangent).multiplyScalar(m.direction);
      place(i, x, terrain.sampleHeight(x, z) + 0.04, z, Math.atan2(forward.x, forward.z), Math.sin(time * 2 + m.offset * 10) * 0.008);
    }
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
    proxy.instanceMatrix.needsUpdate = true;
  };
  update(0);
  for (const mesh of [...meshes, proxy]) mesh.computeBoundingSphere();

  return { group, update };
}
