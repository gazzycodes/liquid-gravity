// Takes "level sequence" pairs flagged MISS? by check_tree.js, rebuilds each state the same way
// (same clone order), then searches up to <depth> more taps for a win without a beam.
// Usage: node tools/check_deep.js <depth> <level> <seq> [<level> <seq> ...]
const path = require('path');
const Sim = require(path.join(__dirname, '../web/js/sim.js'));
const L = require(process.env.LEVELS ? path.resolve(process.env.LEVELS) : path.join(__dirname, '../web/js/levels.js'));
const HALF = Math.PI / 2, DT = 1 / 60, K = 150, C = 2 * Math.sqrt(K) * 0.68;
function move(sim, view, n) {
  let run = 0;
  for (let f = 0; f < n; f++) {
    view.vel += ((view.target - view.angle) * K - view.vel * C) * DT; view.angle += view.vel * DT;
    sim.setAngle(view.angle); sim.step(); sim.events.length = 0;
    if (sim.allSealed()) return 'win';
    if (f % 15 === 0) { run = sim.stranded() ? run + 15 : 0; if (run >= 105) return 'end'; }
    if (sim.impossible()) return 'drain';
    if (f > 60 && Math.abs(view.target - view.angle) < 0.01 && sim.kineticEnergy() < 3e-5) break;
  }
  return sim.stranded() ? 'end' : 'ok';
}
const depth = +process.argv[2], args = process.argv.slice(3);
for (let a = 0; a < args.length; a += 2) {
  const lv = +args[a] - 1, seq = args[a + 1], def = L[lv];
  let sim = new Sim(def, { seed: 1337 }), view = { angle: 0, target: 0, vel: 0 };
  move(sim, view, 200);
  for (const t of seq) { const d = t === 'L' ? -1 : 1; if (d > 0) sim.clone(); const s = sim.clone(), v = Object.assign({}, view); v.target += d * HALF; v.vel += d * 1.5; move(s, v, 300); sim = s; view = v; }
  let front = [{ sim, view, q: '' }], found = null, nodes = 0, ends = 0;
  for (let k = 0; k < depth && !found && front.length; k++) {
    const next = [];
    for (const nd of front) {
      for (const d of [-1, 1]) {
        const s = nd.sim.clone(), v = Object.assign({}, nd.view); v.target += d * HALF; v.vel += d * 1.5;
        const r = move(s, v, 300); nodes++;
        const q = nd.q + (d < 0 ? 'L' : 'R');
        if (r === 'win') { found = q; break; }
        if (r === 'end') ends++;
        if (r === 'ok') next.push({ sim: s, view: v, q });
      }
      if (found) break;
    }
    front = next;
  }
  console.log((found ? 'WINNABLE' : 'NO WIN') + ' ' + (lv + 1) + ' ' + def.name + ' ' + seq + (found ? ' then ' + found : ' within ' + depth) + ' nodes ' + nodes + ' cards-below ' + ends);
}
