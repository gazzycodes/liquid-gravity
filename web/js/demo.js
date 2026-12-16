/* Liquid Gravity - tiny live demos: the how-to-play pages and the card for each new element.
 * Each demo is a small room run by the real simulation, with taps on a fixed script, drawn on a
 * 2D canvas. tools/check_demos.js runs every script headless and checks that it shows what it says.
 */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  var HALF = Math.PI / 2, K = 150, C = 2 * Math.sqrt(K) * 0.68, DT = 1 / 60;

  // frames: how long one loop runs before it starts again. taps: [frame, 'L' or 'R'].
  var DEMOS = {
    turn: { frames: 300, taps: [[80, 'R']], cups: [{ fluid: 'water' }], map: [
      '##########',
      '#......###',
      '#......###',
      '#......###',
      '#......###',
      '#......11#',
      '#WWW...11#',
      '#WWW...###',
      '##########'] },
    cups: { frames: 360, taps: [[70, 'R'], [190, 'R']], cups: [{ fluid: 'water' }, { fluid: 'water' }], map: [
      '##########',
      '###22#####',
      '###22#####',
      '#........#',
      '#......###',
      '#......11#',
      '#WWWW..11#',
      '#WWWW..###',
      '#WWWW....#',
      '##########'] },
    drain: { frames: 330, taps: [], cups: [], map: [
      '##########',
      '#..WWW...#',
      '#..WWW...#',
      '#........#',
      '#........#',
      '#........#',
      '#........#',
      '####DD####',
      '##########'] },
    oil: { frames: 360, taps: [], cups: [], map: [
      '########',
      '#......#',
      '#WWWWWW#',
      '#WWWWWW#',
      '#OOOOOO#',
      '#OOOOOO#',
      '########'] },
    lava: { frames: 300, taps: [[80, 'R']], cups: [{ fluid: 'lava' }], map: [
      '##########',
      '#......###',
      '#......###',
      '#......###',
      '#......###',
      '#......11#',
      '#LLL...11#',
      '#LLL...###',
      '##########'] },
    stone: { frames: 270, taps: [], cups: [], map: [
      '##########',
      '#WW....LL#',
      '#WW....LL#',
      '###....###',
      '#........#',
      '#........#',
      '#........#',
      '##########'] },
    wood: { frames: 300, taps: [], cups: [], map: [
      '##########',
      '#.WW#LL..#',
      '#.WW#LL..#',
      '#.ww#ww..#',
      '#...#....#',
      '#...#....#',
      '#...#....#',
      '##########'] },
    ice: { frames: 300, taps: [], cups: [], map: [
      '##########',
      '#...LL...#',
      '#........#',
      '#........#',
      '#.IIIIII.#',
      '#.IIIIII.#',
      '#........#',
      '##########'] },
    salt: { frames: 270, taps: [], cups: [], map: [
      '##########',
      '#..WWWW..#',
      '#..WWWW..#',
      '#........#',
      '#........#',
      '###XXXX###',
      '#........#',
      '#........#',
      '##########'] },
    gate: { frames: 300, taps: [], cups: [{ fluid: 'water' }, { fluid: 'water' }], map: [
      '##########',
      '#WWW#WWW.#',
      '#WWW#WWW.#',
      '#AAA#....#',
      '#...#....#',
      '#...#g11g#',
      '#g22#g11g#',
      '#g22#gggg#',
      '#gggg....#',
      '##########'] }
  };
  Object.keys(DEMOS).forEach(function (k) { DEMOS[k].name = 'demo ' + k; });

  // runs one demo a frame at a time, the same way in the game and in the checks
  function Runner(key) { this.key = key; this.d = DEMOS[key]; this.reset(); }
  Runner.prototype.reset = function () {
    this.sim = new LG.Sim(this.d, { seed: 7 }); this.view = { angle: 0, target: 0, vel: 0 }; this.f = 0; this.taps = 0; this.lastTap = -99;
  };
  Runner.prototype.tick = function () {
    var d = this.d, v = this.view, f = this.f;
    for (var i = 0; i < d.taps.length; i++) if (d.taps[i][0] === f) {
      var dir = d.taps[i][1] === 'L' ? -1 : 1; v.target += dir * HALF; v.vel += dir * 1.5; this.taps++; this.lastTap = f;
    }
    v.vel += ((v.target - v.angle) * K - v.vel * C) * DT; v.angle += v.vel * DT;
    this.sim.setAngle(v.angle); this.sim.step(); this.sim.events.length = 0;
    this.f++;
  };
  // the next tap still to come in this loop, if any
  Runner.prototype.nextTap = function () {
    var d = this.d; for (var i = 0; i < d.taps.length; i++) if (d.taps[i][0] >= this.f) return d.taps[i];
    return null;
  };

  // ---------- drawing ----------
  var MCOL = {};
  function matColor(m, M) {
    if (m === M.WALL) return '#3a4468';
    if (m === M.GLASS) return 'rgba(170,220,255,0.5)';
    if (m === M.WOOD) return '#7a5232';
    if (m === M.STONE) return '#6d6a72';
    if (m === M.DRAIN) return '#4b2370';
    if (m === M.SALT) return '#f2d8e4';
    if (m === M.ICE) return '#cfefff';
    if (m >= M.GATE) return '#5ee0ff';
    if (m >= M.FILLED) return ['#2fb8ff', '#ffc94a', '#ff5a1f'][m - M.FILLED];
    return null;
  }
  var FCOL = ['#3fc3ff', '#ffd25e', '#ff6a2a'];

  function MiniView(canvas) { this.cv = canvas; this.run = null; this.raf = 0; this.acc = 0; this.last = 0; this.opts = {}; }
  MiniView.prototype.show = function (key, opts) {
    this.stop();
    if (!DEMOS[key]) return false;
    this.run = new Runner(key); this.opts = opts || {}; this.hold = 0;
    var self = this; this.last = 0;
    var loop = function (t) {
      if (!self.run) return;
      if (!self.last) self.last = t;
      self.acc += Math.min(0.1, (t - self.last) / 1000); self.last = t;
      while (self.acc >= DT) {
        self.acc -= DT;
        if (self.hold > 0) { self.hold--; if (!self.hold) self.run.reset(); continue; }
        self.run.tick();
        if (self.run.f >= self.run.d.frames) self.hold = 40;
      }
      self.draw();
      self.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    return true;
  };
  MiniView.prototype.stop = function () { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; this.run = null; };
  MiniView.prototype.draw = function () {
    var cv = this.cv, run = this.run, sim = run.sim, M = LG.Sim.M, S = LG.Sim.S;
    var dpr = root.devicePixelRatio || 1, cw = cv.clientWidth || 260, ch = cv.clientHeight || 200;
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
    var c = cv.getContext('2d'), W = sim.W, H = sim.H, k = Math.min(cw, ch) / Math.max(W, H) * 0.94;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, cw, ch);
    c.save();
    c.translate(cw / 2, ch / 2); c.rotate(run.view.angle); c.scale(k, k); c.translate(-W / 2, -H / 2);
    c.fillStyle = '#0b1024'; c.fillRect(0, 0, W, H);
    // cups: a soft glow that grows as they fill
    sim.cups.forEach(function (cup) {
      if (cup.sealed) return;
      var col = cup.fluid < 0 ? '232,244,255' : ['47,184,255', '255,201,74', '255,90,31'][cup.fluid];
      c.fillStyle = 'rgba(' + col + ',' + (0.12 + 0.25 * (cup.progress || 0)).toFixed(3) + ')';
      cup.tiles.forEach(function (p) { c.fillRect(p[0], p[1], 1, 1); });
      var r = cup.rect; c.strokeStyle = 'rgba(' + col + ',0.9)'; c.lineWidth = 0.08; c.setLineDash([0.25, 0.15]);
      c.strokeRect(r[0] + 0.06, r[1] + 0.06, r[2] - r[0] - 0.12, r[3] - r[1] - 0.12); c.setLineDash([]);
    });
    // solid things, from the fine grid so burning, melting and gates show as they happen
    var FW = sim.FW, mat = sim.mat, inv = 1 / S;
    for (var fy = 0; fy < sim.FH; fy++) for (var fx = 0; fx < FW; fx++) {
      var m = mat[fy * FW + fx]; if (!m) continue;
      var col2 = MCOL[m] || (MCOL[m] = matColor(m, M)); if (!col2) continue;
      if (m === M.WOOD && sim.burning[((fy / S) | 0) * W + ((fx / S) | 0)] > 0) col2 = '#ff7a2a';
      c.fillStyle = col2; c.fillRect(fx * inv, fy * inv, inv + 0.01, inv + 0.01);
    }
    for (var d = 0; d < sim.W * sim.H; d++) if (sim.tiles[d] === 'D') {
      var dx = d % W + 0.5, dy = ((d / W) | 0) + 0.5; c.strokeStyle = '#b06bff'; c.lineWidth = 0.1; c.beginPath(); c.arc(dx, dy, 0.28, 0, 7); c.stroke();
    }
    // liquid
    var X = sim.x, Y = sim.y, T = sim.t;
    for (var i = 0; i < sim.n; i++) { c.fillStyle = FCOL[T[i]]; c.beginPath(); c.arc(X[i], Y[i], 0.11, 0, 6.3); c.fill(); }
    c.restore();
    // a finger that shows each tap, on the side that turns the world that way
    var nt = run.nextTap(), show = null, ago = run.f - run.lastTap;
    if (nt && nt[0] - run.f < 45) show = { side: nt[1], t: 1 - (nt[0] - run.f) / 45, press: false };
    else if (ago >= 0 && ago < 22) show = { side: run.d.taps.filter(function (q) { return q[0] === run.lastTap; })[0][1], t: 1, press: true, ago: ago };
    if (show) {
      var hx = show.side === 'L' ? cw * 0.16 : cw * 0.84, hy = ch * 0.8, a = Math.min(1, show.t * 1.6);
      c.globalAlpha = a;
      if (show.press) { c.strokeStyle = 'rgba(255,255,255,' + (1 - show.ago / 22).toFixed(2) + ')'; c.lineWidth = 2; c.beginPath(); c.arc(hx, hy, 10 + show.ago * 1.4, 0, 7); c.stroke(); }
      c.fillStyle = 'rgba(255,255,255,0.92)'; c.beginPath(); c.arc(hx, hy + (show.press ? 0 : (1 - show.t) * 10), show.press ? 9 : 11, 0, 7); c.fill();
      c.font = '700 12px Outfit, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = 'rgba(255,255,255,0.95)'; c.fillText('Tap', hx, hy - 24);
      c.globalAlpha = 1;
    }
    // the taps and stars, for the page about par
    if (this.opts.hud) {
      var par = run.d.taps.length, taps = run.taps, done = sim.allSealed();
      c.font = '700 13px Outfit, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'top'; c.fillStyle = '#e8f4ff';
      c.fillText('Taps ' + taps + '  ·  Par ' + par, 8, 8);
      if (done) { c.textAlign = 'right'; c.fillStyle = '#ffcf4a'; c.fillText('★★★', cw - 8, 8); }
    }
  };

  // ---------- how to play ----------
  var PAGES = [
    { demo: 'turn', title: 'Tap to turn the world', text: 'Tap the left or right side of the screen. The whole world turns a quarter turn that way, and the liquid pours.' },
    { demo: 'cups', title: 'Fill every cup', text: 'A cup locks shut once it is full. Fill all of them, in any order, to finish the level.' },
    { demo: 'cups', hud: true, title: 'Fewer taps, more stars', text: 'Par is the fewest taps that work. Finish in par for three stars. There is no tap limit, so try things.' },
    { list: true, title: 'If you get stuck', text: '' }
  ];
  function HowTo(game) {
    this.game = game; this.page = 0; this.view = new MiniView(document.getElementById('howto-canvas'));
    var self = this;
    document.getElementById('btn-howto-next').onclick = function () { game.audio.click(); if (self.page < PAGES.length - 1) self.go(self.page + 1); else self.close(); };
    document.getElementById('btn-howto-skip').onclick = function () { game.audio.click(); self.close(); };
  }
  HowTo.prototype.open = function () {
    document.getElementById('overlay-howto').classList.add('show'); this.go(0);
  };
  HowTo.prototype.go = function (i) {
    var p = PAGES[i]; this.page = i;
    document.getElementById('howto-title').textContent = p.title;
    document.getElementById('howto-text').textContent = p.text;
    document.getElementById('howto-text').style.display = p.text ? '' : 'none';
    document.getElementById('howto-list').style.display = p.list ? '' : 'none';
    document.getElementById('howto-canvas').style.display = p.demo ? '' : 'none';
    if (p.demo) this.view.show(p.demo, { hud: p.hud }); else this.view.stop();
    var dots = ''; for (var k = 0; k < PAGES.length; k++) dots += '<i class="' + (k === i ? 'on' : '') + '"></i>';
    document.getElementById('howto-dots').innerHTML = dots;
    document.getElementById('btn-howto-next').textContent = i === PAGES.length - 1 ? 'Let’s play' : 'Next';
    document.getElementById('btn-howto-skip').style.visibility = i === PAGES.length - 1 ? 'hidden' : '';
  };
  HowTo.prototype.close = function () {
    var o = document.getElementById('overlay-howto'); if (!o.classList.contains('show')) return false;
    o.classList.remove('show'); this.view.stop();
    if (!this.game.save.howto) { this.game.save.howto = 1; this.game.saveNow(); }
    return true;
  };

  LG.DEMOS = DEMOS; LG.DemoRunner = Runner; LG.MiniView = MiniView; LG.HowTo = HowTo;
  if (typeof module !== 'undefined' && module.exports) module.exports = { DEMOS: DEMOS, Runner: Runner };
})(typeof window !== 'undefined' ? window : this);
