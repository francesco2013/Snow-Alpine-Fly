// Browser test of the vertical controls. Runs inside the built page (probe.mjs).
const a = window.__ALPINE__;
const out = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
a.enterPilot();
const p = a.pilot;
const step = (seconds) => { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) a.step(1 / 60); };
const text = (id) => document.getElementById(id).textContent;
a.setTime; // exists
// settle at the village
p.position.set(190, a.terrain.sampleHeight(190, 430) + 30, 430);
p.targetAgl = 30; p._cmd.agl = 30; p._refInit = false;
step(1);
out.start = { agl: +p.agl.toFixed(2), target: p.targetAgl, mode: p.altitudeMode, state: p.verticalState, now: text('altNowValue'), unit: text('altNowUnit'), targetLabel: text('altTargetLabel'), stateLabel: text('altStateLabel'), modeLabel: text('altModeLabel'), land: text('altLandBtn') };

// wheel: 3 notches up, 2 down
a.play();
const wheel = (dy) => window.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, deltaMode: 0, cancelable: true }));
for (let i = 0; i < 3; i++) wheel(-100);
out.afterWheelUp = { target: p.targetAgl, label: text('altTargetLabel') };
for (let i = 0; i < 2; i++) wheel(100);
out.afterWheelDown = { target: p.targetAgl };
// trackpad-style small deltas
for (let i = 0; i < 10; i++) wheel(-12);
out.afterTrackpad = { target: p.targetAgl };
a.pause();
// keys
const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
key('keydown', 'PageUp'); key('keyup', 'PageUp');
key('keydown', 'PageUp'); key('keyup', 'PageUp');
key('keydown', 'PageDown'); key('keyup', 'PageDown');
out.afterPageKeys = { target: p.targetAgl };
// slider drag: click at 80% height of the track
const track = document.getElementById('altTrack');
const r = track.getBoundingClientRect();
track.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + r.width / 2, clientY: r.top + r.height * 0.2, pointerId: 1, bubbles: true, cancelable: true }));
track.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true, cancelable: true }));
out.afterSlider = { target: +p.targetAgl.toFixed(1), thumb: document.getElementById('altThumb').style.bottom };
// step buttons
const click = (id) => { const b = document.getElementById(id); b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, bubbles: true, cancelable: true })); b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, bubbles: true })); };
click('altUpBtn'); click('altUpBtn'); click('altDownBtn');
out.afterButtons = { target: +p.targetAgl.toFixed(1) };
// Q/E hold for 1 s
const t0 = p.targetAgl;
key('keydown', 'KeyE'); step(1); key('keyup', 'KeyE');
out.afterHoldE = { delta: +(p.targetAgl - t0).toFixed(2) };
// move to a new target and watch the drone
p.setAltitudeAgl(80);
let maxVy = 0, maxAcc = 0, prevVy = p.velocity.y;
for (let i = 0; i < 60 * 8; i++) { a.step(1 / 60); maxVy = Math.max(maxVy, Math.abs(p.velocity.y)); maxAcc = Math.max(maxAcc, Math.abs(p.velocity.y - prevVy) * 60); prevVy = p.velocity.y; }
out.climbTo80 = { agl: +p.agl.toFixed(2), target: p.targetAgl, maxVy: +maxVy.toFixed(2), maxAcc: +maxAcc.toFixed(2), state: p.verticalState };
// mode toggle
key('keydown', 'KeyT'); key('keyup', 'KeyT');
out.holdMode = { mode: p.altitudeMode, modeLabel: text('altModeLabel'), now: text('altNowValue'), unit: text('altNowUnit'), targetLabel: text('altTargetLabel'), targetAltitude: +p.targetAltitude.toFixed(1) };
key('keydown', 'KeyT'); key('keyup', 'KeyT');
out.backToTerrain = { mode: p.altitudeMode, target: +p.targetAgl.toFixed(1) };
// auto-land
key('keydown', 'KeyL'); key('keyup', 'KeyL');
out.landingStarted = { landing: p.landing && p.landing.phase, label: text('altStateLabel'), button: text('altLandBtn') };
let landedAt = null, t = 0, touchdownVy = null;
for (let i = 0; i < 60 * 30; i++) { a.step(1 / 60); t += 1 / 60; if (p.landing && p.landing.phase === 'landed') { landedAt = +t.toFixed(2); touchdownVy = +p.velocity.y.toFixed(2); break; } }
out.landed = { landedAt, touchdownVy, agl: +p.agl.toFixed(2), state: p.verticalState, button: text('altLandBtn') };
// take off again
key('keydown', 'KeyL'); key('keyup', 'KeyL');
step(3);
out.takeOff = { landing: p.landing, agl: +p.agl.toFixed(2), target: p.targetAgl, state: p.verticalState };
return out;
