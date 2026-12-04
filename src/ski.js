import * as THREE from 'three';
import { PISTE } from './valley-config.js';

function pisteCurve() {
  return new THREE.CatmullRomCurve3(PISTE.map((p) => new THREE.Vector3(p.x, 0, p.z)), false, 'catmullrom', 0.25);
}

export function addSkiSlope(group, terrain, materials) {
  const curve = pisteCurve();
  const n = 54;
  const width = 44;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
    for (const side of [-1, 1]) {
      const x = p.x + normal.x * side * width / 2;
      const z = p.z + normal.z * side * width / 2;
      positions.push(x, terrain.sampleHeight(x, z) + 0.08, z);
      uvs.push((side + 1) / 2, t * 8);
    }
    if (i < n) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const slope = new THREE.Mesh(geo, materials.snow);
  slope.receiveShadow = true;
  group.add(slope);

  // grooming ribs
  const ribMat = new THREE.MeshStandardMaterial({ color: 0x9fb4c2, roughness: 0.9, transparent: true, opacity: 0.20, depthWrite: false });
  for (let j = -9; j <= 9; j++) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t).normalize();
      const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
      const x = p.x + normal.x * (j / 9) * (width * 0.46);
      const z = p.z + normal.z * (j / 9) * (width * 0.46);
      pts.push(new THREE.Vector3(x, terrain.sampleHeight(x, z) + 0.14, z));
    }
    const ribCurve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.4);
    const ribGeo = new THREE.TubeGeometry(ribCurve, n * 2, 0.10, 3, false);
    const rib = new THREE.Mesh(ribGeo, ribMat);
    group.add(rib);
  }

  const poleMat = new THREE.MeshStandardMaterial({ color: 0xd75b20, roughness: 0.65 });
  const netMat = new THREE.MeshStandardMaterial({ color: 0x1d2930, roughness: 0.85, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  for (let i = 1; i < 16; i++) {
    const t = i / 16;
    const p = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
    for (const side of [-1, 1]) {
      const x = p.x + normal.x * side * (width / 2 - 1.4);
      const z = p.z + normal.z * side * (width / 2 - 1.4);
      const h = terrain.sampleHeight(x, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.0, 6), poleMat);
      pole.position.set(x, h + 1.5, z);
      group.add(pole);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 0.04), poleMat);
      flag.position.set(x, h + 3.0, z);
      group.add(flag);
      if (i > 4 && i < 13 && side === 1) {
        const net = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.2, 4, 1), netMat);
        net.position.set(x, h + 1.1, z);
        net.rotation.y = Math.atan2(tangent.x, tangent.z) + Math.PI / 2;
        group.add(net);
      }
    }
  }

  // snow cannons along the lower half
  for (const t of [0.12, 0.26, 0.4, 0.58]) {
    const p = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
    const x = p.x + normal.x * (width / 2 + 2.2);
    const z = p.z + normal.z * (width / 2 + 2.2);
    const h = terrain.sampleHeight(x, z);
    const cannon = new THREE.Group();
    cannon.position.set(x, h, z);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 1.8, 10), materials.metal);
    barrel.rotation.z = Math.PI / 2.8;
    barrel.position.y = 1.1;
    cannon.add(barrel);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 0.3, 10), materials.metal);
    base.position.y = 0.15;
    cannon.add(base);
    const tripod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.2, 5), materials.metal);
    tripod.position.y = 0.55;
    cannon.add(tripod);
    const mound = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 6), materials.snow);
    mound.scale.y = 0.28;
    mound.position.y = 0.12;
    cannon.add(mound);
    group.add(cannon);
  }
}

function makeStation(terrain, materials, x, z, angle) {
  const g = new THREE.Group();
  const ground = terrain.sampleHeight(x, z);
  g.position.set(x, ground, z);
  g.rotation.y = angle;
  const base = new THREE.Mesh(new THREE.BoxGeometry(22, 1.0, 9), materials.stone);
  base.position.y = 0.5;
  g.add(base);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(20, 4.0, 8), materials.wood);
  wall.position.y = 3.0;
  wall.castShadow = true;
  wall.receiveShadow = true;
  g.add(wall);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(23, 0.35, 10.5), materials.metal);
  roof.position.y = 5.2;
  roof.rotation.x = 0.04;
  g.add(roof);
  const snowRoof = new THREE.Mesh(new THREE.BoxGeometry(23, 0.12, 10.5), materials.snow);
  snowRoof.position.y = 5.42;
  snowRoof.rotation.x = 0.04;
  g.add(snowRoof);
  for (let i = -4; i <= 4; i++) {
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.4, 0.08), materials.glass);
    glass.position.set(i * 2.1, 2.7, -4.05);
    g.add(glass);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.8, 0.12), materials.trim);
    frame.position.set(i * 2.1 + 0.85, 2.7, -4.10);
    g.add(frame);
  }
  for (let i = -4; i <= 4; i++) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, 2.6, 0.13), materials.wood);
    post.position.set(i * 2.1, 1.3, -4.5);
    g.add(post);
  }
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(20, 0.12, 3.2), materials.snow);
  canopy.position.set(0, 2.65, -6.0);
  g.add(canopy);
  return g;
}

function makeFunicularCar(materials, color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.1, 5.2), color);
  body.position.y = 1.9;
  body.castShadow = true;
  g.add(body);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.18, 5.4), materials.snow);
  roof.position.y = 3.05;
  g.add(roof);
  const glass = materials.glass;
  for (const side of [-1, 1]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.15, 4.2), glass);
    win.position.set(side * 1.61, 2.25, 0);
    g.add(win);
  }
  for (const z of [-2.62, 2.62]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.15, 0.06), glass);
    win.position.set(0, 2.25, z);
    g.add(win);
  }
  const strip = new THREE.Mesh(new THREE.BoxGeometry(3.24, 0.22, 5.22), materials.trim);
  strip.position.y = 1.42;
  g.add(strip);
  return g;
}

export function addFunicular(group, terrain, materials) {
  const base = new THREE.CatmullRomCurve3(PISTE.map((p) => new THREE.Vector3(p.x, 0, p.z)), false, 'catmullrom', 0.25);
  const points = [];
  const n = 100;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = base.getPointAt(t);
    const tangent = base.getTangentAt(t).normalize();
    const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
    const side = 22;
    const x = p.x + normal.x * side;
    const z = p.z + normal.z * side;
    points.push(new THREE.Vector3(x, terrain.sampleHeight(x, z) + 0.55, z));
  }
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.2);
  const length = curve.getLength();
  const railMat = new THREE.MeshStandardMaterial({ color: 0x6b5140, roughness: 0.52, metalness: 0.55 });
  const tieMat = materials.wood;
  const railOffsets = [-0.85, 0.85];
  for (const off of railOffsets) {
    const railPts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t).normalize();
      const normal = new THREE.Vector3(-tangent.z, 0, tangent.x);
      railPts.push(new THREE.Vector3(p.x + normal.x * off, p.y + 0.18, p.z + normal.z * off));
    }
    const rc = new THREE.CatmullRomCurve3(railPts, false, 'catmullrom', 0.2);
    const rail = new THREE.Mesh(new THREE.TubeGeometry(rc, n * 2, 0.075, 4, false), railMat);
    rail.castShadow = true;
    group.add(rail);
  }
  const tieCount = Math.floor(length / 2.4);
  const tieGeo = new THREE.BoxGeometry(2.6, 0.12, 0.25);
  const ties = new THREE.InstancedMesh(tieGeo, tieMat, tieCount);
  const tieDummy = new THREE.Object3D();
  for (let i = 0; i < tieCount; i++) {
    const t = i / tieCount;
    const p = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    tieDummy.position.set(p.x, p.y, p.z);
    tieDummy.rotation.set(0, Math.atan2(tangent.x, tangent.z), 0);
    tieDummy.updateMatrix();
    ties.setMatrixAt(i, tieDummy.matrix);
  }
  ties.instanceMatrix.needsUpdate = true;
  ties.frustumCulled = false;
  group.add(ties);
  const lower = makeStation(terrain, materials, points[points.length - 5].x, points[points.length - 5].z, Math.atan2(points[points.length - 5].x - points[points.length - 10].x, points[points.length - 5].z - points[points.length - 10].z));
  const upper = makeStation(terrain, materials, points[4].x, points[4].z, Math.atan2(points[4].x - points[9].x, points[4].z - points[9].z));
  group.add(lower); group.add(upper);
  const carMat = new THREE.MeshStandardMaterial({ color: 0x9c1f24, roughness: 0.38, metalness: 0.25 });
  const cars = [makeFunicularCar(materials, carMat), makeFunicularCar(materials, carMat)];
  for (const c of cars) group.add(c);
  return {
    update(time) {
      const span = 0.72;
      const t1 = 0.14 + ((time * 0.012) % span);
      const t2 = 0.86 - ((time * 0.012) % span);
      for (const [car, t] of [[cars[0], t1], [cars[1], t2]]) {
        const p = curve.getPointAt(t);
        const tangent = curve.getTangentAt(t).normalize();
        car.position.copy(p);
        car.position.y += 0.9;
        car.rotation.y = Math.atan2(tangent.x, tangent.z);
        car.rotation.x = Math.asin(Math.max(-0.5, Math.min(0.5, -tangent.y * 0.8)));
      }
    },
  };
}
