import * as THREE from 'three';
import { SUN_DIR } from './mountains.js';
import { clamp, smoothstep } from './noise.js';
import { AIRSPACE_RADIUS, WORLD_CENTER } from './pilot.js';
import { WAYPOINTS, HOME } from './valley-config.js';

const COMPASS_WIDTH = 550;
const COMPASS_HEIGHT = 64;

function cardinalLabel(deg) {
  const labels = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  return labels[deg] || '';
}

function shortAngle(delta) {
  delta %= 360;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return delta;
}

export class NavigationHUD {
  constructor({ terrain, routePoints }) {
    this.terrain = terrain;
    this.routePoints = routePoints || [];

    this.compass = document.getElementById('compass');
    this.compassCtx = this.compass.getContext('2d');
    this.map = document.getElementById('minimap');
    this.mapCtx = this.map.getContext('2d');
    this.targetLabel = document.getElementById('minimapTarget');
    this.mapBase = document.createElement('canvas');
    this.mapBase.width = this.map.width;
    this.mapBase.height = this.map.height;

    this.mapHalf = 3000;
    this.mapCenterZ = -200;
    this.trail = [];
    this.lastTrailPoint = new THREE.Vector2();
    this.hasTrail = false;
    this.lastHeading = null;

    this.buildMapBase();
  }

  worldToMap(x, z) {
    const w = this.map.width;
    const h = this.map.height;
    return {
      x: ((x + this.mapHalf) / (this.mapHalf * 2)) * w,
      y: ((z - (this.mapCenterZ - this.mapHalf)) / (this.mapHalf * 2)) * h,
    };
  }

  buildMapBase() {
    const canvas = this.mapBase;
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const image = ctx.createImageData(width, height);
    const data = image.data;
    const sample = this.terrain.sampleHeight;
    const light = new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z).normalize();

    for (let y = 0; y < height; y++) {
      const z = this.mapCenterZ - this.mapHalf + (y / (height - 1)) * this.mapHalf * 2;
      for (let x = 0; x < width; x++) {
        const wx = -this.mapHalf + (x / (width - 1)) * this.mapHalf * 2;
        const h = sample(wx, z);
        const delta = 18;
        const dhdx = (sample(wx + delta, z) - sample(wx - delta, z)) / (delta * 2);
        const dhdz = (sample(wx, z + delta) - sample(wx, z - delta)) / (delta * 2);
        const inv = 1 / Math.hypot(dhdx, 1, dhdz);
        const nx = -dhdx * inv;
        const ny = inv;
        const nz = -dhdz * inv;

        const slope = smoothstep(0.3, 0.74, ny);
        const altitude = smoothstep(50, 870, h);
        const snow = clamp(slope * 0.82 + altitude * 0.32, 0, 1);

        let r = 25 + snow * 168;
        let g = 38 + snow * 174;
        let b = 49 + snow * 180;

        // Slope shadows / sun-facing relief.
        const ndl = clamp(nx * light.x + ny * light.y + nz * light.z, 0, 1);
        const shade = 0.36 + ndl * 0.64;
        r *= shade;
        g *= shade;
        b *= shade;

        // Contour bands every 80 m.
        const contour = Math.floor(h / 80) !== Math.floor((h + 1.2) / 80);
        if (contour) {
          r *= 0.76;
          g *= 0.78;
          b *= 0.8;
        }

        // Blue valleys, warm high shoulders.
        const warm = smoothstep(0.58, 0.95, h / 950);
        r += warm * 14;
        g += warm * 7;

        const i = (y * width + x) * 4;
        data[i] = clamp(r, 0, 255);
        data[i + 1] = clamp(g, 0, 255);
        data[i + 2] = clamp(b, 0, 255);
        data[i + 3] = 255;
      }
    }

    ctx.putImageData(image, 0, 0);

    // Flight route in map space.
    if (this.routePoints.length > 1) {
      ctx.save();
      ctx.strokeStyle = 'rgba(234, 200, 170, 0.48)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      for (let i = 0; i < this.routePoints.length; i++) {
        const p = this.worldToMap(this.routePoints[i].x, this.routePoints[i].z);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Airspace / map rim.
    const cx = width / 2;
    const cy = height / 2;
    const radius = (AIRSPACE_RADIUS / this.mapHalf) * (width / 2);
    ctx.save();
    ctx.strokeStyle = 'rgba(210, 228, 244, 0.16)';
    for (const wp of WAYPOINTS) {
      const p = this.worldToMap(wp.x, wp.z);
      ctx.fillStyle = wp.id === 'home' ? 'rgba(234, 200, 170, 0.88)' : 'rgba(216, 234, 247, 0.62)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, wp.id === 'home' ? 5.2 : 3.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(210, 228, 244, 0.16)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 6]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  drawCompass(heading) {
    const ctx = this.compassCtx;
    const dpr = this.compass.width / COMPASS_WIDTH;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, COMPASS_WIDTH, COMPASS_HEIGHT);

    const center = COMPASS_WIDTH / 2;
    const pxPerDegree = 5.2;
    const baseY = 35;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const range = Math.ceil(center / pxPerDegree) + 10;
    const start = Math.floor((heading - range) / 5) * 5;
    const end = Math.ceil((heading + range) / 5) * 5;

    for (let deg = start; deg <= end; deg += 5) {
      if (deg % 5 !== 0) continue;
      const diff = shortAngle(deg - heading);
      if (Math.abs(diff) > range) continue;
      const x = center + diff * pxPerDegree;
      const normalized = ((deg % 360) + 360) % 360;
      const cardinal = normalized % 45 === 0;
      const major = normalized % 15 === 0;
      const tick = cardinal ? 11 : major ? 7 : 4;

      ctx.strokeStyle = cardinal
        ? 'rgba(242, 230, 218, 0.94)'
        : major
          ? 'rgba(225, 238, 250, 0.48)'
          : 'rgba(225, 238, 250, 0.22)';
      ctx.lineWidth = cardinal ? 1.1 : 0.7;
      ctx.beginPath();
      ctx.moveTo(x, baseY - tick);
      ctx.lineTo(x, baseY);
      ctx.stroke();

      const label = cardinalLabel(normalized);
      if (label) {
        ctx.fillStyle = normalized === 0 ? 'rgba(238, 200, 168, 0.9)' : 'rgba(236, 245, 252, 0.68)';
        ctx.font = normalized % 90 === 0 ? '500 9px Manrope, sans-serif' : '400 7px Manrope, sans-serif';
        ctx.fillText(label, x, baseY + 13);
      } else if (major && Math.abs(diff) < 32) {
        ctx.fillStyle = 'rgba(225, 238, 250, 0.38)';
        ctx.font = '400 6.5px Manrope, sans-serif';
        ctx.fillText(String(normalized).padStart(2, '0'), x, baseY + 13);
      }
    }

    // Current-heading caret.
    ctx.fillStyle = 'rgba(244, 220, 198, 0.95)';
    ctx.beginPath();
    ctx.moveTo(center, baseY - 15);
    ctx.lineTo(center - 3.5, baseY - 21);
    ctx.lineTo(center + 3.5, baseY - 21);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(234, 200, 170, 0.58)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(center, baseY + 2);
    ctx.lineTo(center, baseY + 20);
    ctx.stroke();

    ctx.restore();
  }

  drawMinimap(telemetry) {
    const ctx = this.mapCtx;
    const width = this.map.width;
    const height = this.map.height;
    const cx = width / 2;
    const cy = height / 2;
    const radius = width / 2 - 5;

    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(this.mapBase, 0, 0);

    // Drone trail.
    const pos = telemetry.position;
    if (!this.hasTrail || this.lastTrailPoint.distanceTo(new THREE.Vector2(pos.x, pos.z)) > 8) {
      this.trail.push(new THREE.Vector2(pos.x, pos.z));
      if (this.trail.length > 90) this.trail.shift();
      this.lastTrailPoint.set(pos.x, pos.z);
      this.hasTrail = true;
    }

    if (this.trail.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < this.trail.length; i++) {
        const p = this.worldToMap(this.trail[i].x, this.trail[i].y);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = 'rgba(234, 200, 170, 0.65)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    const p = this.worldToMap(pos.x, pos.z);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate((telemetry.heading * Math.PI) / 180);

    // Forward field-of-view wedge.
    const wedge = ctx.createRadialGradient(0, 0, 2, 0, 0, 36);
    wedge.addColorStop(0, 'rgba(234, 200, 170, 0.32)');
    wedge.addColorStop(1, 'rgba(234, 200, 170, 0)');
    ctx.fillStyle = wedge;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 36, -Math.PI / 2 - 0.44, -Math.PI / 2 + 0.44);
    ctx.closePath();
    ctx.fill();

    // Aircraft marker.
    ctx.fillStyle = '#f3e5d7';
    ctx.strokeStyle = 'rgba(30, 40, 50, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Rim and reticle marks.
    ctx.strokeStyle = 'rgba(225, 240, 252, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(225, 240, 252, 0.18)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * (radius - 5), cy + Math.sin(angle) * (radius - 5));
      ctx.lineTo(cx + Math.cos(angle) * (radius - 11), cy + Math.sin(angle) * (radius - 11));
      ctx.stroke();
    }
  }

  update(telemetry) {
    if (this.targetLabel) {
      let nearest = null;
      let best = Infinity;
      for (const wp of WAYPOINTS) {
        const d = Math.hypot(telemetry.position.x - wp.x, telemetry.position.z - wp.z);
        if (d < best) { best = d; nearest = wp; }
      }
      if (nearest) this.targetLabel.textContent = `${nearest.name} · ${(best / 1000).toFixed(2)} KM`;
    }
    this.drawCompass(telemetry.heading);
    this.drawMinimap(telemetry);
  }

  resetTrail() {
    this.trail.length = 0;
    this.hasTrail = false;
  }
}

/**
 * Small helper to turn the authored cinematic spline into minimap points.
 */
export function routeToMapPoints(curve, count = 140) {
  return curve ? curve.getPoints(count) : [];
}
