// The in-game game over ("No taps can fill every cup from here") comes from the coach
// (web/js/coachworker.js): no win within 8 taps from the board as it stands. This check plays each
// level into stuck spots the way players do (the route too fast, too slow, random taps), asks the
// coach exactly as the game does, and whenever the coach says "no way", searches again deeper
// (10 taps, more nodes). A win found there is a wrong game over and must be 0.
// Usage: node tools/check_coach.js <from> <to> [levels file]
'use strict';
global.window = global; global.LG = {};
const path = require('path'), W = p => path.join(__dirname, '../web/js', p);
require(W('data.js'));
LG.Sim = require(W('sim.js'));
LG.Solver = require(W('solver.js'));
const LEVELS = require(process.env.LEVELS ? path.resolve(process.env.LEVELS) : W('levels.js'));
const HALF = Math.PI / 2, DT = 1 / 60, K = 150, C = 2 * Math.sqrt(K) * 0.68;
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// plays taps the way a person does: each after `gap` frames, then lets the board settle as the game waits
function play(def, taps, gap) {
  const sim = new LG.Sim(def, { seed: 1337 }), view = { angle: 0, target: 0, vel: 0 };
  const fr = n => { for (let f = 0; f < n; f++) { view.vel += ((view.target - view.angle) * K - view.vel * C) * DT; view.angle += view.vel * DT; sim.setAngle(view.angle); sim.step(); sim.events.length = 0; if (sim.allSealed()) return true; } return false; };
  if (fr(120)) return null;
  for (const ch of taps) { const d = ch === 'L' ? -1 : 1; view.target += d * HALF; view.vel += d * 1.5; if (fr(typeof gap === 'function' ? gap() : gap)) return null; }
  for (let f = 0, still = 0; f < 900; f++) {
    if (fr(1)) return null;
    still = Math.abs(view.target - view.angle) < 0.02 && sim.kineticEnergy() < 4e-5 ? still + 1 : 0;
    if (still > 30) break; // the game asks the coach after half a second of stillness
  }
  if (sim.impossible()) return null; // the game shows its own card for that
  return { sim, view };
}
function search(st, depth, nodes) {
  const s = LG.Solver.Search.from(st.sim.clone(), st.view, depth, nodes);
  while (!s.step(2000));
  return s;
}
const a = +(process.argv[2] || 0), b = +(process.argv[3] || LEVELS.length - 1);
let asked = 0, noWay = 0, wrong = 0, tooBig = 0, wins = 0, verifyBig = 0;
// STRIDE=n checks every nth board (the endless pool's boards are big, and each proof takes minutes)
const STRIDE = Math.max(1, +(process.env.STRIDE || 1));
for (let i = a; i <= b && i < LEVELS.length; i += STRIDE) {
  const def = LEVELS[i], R = rng(i * 7919 + 13), route = def.path || '';
  const randomTaps = n => Array.from({ length: n }, () => (R() < 0.5 ? 'L' : 'R')).join('');
  const tries = [
    { taps: route.slice(0, Math.max(1, route.length - 1)), gap: 40, why: 'route fast' },
    { taps: route, gap: 300, why: 'route slow' },
    { taps: randomTaps((def.par || 3) + 1), gap: () => 25 + Math.floor(R() * 260), why: 'random' }
  ];
  for (const t of tries) {
    const st = play(def, t.taps, t.gap); if (!st) continue;
    asked++;
    const s = search(st, 8, 600), r = s.result || {};
    if (r.par !== null && r.par !== undefined) { wins++; continue; }
    if (r.tooBig) { tooBig++; continue; }
    noWay++;
    const v = search(st, 10, 2000), vr = v.result || {};
    if (vr.par !== null && vr.par !== undefined) { wrong++; console.log('WRONG GAME OVER', i + 1, def.name, t.why, t.taps, 'deeper win', vr.path); }
    else if (vr.tooBig) verifyBig++;
    console.log('level', i + 1, def.name || '', t.why, t.taps, 'no way (coach nodes ' + s.nodes + ', deeper ' + v.nodes + (vr.tooBig ? ' too big' : '') + ')');
  }
  console.log('level', i + 1, 'done');
}
console.log(JSON.stringify({ a, b, asked, wins, noWay, wrongGameOver: wrong, coachGaveUp: tooBig, deeperGaveUp: verifyBig }));
