// When the route is tapped faster than the liquid can pour, the card may rightly show.
// For each level given, find every such moment (tap gaps 20-80 frames) and search all tap
// sequences 6 deep from it. "wrong" must be 0: a win found there would make the card wrong.
const R = require('path').join(__dirname, '..');
const Sim = require(R + '/web/js/sim.js');
const L = require(R + '/web/js/levels.js');
const HALF = Math.PI / 2, DT = 1 / 60, K = 150, C = 2 * Math.sqrt(K) * 0.68;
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
let nodes = 0;
function anyWin(sim, view, depth) {
  if (depth === 0) return false;
  for (const d of [-1, 1]) {
    const s = sim.clone(), v = Object.assign({}, view); tap(v, d); nodes++;
    const r = settle(s, v, 300);
    if (r === 'win') return true;
    if (r === 'ok' && anyWin(s, v, depth - 1)) return true;
  }
  return false;
}
let cards = 0, wrong = 0;
for (const n of process.argv.slice(2).map(Number)) {
  const def = L[n - 1];
  for (const gap of [20, 30, 40, 50, 60, 80]) {
    const sim = new Sim(def, { seed: 1337 }), view = { angle: 0, target: 0, vel: 0 };
    let f = 0, run = 0, fired = false;
    const go = (k) => { for (let i = 0; i < k && !fired; i++, f++) {
      view.vel += ((view.target - view.angle) * K - view.vel * C) * DT; view.angle += view.vel * DT;
      sim.setAngle(view.angle); sim.step(); sim.events.length = 0;
      if (sim.allSealed()) return;
      if (f % 15 === 0) { if (sim.stranded()) { if (++run >= 7) fired = true; } else run = 0; }
    } };
    go(120);
    for (const t of def.path) { if (fired) break; view.target += (t === 'L' ? -1 : 1) * HALF; view.vel += (t === 'L' ? -1 : 1) * 1.5; go(gap); }
    if (!fired) go(900);
    if (!fired) continue;
    cards++;
    const w = anyWin(sim, view, 6);
    if (w) wrong++;
    console.log(n, def.name, 'gap', gap, 'card shows; win still possible:', w);
  }
}
console.log(JSON.stringify({ cards, wrong, nodes }));
