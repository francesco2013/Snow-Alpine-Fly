import * as THREE from 'three';

function makeMaterial(color, roughness, metalness = 0.3, emissive = null) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness,
    metalness,
    emissive: emissive ? new THREE.Color(emissive) : new THREE.Color(0x000000),
    emissiveIntensity: emissive ? 0.35 : 0,
  });
}

export function createDroneModel() {
  const group = new THREE.Group();
  group.name = 'Alpine survey drone';
  group.rotation.order = 'YXZ';

  const carbon = makeMaterial('#3c454e', 0.32, 0.48, '#0a0e14');
  const dark = makeMaterial('#2c333a', 0.46, 0.38);
  const metal = makeMaterial('#c1c5c5', 0.2, 0.8);
  const accent = makeMaterial('#eba66c', 0.36, 0.2, '#a3521e');
  const cream = makeMaterial('#ded7ca', 0.48, 0.24);

  const hull = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), carbon);
  hull.scale.set(0.82, 0.4, 1.25);
  hull.position.y = 0.02;
  group.add(hull);

  const lowerChassis = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.88), dark);
  lowerChassis.position.y = -0.13;
  group.add(lowerChassis);

  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.4, 24, 14), cream);
  canopy.scale.set(0.86, 0.36, 1.16);
  canopy.position.set(0, 0.25, -0.08);
  group.add(canopy);

  const canopyStripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.55), accent);
  canopyStripe.position.set(0, 0.38, -0.06);
  group.add(canopyStripe);

  const accentStripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.7), accent);
  for (const sx of [-1, 1]) {
    const stripe = accentStripe.clone();
    stripe.position.set(sx * 0.3, 0.12, -0.02);
    stripe.rotation.z = sx * 0.18;
    group.add(stripe);
  }



  const battery = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.5), metal);
  battery.position.set(0, 0.31, 0.1);
  battery.rotation.x = -0.04;
  group.add(battery);

  const batteryBand = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.035, 0.08), accent);
  batteryBand.position.set(0, 0.38, 0.1);
  group.add(batteryBand);

  const runningLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.018, 0.018),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd2a1') })
  );
  runningLight.position.set(0, 0.2, -0.64);
  group.add(runningLight);

  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.9), metal);
  spine.position.set(0, 0.27, 0.05);
  group.add(spine);

  const arms = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  const rotorGroups = [];
  const rotorDiscs = [];
  const motorPositions = [];

  for (const [sx, sz] of arms) {
    const x = sx * 0.96;
    const z = sz * 0.96;
    motorPositions.push(new THREE.Vector3(x, 0.04, z));

    const length = Math.hypot(x, z);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.07, length), carbon);
    arm.position.set(x * 0.5, 0.035, z * 0.5);
    arm.rotation.y = Math.atan2(x, z);
    group.add(arm);

    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.14, 10), metal);
    motor.position.set(x, 0.1, z);
    group.add(motor);

    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 10), dark);
    mount.position.set(x, 0.18, z);
    group.add(mount);

    const rotor = new THREE.Group();
    rotor.position.set(x, 0.22, z);
    rotor.rotation.y = Math.random() * Math.PI;

    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.012, 0.06), dark);
      blade.rotation.y = (b / 3) * Math.PI * 2;
      blade.position.y = 0.01;
      rotor.add(blade);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.014, 0.062), accent);
      tip.position.set(0.47, 0.012, 0);
      blade.add(tip);
    }

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.5, 32),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#d8e8f4'),
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.015;
    rotor.add(disc);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 8), accent);
    hub.position.y = 0.03;
    rotor.add(hub);

    group.add(rotor);
    rotorGroups.push(rotor);
    rotorDiscs.push(disc);
  }

  // Forward camera gimbal and lens.
  const gimbal = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 8), dark);
  gimbal.position.set(0, -0.02, -0.6);
  group.add(gimbal);

  const lensRing = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.1, 12), metal);
  lensRing.rotation.x = Math.PI / 2;
  lensRing.position.set(0, -0.02, -0.69);
  group.add(lensRing);

  const lens = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 12, 8),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0b2432'),
      roughness: 0.08,
      metalness: 0.55,
      emissive: new THREE.Color('#2c6d8b'),
      emissiveIntensity: 0.4,
    })
  );
  lens.scale.z = 0.55;
  lens.position.set(0, -0.02, -0.75);
  group.add(lens);

  // Navigation LEDs: a red port, green starboard, and a white strobe.
  const ledRed = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 8, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff5848'), transparent: true, opacity: 1 })
  );
  ledRed.position.set(-0.44, 0.1, -0.22);
  group.add(ledRed);

  const ledGreen = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 8, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#61ff9b'), transparent: true, opacity: 1 })
  );
  ledGreen.position.set(0.44, 0.1, -0.22);
  group.add(ledGreen);

  const strobe = new THREE.Mesh(
    new THREE.SphereGeometry(0.04, 8, 6),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#f4f7ff'), transparent: true, opacity: 1 })
  );
  strobe.position.set(0, 0.12, 0.48);
  group.add(strobe);

  // Landing skids.
  for (const sx of [-1, 1]) {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.64), dark);
    skid.position.set(sx * 0.27, -0.22, 0.02);
    group.add(skid);
  }

  group.scale.setScalar(1.0);
  group.visible = false;

  let lastTime = 0;
  let spin = 0;

  return {
    group,
    rotorGroups,
    rotorDiscs,
    ledRed,
    ledGreen,
    strobe,
    motorPositions,
    // throttle: 1 in flight, 0 when landed (the rotors idle down).
    update(time, speed = 0, throttle = 1) {
      const dt = Math.max(0, Math.min(0.1, time - lastTime));
      lastTime = time;
      spin += dt * (7 + 46 * throttle + speed * 0.05);
      for (let i = 0; i < rotorGroups.length; i++) {
        rotorGroups[i].rotation.y = spin * (i % 2 === 0 ? 1 : -1) + i * 1.7;
      }
      const blur = 0.12 + 0.12 * throttle;
      for (let i = 0; i < rotorDiscs.length; i++) rotorDiscs[i].material.opacity = blur;
      const blink = Math.sin(time * 2.2) > 0.45 ? 1 : 0.15;
      ledRed.material.opacity = blink;
      ledGreen.material.opacity = blink;
      strobe.material.opacity = Math.sin(time * 8.0) > 0.92 ? 1 : 0.05;
    },
  };
}
