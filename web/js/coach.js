/* Liquid Gravity - the coach on the main thread. Once the board settles after a tap, it asks
 * coachworker.js whether any taps from here can still win. A way it finds powers the hint bulb;
 * a proof that none can win ends the level with a way back to the last tap that could. */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  function Coach(game) { this.game = game; this.w = null; this.id = 0; this.cur = null; this.prepare(); }
  // The worker is built from one blob holding the simulation, the solver and the coach, so it
  // needs no loading of its own (some WebViews don't serve scripts to workers).
  Coach.prototype.prepare = function () {
    if (this.src !== undefined || typeof fetch !== 'function' || typeof Blob !== 'function') return;
    var self = this; this.src = null;
    Promise.all(['js/sim.js', 'js/solver.js', 'js/coachworker.js'].map(function (u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u); return r.text(); }); }))
      .then(function (t) { self.src = URL.createObjectURL(new Blob(['var window = self; self.LG = {};\n' + t.join('\n;\n')], { type: 'text/javascript' })); })
      .catch(function () { self.src = false; });
  };
  Coach.prototype.worker = function () {
    if (this.w === null) {
      var self = this;
      this.prepare();
      if (this.src === null) return null; // still loading: ask again on the next still frame
      try {
        this.w = new Worker(this.src || 'js/coachworker.js');
        this.w.onmessage = function (e) { self.answer(e.data); };
        this.w.onerror = function (e) { try { console.warn('LG coach worker failed: ' + (e && e.message)); } catch (er) { } self.w = false; if (self.cur) { self.cur.state = 'off'; self.game.onCoach(self.cur); } };
      } catch (e) { this.w = false; }
    }
    return this.w;
  };
  // the board changed (a tap, an undo, a restart): whatever the coach knew no longer holds
  Coach.prototype.reset = function () {
    this.id++; this.cur = null;
    if (this.w) this.w.postMessage({ cancel: true });
  };
  Coach.prototype.ask = function (moves) {
    var g = this.game, w = this.worker();
    if (w === null) return;
    if (!w) { this.cur = { id: -1, moves: moves, state: 'off' }; return; }
    var id = ++this.id, v = g.view;
    this.cur = { id: id, moves: moves, state: 'busy', t0: Date.now() };
    try {
      w.postMessage({ coach: { id: id, snap: g.sim.snapshot(), view: { angle: v.angle, target: v.target, vel: v.vel }, depth: 40, maxNodes: 600, rolls: 3, ms: 420000 } });
    } catch (e) { this.cur.state = 'off'; }
  };
  Coach.prototype.answer = function (d) {
    var c = this.cur;
    if (!c || d.id !== c.id) return;
    if (d.progress !== undefined) { c.progress = d.progress; if (this.game.onCoachProgress) this.game.onCoachProgress(c); return; }
    c.nodes = d.nodes;
    if (d.path !== null && d.path !== undefined) { c.state = 'win'; c.path = d.path; }
    else if (d.noWay) c.state = 'noway';
    // "no way in the next N taps": the search merges boards that look alike, which is safe close by but
    // can hide a long way round further out (the release check found a 25-tap win under a 27), so N is
    // never shown above FAR_CAP
    else if (d.clear >= 6) { c.state = 'far'; c.clear = Math.min(d.clear, Coach.FAR_CAP); }
    else c.state = 'unknown';
    try { console.info('LG coach ' + c.state + ' ' + (c.path || '') + ' nodes ' + d.nodes + ' ms ' + (Date.now() - c.t0)); } catch (e) { }
    this.game.onCoach(c);
  };
  Coach.FAR_CAP = 12;
  LG.Coach = Coach;
})(typeof window !== 'undefined' ? window : this);
