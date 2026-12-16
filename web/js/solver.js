/* Liquid Gravity - level solver for the level maker.
 * Breadth-first search over left/right taps, letting the liquid settle after each tap the same
 * way tools/solve.js does, so a level the maker accepts has a proven route. It runs in small
 * steps (step(ms)) so it can live in a Web Worker or on the page between frames.
 */
(function (root) {
  'use strict';
  var HALF = Math.PI / 2, DT = 1 / 60, K = 150, C = 2 * Math.sqrt(K) * 0.68;
  var nodeSim = null;
  function Sim() { if (root.LG && root.LG.Sim) return root.LG.Sim; if (!nodeSim && typeof require === 'function') nodeSim = require('./sim.js'); return nodeSim; }

  function settle(sim, view, maxFrames) {
    for (var f = 0; f < maxFrames; f++) {
      view.vel += ((view.target - view.angle) * K - view.vel * C) * DT;
      view.angle += view.vel * DT;
      sim.setAngle(view.angle); sim.step(); sim.events.length = 0;
      if (sim.allSealed()) return 'win';
      if (f > 45 && Math.abs(view.target - view.angle) < 0.01 && sim.kineticEnergy() < 3e-5) break;
    }
    if (sim.allSealed()) return 'win';
    return sim.impossible() ? 'dead' : 'ok';
  }
  function key(sim, view) {
    var o = ((Math.round(view.target / HALF) % 4) + 4) % 4, g = {}, ks = [];
    for (var i = 0; i < sim.n; i++) {
      var kk = (Math.floor(sim.x[i] / 2) * 16 + Math.floor(sim.y[i] / 2)) * 4 + sim.t[i];
      if (g[kk] === undefined) { g[kk] = 0; ks.push(kk); }
      g[kk]++;
    }
    ks.sort(function (a, b) { return a - b; });
    var parts = [o, sim.cups.map(function (c) { return c.sealed ? 1 : 0; }).join('')];
    for (var j = 0; j < ks.length; j++) parts.push(ks[j] + ':' + Math.round(g[ks[j]] / 40));
    return parts.join(',');
  }

  // a search that can be advanced a little at a time
  function Search(def, maxDepth, maxNodes) {
    var S = Sim();
    this.maxDepth = maxDepth || 7; this.maxNodes = maxNodes || 700;
    this.nodes = 0; this.depth = 1; this.done = false; this.result = null;
    var sim = new S(def, { seed: 1337 }), view = { angle: 0, target: 0, vel: 0 };
    var r0 = settle(sim, view, 240);
    if (r0 === 'win') { this.done = true; this.result = { par: 0, path: '', note: 'solves itself' }; return; }
    this.frontier = [{ sim: sim, view: view, path: '' }];
    this.next = []; this.fi = 0; this.dir = 0;
    this.seen = {}; this.seen[key(sim, view)] = 1;
  }
  Search.prototype.progress = function () {
    if (this.done) return 1;
    var per = this.frontier.length ? (this.fi * 2 + this.dir) / (this.frontier.length * 2) : 0;
    return Math.min(0.99, Math.max((this.depth - 1 + per) / this.maxDepth, this.nodes / this.maxNodes));
  };
  // work for about `ms` milliseconds; returns true when finished
  Search.prototype.step = function (ms) {
    var t0 = Date.now();
    while (!this.done && Date.now() - t0 < ms) {
      if (this.fi >= this.frontier.length) {
        // end of a layer
        if (!this.next.length || this.depth >= this.maxDepth) { this.done = true; this.result = { par: null, nodes: this.nodes }; break; }
        this.frontier = this.next; this.next = []; this.fi = 0; this.dir = 0; this.depth++;
        continue;
      }
      var node = this.frontier[this.fi], d = this.dir ? 1 : -1;
      var s2 = node.sim.clone();
      var v2 = { angle: node.view.angle, target: node.view.target + d * HALF, vel: node.view.vel + d * 1.5 };
      var r = settle(s2, v2, 260); this.nodes++;
      var p = node.path + (d < 0 ? 'L' : 'R');
      if (this.dir) { this.dir = 0; this.fi++; node.sim = null; } else this.dir = 1;
      if (r === 'win') { this.done = true; this.result = { par: this.depth, path: p, nodes: this.nodes }; break; }
      if (r === 'dead') continue;
      var kk = key(s2, v2);
      if (this.seen[kk]) continue;
      this.seen[kk] = 1;
      this.next.push({ sim: s2, view: v2, path: p });
      if (this.nodes >= this.maxNodes) { this.done = true; this.result = { par: null, nodes: this.nodes, tooBig: true }; }
    }
    return this.done;
  };

  // Replays a route the way the search found it (same clones, same timing): true if it wins.
  function replay(def, path) {
    var S = Sim(), sim = new S(def, { seed: 1337 }), view = { angle: 0, target: 0, vel: 0 };
    var r = settle(sim, view, 240);
    if (r === 'win') return path === '';
    for (var i = 0; i < path.length; i++) {
      var d = path[i] === 'L' ? -1 : 1, s2 = sim.clone();
      if (d > 0) s2 = sim.clone();
      view = { angle: view.angle, target: view.target + d * HALF, vel: view.vel + d * 1.5 };
      r = settle(s2, view, 260); sim = s2;
      if (r === 'win') return i === path.length - 1;
      if (r === 'dead') return false;
    }
    return false;
  }

  // Plays the route live at a few tap speeds, with the game's own dead-end rule (a flag that
  // holds for 1.6 s). Returns false if the "No way through" card would show on a run that wins.
  function cardSafe(def, path) {
    var S = Sim();
    var gaps = [150, 220, 90];
    for (var g = 0; g < gaps.length; g++) {
      var sim = new S(def, { seed: 1337 }), view = { angle: 0, target: 0, vel: 0 }, run = 0, flagged = false, won = false, F = 0;
      var frames = function (n) {
        for (var f = 0; f < n; f++) {
          F++;
          view.vel += ((view.target - view.angle) * K - view.vel * C) * DT; view.angle += view.vel * DT;
          sim.setAngle(view.angle); sim.step(); sim.events.length = 0;
          if (sim.allSealed()) { won = true; return; }
          if (F % 15 === 0) { run = sim.stranded() ? run + 15 : 0; if (run >= 96) flagged = true; }
        }
      };
      frames(120);
      for (var i = 0; i < path.length && !won; i++) { var d = path[i] === 'L' ? -1 : 1; view.target += d * HALF; view.vel += d * 1.5; frames(gaps[g]); }
      if (!won) frames(600);
      if (won && flagged) return false;
    }
    return true;
  }

  var api = { Search: Search, replay: replay, cardSafe: cardSafe, settle: settle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.LG = root.LG || {}; root.LG.Solver = api; }
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this);
