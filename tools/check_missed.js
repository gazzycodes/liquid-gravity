// The other half of the "No way through" test: dead ends it misses.
// Random tap runs; at each state that is neither won, drained nor flagged, a search looks for a win.
// When none is found within the search depth, the state is a possible miss and is printed for a look.
// Usage: node tools/check_missed.js <firstLevel> <lastLevel> [randomRuns] [depth]
const path = require('path');
const Sim = require(path.join(__dirname, '../web/js/sim.js'));
const L = require(process.env.LEVELS ? path.resolve(process.env.LEVELS) : path.join(__dirname, '../web/js/levels.js'));
const HALF = Math.PI / 2, DT = 1 / 60, K = 150, C = 2 * Math.sqrt(K) * 0.68;
function frames(sim, view, n, onCheck) {
  for (let f = 0; f < n; f++) {
    view.vel += ((view.target - view.angle) * K - view.vel * C) * DT; view.angle += view.vel * DT;
    sim.setAngle(view.angle); sim.step(); sim.events.length = 0;
    if (sim.allSealed()) return 'win';
    if (onCheck && f % 15 === 0 && onCheck()) return 'flag';
  }
  return 'ok';
}
function settle(sim, view, n) {
  for (let f = 0; f < n; f++) {
    view.vel += ((view.target - view.angle) * K - view.vel * C) * DT; view.angle += view.vel * DT;
    sim.setAngle(view.angle); sim.step(); sim.events.length = 0;
    if (sim.allSealed()) return 'win';
    if (f > 45 && Math.abs(view.target - view.angle) < 0.01 && sim.kineticEnergy() < 3e-5) break;
  }
  return sim.allSealed() ? 'win' : (sim.impossible() ? 'dead' : 'ok');
}
function tap(view, d) { view.target += d * HALF; view.vel += d * 1.5; }
function canWin(sim0, view0, depth) {
  let front = [{ sim: sim0, view: view0 }];
  for (let k = 0; k < depth; k++) {
    const next = [];
    for (const nd of front) for (const d of [-1, 1]) {
      const s = nd.sim.clone(), v = Object.assign({}, nd.view); tap(v, d);
      const r = settle(s, v, 260);
      if (r === 'win') return true;
      if (r === 'ok') next.push({ sim: s, view: v });
    }
    front = next.length > 24 ? next.filter((_, i) => i % Math.ceil(next.length / 24) === 0) : next;
  }
  return false;
}
const a = +process.argv[2], b = +process.argv[3], runs = +(process.argv[4] || 3), depth = +(process.argv[5] || 6);
let states = 0, misses = 0;
for (let i = a; i <= b; i++) {
  const def = L[i];
  let seed = 7 + i * 31;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let r = 0; r < runs; r++) {
    const sim = new Sim(def, { seed: 2000 + r }), view = { angle: 0, target: 0, vel: 0 };
    settle(sim, view, 200);
    let taps = '';
    for (let t = 0; t < 8; t++) {
      const d = rnd() < 0.5 ? -1 : 1; taps += d < 0 ? 'L' : 'R';
      tap(view, d);
      const res = settle(sim, view, 260);
      if (res !== 'ok' || sim.stranded()) break;
      if (t % 2 === 0) continue;
      states++;
      if (!canWin(sim.clone(), Object.assign({}, view), depth)) { misses++; console.log('POSSIBLE MISS', i + 1, def.name, taps); break; }
    }
  }
  console.log('level', i + 1, def.name, 'done');
}
console.log(JSON.stringify({ a, b, states, misses }));
