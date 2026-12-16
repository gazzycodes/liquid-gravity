// Checks Sim.stranded(), the "No way through" test.
// 1) It must never fire on the way to a win: every level's solution is replayed at four tap timings.
// 2) Random tap runs find states where it fires; a search from each must find no win.
// Usage: node tools/check_stranded.js <firstLevel> <lastLevel> [randomRuns]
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
const a = +process.argv[2], b = +process.argv[3], runs = +(process.argv[4] || 4);
let falseOnRoute = 0, flagged = 0, confirmed = 0, refuted = 0;
for (let i = a; i <= b; i++) {
  const def = L[i];
  for (const [extra, quick] of [[0, 0], [25, 0], [70, 0], [8, 1]]) {
    const sim = new Sim(def, { seed: 1337 }), view = { angle: 0, target: 0, vel: 0 };
    let res = frames(sim, view, 120, () => sim.stranded());
    for (const t of def.path) { if (res !== 'ok') break; tap(view, t === 'L' ? -1 : 1); res = frames(sim, view, quick ? 50 : 150 + extra, () => sim.stranded()); }
    if (res === 'ok') res = frames(sim, view, 600, () => sim.stranded());
    if (res === 'flag') { falseOnRoute++; console.log('ON ROUTE FLAG', i + 1, def.name, extra, quick); }
  }
  let seed = 99 + i;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let r = 0; r < runs; r++) {
    const sim = new Sim(def, { seed: 1337 + r }), view = { angle: 0, target: 0, vel: 0 };
    settle(sim, view, 200);
    for (let t = 0; t < 10; t++) {
      tap(view, rnd() < 0.5 ? -1 : 1);
      const res = settle(sim, view, 260);
      if (res !== 'ok') break;
      if (sim.stranded()) {
        flagged++;
        if (canWin(sim.clone(), Object.assign({}, view), 5)) { refuted++; console.log('FLAG BUT WINNABLE', i + 1, def.name); }
        else confirmed++;
        break;
      }
    }
  }
  console.log('level', i + 1, def.name, 'done');
}
console.log(JSON.stringify({ a, b, falseOnRoute, flagged, confirmed, refuted }));
