import fs from 'node:fs';
for (const w of process.argv.slice(2)) {
  console.log('== ' + w);
  for (const l of fs.readFileSync(`.tools/captures/sim-${w}.txt`, 'utf8').split('\n')) {
    if (!l.startsWith('{')) continue;
    const r = JSON.parse(l);
    console.log([r.scenario.padEnd(14), r.view.padEnd(5), r.dt.padEnd(8), 'lin', String(r.camAccel.rms).padEnd(7), String(r.camAccel.max).padEnd(9), '| vAcc', String(r.camVertAccel.rms).padEnd(7), String(r.camVertAccel.p99).padEnd(7), String(r.camVertAccel.max).padEnd(9), '| aAcc', String(r.camAngAccel.rms).padEnd(7), String(r.camAngAccel.max).padEnd(8), '| aglErr', r.aglErr ? ('rms ' + r.aglErr.rms + ' max ' + r.aglErr.max) : '-', r.landedAt ? ('| landed ' + r.landedAt + ' vy ' + r.touchdownVy) : '', r.scenario === 'rth' ? ('| rth ' + r.rthActiveAtEnd + ' dist ' + r.homeDistance) : ''].join(' '));
  }
}
