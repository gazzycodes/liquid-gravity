// Level solver: breadth-first search over left/right taps, letting the liquid settle
// after each tap the same way the game animates it. Prints the fewest taps (par).
// Usage: node tools/solve.js [levelIndex|all] [maxDepth]
'use strict';
const path = require('path');
const Sim = require(path.join(__dirname, '../web/js/sim.js'));
const LEVELS = require(process.env.LEVELS_FILE ? path.resolve(process.env.LEVELS_FILE) : path.join(__dirname, '../web/js/levels.js'));
const HALF = Math.PI / 2, DT = 1 / 60;

function settle(sim, view, maxFrames) {
  const k = 150, c = 2 * Math.sqrt(k) * 0.68;
  for (let f = 0; f < maxFrames; f++) {
    view.vel += ((view.target - view.angle) * k - view.vel * c) * DT;
    view.angle += view.vel * DT;
    sim.setAngle(view.angle);
    sim.step(); sim.events.length = 0;
    if (sim.allSealed()) return 'win';
    if (f > 45 && Math.abs(view.target - view.angle) < 0.01 && sim.kineticEnergy() < 3e-5) break;
  }
  if (sim.allSealed()) return 'win';
  return sim.impossible() ? 'dead' : 'ok';
}

function key(sim, view) {
  const o = ((Math.round(view.target / HALF) % 4) + 4) % 4;
  const g = new Map();
  for (let i = 0; i < sim.n; i++) {
    const kx = Math.floor(sim.x[i] / 2), ky = Math.floor(sim.y[i] / 2);
    const kk = (kx * 16 + ky) * 4 + sim.t[i];
    g.set(kk, (g.get(kk) || 0) + 1);
  }
  const parts = [o, sim.cups.map(c => c.sealed ? 1 : 0).join('')];
  [...g.keys()].sort((a, b) => a - b).forEach(kk => parts.push(kk + ':' + Math.round(g.get(kk) / 40)));
  return parts.join(',');
}

function solve(def, maxDepth) {
  const t0 = Date.now();
  const sim = new Sim(def, { seed: 1337 });
  const view = { angle: 0, target: 0, vel: 0 };
  const r0 = settle(sim, view, 240);
  if (r0 === 'win') return { par: 0, path: '', note: 'solves itself with no taps', ms: Date.now() - t0 };
  let frontier = [{ sim, view, path: '' }];
  const seen = new Set([key(sim, view)]);
  let nodes = 0, dead = 0, wins = [];
  for (let depth = 1; depth <= maxDepth; depth++) {
    const next = [];
    for (const node of frontier) {
      for (const dir of [-1, 1]) {
        const s2 = node.sim.clone();
        const v2 = { angle: node.view.angle, target: node.view.target + dir * HALF, vel: node.view.vel + dir * 1.5 };
        const r = settle(s2, v2, 260); nodes++;
        const p = node.path + (dir < 0 ? 'L' : 'R');
        if (r === 'win') { wins.push(p); continue; }
        if (r === 'dead') { dead++; continue; }
        const kk = key(s2, v2);
        if (seen.has(kk)) continue;
        seen.add(kk);
        next.push({ sim: s2, view: v2, path: p });
      }
    }
    if (wins.length) return { par: depth, path: wins.join(' '), nodes, dead, ms: Date.now() - t0 };
    frontier = next;
    if (!frontier.length) break;
  }
  return { par: null, nodes, dead, ms: Date.now() - t0 };
}

if (require.main === module) {
  const arg = process.argv[2] || 'all', maxDepth = +(process.argv[3] || 6);
  const idx = arg === 'all' ? LEVELS.map((_, i) => i) : arg.split(',').map(Number);
  for (const i of idx) {
    const r = solve(LEVELS[i], maxDepth);
    const s = new Sim(LEVELS[i], { seed: 1337 });
    console.log(JSON.stringify({ level: i + 1, name: LEVELS[i].name, setPar: LEVELS[i].par, ...r, particles: s.n, needs: s.cups.map(c => c.need) }));
  }
}
module.exports = { solve, settle };
