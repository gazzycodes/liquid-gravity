// Runs every how-to and element demo headless, exactly as the game plays it, and checks that each
// one shows what its card says. Usage: node tools/check_demos.js
global.window = global;
var R = __dirname + '/../web/js/';
require(R + 'data.js'); LG.Sim = require(R + 'sim.js'); require(R + 'demo.js');
var M = LG.Sim.M, bad = 0;
function count(sim, m) { var n = 0; for (var i = 0; i < sim.mat.length; i++) if (sim.mat[i] === m) n++; return n; }
var CHECK = {
  turn: function (s, s0) { return s.cups.every(function (c) { return c.sealed; }); },
  cups: function (s) { return s.cups.every(function (c) { return c.sealed; }); },
  lava: function (s) { return s.cups.every(function (c) { return c.sealed; }); },
  gate: function (s, s0) { return s.cups.every(function (c) { return c.sealed; }) && count(s, M.GATE) === 0 && count(s0, M.GATE) > 0; },
  drain: function (s, s0) { return s.n < s0.n * 0.2; },
  oil: function (s) { var oy = 0, wy = 0, on = 0, wn = 0; for (var i = 0; i < s.n; i++) { if (s.t[i] === 1) { oy += s.y[i]; on++; } else { wy += s.y[i]; wn++; } } return oy / on < wy / wn - 1; },
  stone: function (s, s0) { return count(s, M.STONE) > count(s0, M.STONE) + 16; },
  wood: function (s, s0) { return count(s, M.WOOD) <= count(s0, M.WOOD) / 2 && count(s, M.WOOD) > 0; }, // the lava's plank burns, the water's stays
  ice: function (s, s0) { return count(s, M.ICE) < count(s0, M.ICE) && s.countTypes()[0] > 0; },
  salt: function (s, s0) { return count(s, M.SALT) === 0 && count(s0, M.SALT) > 0; }
};
Object.keys(LG.DEMOS).forEach(function (k) {
  var run = new LG.DemoRunner(k), s0 = run.sim.clone(), d = run.d, at = -1;
  while (run.f < d.frames) { run.tick(); if (at < 0 && CHECK[k] && CHECK[k](run.sim, s0)) at = run.f; }
  var ok = CHECK[k] ? CHECK[k](run.sim, s0) : false;
  if (!ok) bad++;
  console.log((ok ? 'ok   ' : 'FAIL ') + k + '  shown by frame ' + at + ' of ' + d.frames + (d.taps.length ? '  taps ' + d.taps.map(function (t) { return t[1] + '@' + t[0]; }).join(' ') : ''));
});
console.log('demos ' + Object.keys(LG.DEMOS).length + ' failed ' + bad);
process.exitCode = bad ? 1 : 0;
