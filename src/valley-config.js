// Shared geography for the populated alpine valley.
// Units are metres; the valley runs roughly north (-Z) to south (+Z).

export const VALLEY = {
  size: 6200,
  centerZ: -200,
  treeLine: 565,
};

export const VILLAGE = {
  x: 150,
  z: 320,
  rx: 430,
  rz: 310,
  rot: 0.08,
  baseHeight: 44,
};

export const LAKE = {
  x: -245,
  z: 1120,
  rx: 330,
  rz: 260,
  rot: -0.12,
  waterLevel: 29,
};

export const PISTE = [
  { x: 940, z: -570 },
  { x: 800, z: -340 },
  { x: 690, z: -130 },
  { x: 585, z: 70 },
  { x: 500, z: 240 },
  { x: 435, z: 390 },
];

export const CHURCH = { x: 178, z: 332 };

export const HOME = {
  x: 190,
  z: 430,
  altitude: 85,
  name: 'VILLAGE SQUARE',
};

export const WAYPOINTS = [
  { id: 'home', name: 'VILLAGE', x: 190, z: 430, altitude: 85, color: '#eac8aa' },
  { id: 'lake', name: 'FROZEN LAKE', x: -245, z: 1120, altitude: 80, color: '#b8dcf2' },
  { id: 'ski', name: 'SKI BASE', x: 470, z: 250, altitude: 120, color: '#ffd0a8' },
  { id: 'ridge', name: 'FOREST RIDGE', x: 300, z: -690, altitude: 240, color: '#bcd5c7' },
  { id: 'peaks', name: 'NORTHERN PEAKS', x: -40, z: -1750, altitude: 420, color: '#d7e5f3' },
];

export const MAIN_ROAD = [
  // Starts on the lake shore: further out the ground is under the ice.
  { x: -64, z: 944 },
  { x: -20, z: 900 },
  { x: 70, z: 790 },
  { x: 140, z: 660 },
  { x: 190, z: 530 },
  { x: 190, z: 410 },
  { x: 140, z: 300 },
  { x: 60, z: 205 },
  { x: 35, z: 100 },
  { x: 80, z: -30 },
  { x: 150, z: -180 },
  { x: 235, z: -315 },
];

export const SQUARE = { x: 310, z: 520, r: 36 };
export const LODGE_SITES = [
  { x: 420, z: 340, yaw: -0.7, scale: 0.8 },
  { x: 250, z: 850, yaw: 0.35, scale: 0.72 },
  { x: 310, z: 640, yaw: Math.PI, scale: 0.72 },
];

const ADDITIONAL_VILLAGE_ROADS = [
  // east ring, wrapping the market square and connecting back to the village
  [
    { x: 100, z: 610 }, { x: 220, z: 600 }, { x: 330, z: 560 },
    { x: 430, z: 485 }, { x: 465, z: 390 }, { x: 460, z: 300 },
  ],
  // diagonal street through the eastern blocks
  [
    { x: 180, z: 400 }, { x: 300, z: 420 }, { x: 400, z: 380 },
    { x: 430, z: 280 }, { x: 360, z: 160 }, { x: 250, z: 130 },
  ],
  // west lane connecting the main road to the river quarter
  [
    { x: 60, z: 205 }, { x: 55, z: 330 }, { x: 95, z: 430 },
    { x: 100, z: 560 }, { x: 75, z: 650 },
  ],
  // northern cross lane
  [
    { x: 310, z: 360 }, { x: 250, z: 260 }, { x: 170, z: 220 },
    { x: 80, z: 200 },
  ],
  // southern connector to the lake road
  [
    { x: 60, z: 660 }, { x: 180, z: 700 }, { x: 300, z: 680 },
    { x: 430, z: 640 },
  ],
  // bridge lane to the western farms
  [
    { x: -20, z: 430 }, { x: -80, z: 420 }, { x: -150, z: 390 },
    { x: -220, z: 320 },
  ],
];

export const VILLAGE_ROADS = [
  MAIN_ROAD,
  [
    { x: 100, z: 610 },
    { x: 240, z: 570 },
    { x: 360, z: 500 },
    { x: 450, z: 390 },
    { x: 460, z: 280 },
  ],
  [
    { x: 180, z: 400 },
    { x: 310, z: 360 },
    { x: 390, z: 270 },
    { x: 360, z: 160 },
  ],
  [
    { x: 60, z: 205 },
    { x: -40, z: 300 },
    { x: -110, z: 430 },
    { x: -90, z: 560 },
  ],
  [
    { x: 140, z: 660 },
    { x: 10, z: 700 },
    { x: -80, z: 820 },
  ],
  ...ADDITIONAL_VILLAGE_ROADS,
];

export function smoothstepConfig(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function riverCenterX(z) {
  return -175 + 52 * Math.sin(z * 0.00195 + 0.4) + 20 * Math.sin(z * 0.00072 - 1.1);
}

export function riverWaterY(z) {
  return 29 + 21 * (1 - smoothstepConfig(-900, 1080, z));
}

export function riverDistance(x, z) {
  return Math.abs(x - riverCenterX(z));
}

export function pisteDistance(x, z) {
  let best = Infinity;
  for (let i = 0; i < PISTE.length - 1; i++) {
    const a = PISTE[i];
    const b = PISTE[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const apx = x - a.x;
    const apz = z - a.z;
    const len2 = abx * abx + abz * abz;
    const t = Math.max(0, Math.min(1, (apx * abx + apz * abz) / len2));
    const dx = apx - abx * t;
    const dz = apz - abz * t;
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}

// Approximate distance to any village road; used to keep trees and houses clear.
export function roadDistance(x, z) {
  let best = Infinity;
  for (const road of VILLAGE_ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const a = road[i];
      const b = road[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const apx = x - a.x;
      const apz = z - a.z;
      const len2 = abx * abx + abz * abz;
      const t = Math.max(0, Math.min(1, (apx * abx + apz * abz) / len2));
      const dx = apx - abx * t;
      const dz = apz - abz * t;
      best = Math.min(best, Math.hypot(dx, dz));
    }
  }
  return best;
}
