// Full tap-tree test of the "No way through" card (Sim.stranded).
// From each level's start every tap sequence up to <depth> taps is played out. During each move,
// stranded() is checked every 15 frames as the game does; a flag that holds for ~1.6 s ends the run.
// It reports:
//   FALSE END  - the card would have shown at a node from which some sequence still wins (must be 0)
//   MISS?      - a node near the top of the tree with no win below it and no card (to look at)
// Usage: node tools/check_tree.js <firstLevel> <lastLevel> [depth]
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
  // the game keeps checking while the player thinks: a flag on a still board ends the run
  return sim.stranded() ? 'end' : 'ok';
}
const a = +process.argv[2], b = +process.argv[3], D = +(process.argv[4] || 6);
let falseEnds = 0, misses = 0, ends = 0, nodes = 0;
for (let i = a; i <= b; i++) {
  const def = L[i];
  const report = [];
  // returns shortest number of further taps to a win in this subtree, or Infinity
  function explore(sim, view, seq, depth) {
    if (depth === D) return Infinity;
    let best = Infinity;
    for (const d of [-1, 1]) {
      const s = sim.clone(), v = Object.assign({}, view);
      v.target += d * HALF; v.vel += d * 1.5;
      const r = move(s, v, 300); nodes++;
      const q = seq + (d < 0 ? 'L' : 'R');
      let w;
      if (r === 'win') w = 1;
      else if (r === 'drain') w = Infinity;
      else {
        const sub = explore(s, v, q, depth + 1);
        w = sub + 1;
        if (r === 'end') { ends++; if (sub < Infinity) { falseEnds++; report.push('FALSE END ' + (i + 1) + ' ' + def.name + ' ' + q + ' (wins in ' + sub + ' more)'); } }
        else if (sub === Infinity && depth + 1 <= D - 4) { misses++; report.push('MISS? ' + (i + 1) + ' ' + def.name + ' ' + q); }
      }
      if (w < best) best = w;
    }
    return best;
  }
  const sim = new Sim(def, { seed: 1337 }), view = { angle: 0, target: 0, vel: 0 };
  move(sim, view, 200);
  const best = explore(sim, view, '', 0);
  report.forEach(l => console.log(l));
  console.log('level', i + 1, def.name, 'par', def.par || '', 'path', def.path, 'bestInTree', best);
}
console.log(JSON.stringify({ a, b, D, nodes, ends, falseEnds, misses }));
