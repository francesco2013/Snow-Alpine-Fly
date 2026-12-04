import path from 'node:path';
import { pathToFileURL } from 'node:url';
globalThis.document = { createElement() { return { width: 0, height: 0, getContext() { return { createRadialGradient() { return { addColorStop() {} }; }, fillRect() {} }; } }; } };
const THREE = await import('three');
const { Pilot } = await import(pathToFileURL(path.resolve('src/pilot.js')).href);
const camera = new THREE.PerspectiveCamera(55, 1.6, 0.5, 15000);
const drone = { group: new THREE.Group(), update() {} };
const pilot = new Pilot({ camera, terrain: { sampleHeight: () => 44 }, drone });
camera.position.set(190, 74, 430); camera.rotation.order = 'YXZ'; camera.rotation.set(0, 0, 0); camera.updateMatrixWorld(true);
pilot.startFromCamera(camera);
pilot.setInput({ forward: 1 });
// instrument
const origV = pilot.updateVertical.bind(pilot);
pilot.updateVertical = (dt, mode) => { const before = pilot.velocity.toArray(); origV(dt, mode); console.log('  vertical: before', before.map(v=>v.toFixed(3)), 'after', pilot.velocity.toArray().map(v=>v.toFixed(3)), 'desired', pilot._desiredVelocity.toArray().map(v=>v.toFixed(3)), 'flatF', pilot._flatForward.toArray().map(v=>v.toFixed(3)), 'yaw', pilot.yaw, 'input', JSON.stringify(pilot.input)); };
for (let i = 0; i < 2; i++) { pilot.update(1/60, i/60); console.log(i, pilot.position.toArray().map(v=>v.toFixed(3)), pilot.velocity.toArray().map(v=>v.toFixed(3)), pilot._hAccel.toArray()); }
