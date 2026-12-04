import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { terrainHeight } = await import(pathToFileURL(path.resolve('src/mountains.js')).href);
const { LAKE, MAIN_ROAD } = await import(pathToFileURL(path.resolve('src/valley-config.js')).href);
const pts = [[-120, 1010], [-100, 985], [-80, 960], [-70, 950], [-60, 940], [-55, 935], [-50, 930], [-40, 920], [-20, 900]];
for (const [x, z] of pts) console.log(x, z, 'h=', terrainHeight(x, z).toFixed(2), 'roadDist=', Math.hypot(x - MAIN_ROAD[0].x, z - MAIN_ROAD[0].z).toFixed(0));
console.log('water level', LAKE.waterLevel);
