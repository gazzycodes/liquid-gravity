/* Liquid Gravity - the in-game coach. From the board as it stands, it looks for a way to win
 * (taps made once the liquid settles). It says "no way" only when every board reachable from here
 * has been tried and none wins; otherwise it reports how many taps ahead it searched in full. Runs off the main thread; a new board from the game cancels the old search. */
/* global importScripts, self */
var window = self; self.LG = self.LG || {};
// when the game builds this worker from one blob, the solver is already inside it
if (!self.LG.Solver) importScripts('sim.js', 'solver.js');
var job = 0;
self.onmessage = function (e) {
  var m = e.data;
  if (m.cancel) { job = 0; return; }
  if (!m.coach) return;
  var id = job = m.coach.id, t0 = Date.now(), limit = m.coach.ms || 90000;
  var sim = self.LG.Sim.fromSnapshot(m.coach.snap);
  var s = self.LG.Solver.Search.from(sim, m.coach.view, m.coach.depth || 40, m.coach.maxNodes || 600);
  (function run() {
    if (job !== id) return;
    if (!s.done && Date.now() - t0 > limit) { self.postMessage({ id: id, timeout: true, nodes: s.nodes }); return; }
    if (!s.step(150)) { setTimeout(run, 0); return; }
    var r = s.result || {};
    var won = r.par !== null && r.par !== undefined;
    // noWay is a proof: every board reachable from here was tried (or the liquid is already sealed off)
    // and none wins. Otherwise `clear` says how many taps ahead were searched in full without a win.
    var proven = !won && !r.tooBig && !r.cut;
    self.postMessage({ id: id, path: won ? r.path : null, noWay: proven, tooBig: !!r.tooBig, clear: won || proven ? 0 : (r.tooBig ? s.depth - 1 : s.depth), nodes: s.nodes });
  })();
};
