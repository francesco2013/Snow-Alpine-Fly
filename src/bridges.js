import * as THREE from 'three';

function makeStoneBridge(terrain, materials, { x, z, angle, length = 30, width = 7.2, archRadius = 8.2, height = 5.8 }) {
  const group = new THREE.Group();
  const sample = terrain.sampleHeight;
  let deckY = sample(x, z);
  for (const [dx, dz] of [[0, 14], [0, -14], [14, 0], [-14, 0], [20, 0], [-20, 0]]) {
    deckY = Math.max(deckY, sample(x + dx, z + dz));
  }
  deckY += 0.25;
  group.position.set(x, deckY - height, z);
  group.rotation.y = angle;

  const shape = new THREE.Shape();
  shape.moveTo(-length / 2, 0);
  shape.lineTo(length / 2, 0);
  shape.lineTo(length / 2, height);
  shape.lineTo(-length / 2, height);
  shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-archRadius, 0);
  hole.absarc(0, 0, archRadius, Math.PI, 0, true);
  hole.lineTo(archRadius, 0);
  hole.closePath();
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 20 });
  geo.translate(0, 0, -width / 2);
  const body = new THREE.Mesh(geo, materials.stone);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const deckMat = materials.stone;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(length + 0.6, 0.24, width + 0.4), deckMat);
  deck.position.y = height + 0.10;
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
  const snowDeck = new THREE.Mesh(new THREE.BoxGeometry(length + 0.4, 0.06, width - 1.1), materials.snow);
  snowDeck.position.y = height + 0.25;
  group.add(snowDeck);

  for (const side of [-1, 1]) {
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(length + 0.6, 1.05, 0.42), materials.stone);
    parapet.position.set(0, height + 0.65, side * (width / 2 + 0.10));
    parapet.castShadow = true;
    group.add(parapet);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(length + 0.7, 0.10, 0.52), materials.snow);
    cap.position.set(0, height + 1.22, side * (width / 2 + 0.10));
    group.add(cap);
    for (let i = -2; i <= 2; i++) {
      const lampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.5, 6), materials.metal);
      lampPost.position.set(i * (length / 5), height + 1.55, side * (width / 2 + 0.10));
      group.add(lampPost);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.30, 0.25), materials.glass);
      lamp.position.set(i * (length / 5), height + 2.25, side * (width / 2 + 0.10));
      group.add(lamp);
    }
  }

  const ringMat = materials.stone;
  for (const side of [-1, 1]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(archRadius + 0.35, 0.28, 6, 24, Math.PI), ringMat);
    ring.rotation.z = 0;
    ring.position.set(0, 0, side * (width / 2 + 0.02));
    ring.castShadow = true;
    group.add(ring);
  }
  return group;
}

export function addBridges(group, terrain, materials, roadCurves) {
  const bridges = [
    { x: -150, z: 390, angle: 0.62, length: 34, width: 7.4, archRadius: 8.8, height: 6.2 },
    { x: -122, z: 1000, angle: 0.08, length: 38, width: 7.8, archRadius: 9.5, height: 6.8 },
  ];
  for (const spec of bridges) {
    group.add(makeStoneBridge(terrain, materials, spec));
  }
  return bridges;
}
