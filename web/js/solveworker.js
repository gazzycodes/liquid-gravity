/* Liquid Gravity - runs the level maker's solver off the main thread. */
/* global importScripts, self */
var window = self; self.LG = self.LG || {};
importScripts('sim.js', 'solver.js');
self.onmessage = function (e) {
  var s = new self.LG.Solver.Search(e.data.def, 7, 700), last = 0;
  while (!s.step(200)) {
    var p = s.progress(); if (p - last > 0.02) { last = p; self.postMessage({ progress: p }); }
  }
  self.postMessage({ progress: 1 }); self.postMessage({ result: s.result });
};
