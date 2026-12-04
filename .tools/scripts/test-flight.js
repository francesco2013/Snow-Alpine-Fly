// In-page flight test on the real build: flies the real pilot over the real
// terrain with a fixed 60 Hz step and measures altitude tracking and camera
// motion. Runs inside the page (probe.mjs).
const a = window.__ALPINE__;
const out = {};
a.enterPilot();
a.pause();
const p = a.pilot;
const cam = a.camera;
const e = { x: 0, y: 0, z: 0, order: 'YXZ', setFromQuaternion(q, order) { const r = Math.atan2(2 * (q.w * q.x + q.y * q.z), 1 - 2 * (q.x * q.x + q.y * q.y)); const s = Math.max(-1, Math.min(1, 2 * (q.w * q.y - q.z * q.x))); const y = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)); this.x = r; this.y = s; this.z = y; return this; } };
const unwrap = (v, prev) => (prev === undefined ? v : prev + Math.atan2(Math.sin(v - prev), Math.cos(v - prev)));
function stats(values) {
  let sum = 0, max = 0;
  for (const v of values) { sum += v * v; if (v > max) max = v; }
  const s = [...values].sort((x, y) => x - y);
  return { rms: +Math.sqrt(sum / values.length).toFixed(3), p99: +s[Math.floor(s.length * 0.99)].toFixed(3), max: +max.toFixed(3) };
}
function fly(name, { x, z, agl, yaw, pitch = -4, seconds, setup, script, view = 'fpv', skip = 90 }) {
  const ground = a.terrain.sampleHeight(x, z);
  p.position.set(x, ground + agl, z);
  p.velocity.set(0, 0, 0);
  p.yaw = p.targetYaw = (yaw * Math.PI) / 180;
  p.pitch = p.targetPitch = (pitch * Math.PI) / 180;
  p.roll = 0;
  p.landing = null;
  p.rthActive = false;
  p.altitudeMode = 'terrain';
  p.targetAgl = agl;
  p._cmd.agl = agl; p._cmd.aglVel = 0; p._refInit = false;
  p.setInput({ forward: 0, strafe: 0, vertical: 0, yaw: 0, boost: false });
  p.setView(view);
  setup?.(p);
  const rec = [];
  let t = 0, next = 0, pyaw, ppitch, proll;
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) {
    while (next <= t + 1 / 120) { script?.(p, next); next += 1 / 120; }
    t += 1 / 60;
    a.step(1 / 60);
    e.setFromQuaternion(cam.quaternion, 'YXZ');
    rec.push({ t, x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw: unwrap(e.y, pyaw), pitch: unwrap(e.x, ppitch), roll: unwrap(e.z, proll), agl: p.agl, target: p.targetAgl, landing: p.landing ? p.landing.phase : null });
    pyaw = e.y; ppitch = e.x; proll = e.z;
  }
  const after = rec.slice(skip);
  const vAcc = [], aAcc = [], aglErr = [];
  for (let i = 2; i < after.length; i++) {
    const A = after[i - 2], B = after[i - 1], C = after[i];
    const dt = 1 / 60;
    vAcc.push(Math.abs((C.y - 2 * B.y + A.y) / (dt * dt)));
    aAcc.push(Math.hypot((C.yaw - 2 * B.yaw + A.yaw) / (dt * dt), (C.pitch - 2 * B.pitch + A.pitch) / (dt * dt), (C.roll - 2 * B.roll + A.roll) / (dt * dt)));
    if (C.landing === null) aglErr.push(Math.abs(C.agl - C.target));
  }
  const landed = rec.find((r) => r.landing === 'landed');
  out[name] = {
    view,
    cameraVerticalAccel: stats(vAcc),
    cameraAngularAccel: stats(aAcc),
    aglError: aglErr.length ? stats(aglErr) : null,
    minAgl: +Math.min(...after.map((r) => r.agl)).toFixed(1),
    maxAgl: +Math.max(...after.map((r) => r.agl)).toFixed(1),
    endSpeedKmh: +p.speedKmh.toFixed(0),
    landedAt: landed ? +landed.t.toFixed(2) : undefined,
  };
}
fly('terrain-follow 30 m, sport, north up the valley', { x: 190, z: 430, agl: 30, yaw: 0, seconds: 45, script: (q) => q.setInput({ forward: 1 }) });
fly('terrain-follow 30 m, sport, east into the valley wall', { x: 250, z: -300, agl: 30, yaw: -90, seconds: 30, script: (q) => q.setInput({ forward: 1 }) });
fly('terrain-follow 30 m, chase camera', { x: 190, z: 430, agl: 30, yaw: 0, seconds: 45, view: 'chase', script: (q) => q.setInput({ forward: 1 }) });
fly('altitude hold into the valley wall', { x: 250, z: -300, agl: 120, yaw: -90, seconds: 30, setup: (q) => q.toggleAltitudeMode(), script: (q) => q.setInput({ forward: 1 }) });
fly('slider 30 -> 80 -> 10 m', { x: 190, z: 430, agl: 30, yaw: 0, seconds: 18, script: (q, t) => { if (Math.abs(t - 1) < 0.009) q.setAltitudeAgl(80); if (Math.abs(t - 9) < 0.009) q.setAltitudeAgl(10); } });
fly('auto-land from 60 m', { x: 190, z: 430, agl: 60, yaw: 0, seconds: 24, script: (q, t) => { if (Math.abs(t - 1) < 0.009) q.land(); } });
return out;
