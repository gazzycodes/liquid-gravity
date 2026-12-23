/* Liquid Gravity - the in-game coach. From the board as it stands, it looks for a way to win
 * (taps made once the liquid settles). Fire and steam roll dice, so it searches the same board under
 * up to 3 different rolls: any win is a way; it says "no way" only when, under every roll, every board
 * reachable from here was tried and none wins. Otherwise `clear` says how many taps ahead were searched
 * in full, under every roll, without a win. Runs off the main thread; a new board cancels the old search. */
/* global importScripts, self */
var window = self; self.LG = self.LG || {};
// when the game builds this worker from one blob, the solver is already inside it
if (!self.LG.Solver) importScripts('sim.js', 'solver.js');
var job = 0;
function copy(o) { return typeof structuredClone === 'function' ? structuredClone(o) : null; }
self.onmessage = function (e) {
  var m = e.data;
  if (m.cancel) { job = 0; return; }
  if (!m.coach) return;
  var id = job = m.coach.id, t0 = Date.now(), limit = m.coach.ms || 90000, c = m.coach;
  var rolls = copy(c.snap) ? (c.rolls || 3) : 1, roll = 0, nodes = 0, proven = true, clear = 99, s = null;
  function start() {
    var snap = roll === rolls - 1 ? c.snap : copy(c.snap);
    if (roll > 0) snap.seed = (snap.seed ^ Math.imul(roll, 0x9e3779b9)) >>> 0;
    s = self.LG.Solver.Search.from(self.LG.Sim.fromSnapshot(snap), c.view, c.depth || 40, c.maxNodes || 600);
  }
  start();
  (function run() {
    if (job !== id) return;
    if (!s.done && Date.now() - t0 > limit) { self.postMessage({ id: id, timeout: true, nodes: nodes + s.nodes }); return; }
    if (!s.step(150)) {
      // how far it has got, about once a second, so the game can show it
      var now = Date.now();
      if (!run.last || now - run.last > 900) { run.last = now; self.postMessage({ id: id, progress: Math.min(0.99, (roll + s.progress()) / rolls) }); }
      setTimeout(run, 0); return;
    }
    var r = s.result || {}; nodes += s.nodes;
    if (r.par !== null && r.par !== undefined) { self.postMessage({ id: id, path: r.path, nodes: nodes, roll: roll }); return; }
    var p = !r.tooBig && !r.cut;
    proven = proven && p;
    if (!p) clear = Math.min(clear, r.tooBig ? s.depth - 1 : s.depth);
    roll++;
    if (roll < rolls) { start(); setTimeout(run, 0); return; }
    self.postMessage({ id: id, path: null, noWay: proven, clear: proven ? 0 : clear, nodes: nodes, rolls: rolls });
  })();
};
