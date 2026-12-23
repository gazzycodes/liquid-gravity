// The in-game game over ("No taps can fill every cup from here") comes from the coach
// (web/js/coachworker.js) only when every board reachable from here was tried and none wins; when the
// search runs out of room it can still say "no way in the next N taps" on the Stuck bar. This check
// plays each level into stuck spots the way players do (the route too fast, too slow, random taps),
// asks the coach exactly as the game does, and checks each verdict with an exact search that merges
// no boards. wrongGameOver and wrongFar must be 0.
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
// every search starts from the coach's snapshot with the coach's random rolls (roll k as in
// js/coachworker.js); a clone would draw new random numbers, and on fire and steam boards that alone
// changes what happens
function search(st, depth, nodes, exact, roll) {
  if (!st.snap) st.snap = st.sim.snapshot();
  const snap = structuredClone(st.snap);
  if (roll) snap.seed = (snap.seed ^ Math.imul(roll, 0x9e3779b9)) >>> 0;
  const s = LG.Solver.Search.from(LG.Sim.fromSnapshot(snap), st.view, depth, nodes, exact);
  while (!s.step(2000));
  return s;
}
// the coach's verdict, worked out exactly as js/coachworker.js does (3 rolls)
function coach(st) {
  let proven = true, clear = 99, nodes = 0;
  for (let roll = 0; roll < 3; roll++) {
    const s = search(st, 40, 600, false, roll), r = s.result || {}; nodes += s.nodes;
    if (r.par !== null && r.par !== undefined) return { won: true, nodes };
    const p = !r.tooBig && !r.cut; proven = proven && p;
    if (!p) clear = Math.min(clear, r.tooBig ? s.depth - 1 : s.depth);
    // FAST: once one roll can't prove it, the game can't show a game over here, which is all the
    // standing rule is about; the 'no way in N taps' bar is then counted but not checked
    if (FAST && !proven) return { won: false, proven: false, clear, nodes, rough: true };
  }
  return { won: false, proven, clear: proven ? 0 : clear, nodes };
}

const a = +(process.argv[2] || 0), b = +(process.argv[3] || LEVELS.length - 1);
let roughFar = 0, asked = 0, wins = 0, gameOver = 0, wrong = 0, far = 0, wrongFar = 0, unknown = 0, verifyBig = 0, otherRoll = 0;
// STRIDE=n checks every nth board (the endless pool's boards are big, and each proof takes minutes)
const STRIDE = Math.max(1, +(process.env.STRIDE || 1));
// FAST=1 (big boards): every game over still gets the full exact search; a 'no way in N taps' bar
// gets a smaller exact search, and the unseen-roll sample is skipped
const FAST = !!process.env.FAST;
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
    const c = coach(st);
    if (c.won) { wins++; continue; }
    if (c.proven) {
      // a game over: search again with an exact key (half-tile bins, true counts), which merges nothing
      gameOver++;
      const v = search(st, 40, 4000, true, 0), vr = v.result || {};
      if (vr.par !== null && vr.par !== undefined) { wrong++; console.log('WRONG GAME OVER', i + 1, def.name, t.why, t.taps, 'exact search wins', vr.path); }
      else if (vr.tooBig) verifyBig++;
      // a roll the coach never saw: how often chance alone would have opened a way
      const o = FAST ? { result: {} } : search(st, 40, 1500, false, 7), or = o.result || {};
      if (or.par !== null && or.par !== undefined) { otherRoll++; console.log('OTHER ROLL WINS', i + 1, def.name, t.why, t.taps, or.path); }
      console.log('level', i + 1, def.name || '', t.why, t.taps, 'game over (coach nodes ' + c.nodes + ', exact ' + v.nodes + (vr.tooBig ? ' too big' : ' agrees') + ')');
    } else if (c.rough) { roughFar++;
    } else if (c.clear >= 6) {
      // "no way in the next N taps": an exact search to N taps must find no win either
      far++;
      // the game shows at most FAR_CAP taps (js/coach.js); the check proves what is shown
      c.clear = Math.min(c.clear, 12);
      const v = search(st, c.clear, FAST ? 1500 : 4000, true, 0), vr = v.result || {};
      if (vr.par !== null && vr.par !== undefined) { wrongFar++; console.log('WRONG FAR', i + 1, def.name, t.why, t.taps, 'clear', c.clear, 'exact wins', vr.path); }
      else if (vr.tooBig) verifyBig++;
      const o = FAST ? { result: {} } : search(st, c.clear, 1500, false, 7), or = o.result || {};
      if (or.par !== null && or.par !== undefined) { otherRoll++; console.log('OTHER ROLL WINS', i + 1, def.name, t.why, t.taps, 'clear', c.clear, or.path); }
      console.log('level', i + 1, def.name || '', t.why, t.taps, 'no way in ' + c.clear + ' (exact ' + v.nodes + (vr.tooBig ? ' too big' : ' agrees') + ')');
    } else unknown++;
  }
  console.log('level', i + 1, 'done');
}
console.log(JSON.stringify({ a, b, asked, wins, gameOver, wrongGameOver: wrong, far, wrongFar, unknown, exactGaveUp: verifyBig, otherRollWins: otherRoll, notGameOverUnchecked: roughFar }));
