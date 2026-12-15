/* Liquid Gravity - game flow, input, juice, screens */
(function (root) {
  'use strict';
  var LG = root.LG;
  var Sim = LG.Sim;
  var HALF_PI = Math.PI / 2;
  var STEP = 1 / 60;

  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  // ---------- save ----------
  var SAVE_KEY = 'liquid-gravity-save-v1';
  function loadSave() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { }
    s = s || {};
    s.best = s.best || {}; s.stars = s.stars || {}; s.daily = s.daily || {};
    if (s.sound === undefined) s.sound = true;
    if (s.music === undefined) s.music = true;
    if (s.haptics === undefined) s.haptics = true;
    s.unlocked = s.unlocked || 1;
    return s;
  }
  function saveSave(s) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) { } }

  // ---------- level transforms for the daily level ----------
  function mirrorMap(map) { return map.map(function (r) { return r.split('').reverse().join(''); }); }
  function dayIndex(d) {
    d = d || new Date();
    var start = Date.UTC(2026, 11, 1), now = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.floor((now - start) / 86400000) + 1;
  }
  function dailyLevel(n) {
    var pool = LG.LEVELS.filter(function (l) { return l.daily !== false && l.par >= 2; });
    var base = pool[(n * 7 + 3) % pool.length];
    // mirrored on alternate days: same par (left and right taps swap), fresh look
    var map = base.map.slice();
    if (Math.floor(n / pool.length) % 2 === (n & 1)) map = mirrorMap(map);
    return { name: 'Daily drop #' + n, chapter: base.chapter, par: base.par, cups: base.cups, map: map, daily: n, hint: 'Same level for everyone today. Beat the par, then share your taps.' };
  }

  // ---------- haptics ----------
  function haptic(ms, strength) {
    if (!LG.game || !LG.game.save.haptics) return;
    try {
      if (root.AndroidBridge && root.AndroidBridge.haptic) root.AndroidBridge.haptic(ms, strength || 120);
      else if (navigator.vibrate) navigator.vibrate(ms);
    } catch (e) { }
  }
  function hapticPattern(t, a) {
    if (!LG.game || !LG.game.save.haptics) return;
    try {
      if (root.AndroidBridge && root.AndroidBridge.hapticPattern) root.AndroidBridge.hapticPattern(t.join(','), a.join(','));
      else if (navigator.vibrate) navigator.vibrate(t);
    } catch (e) { }
  }

  var TITLE_LEVEL = {
    name: 'title', chapter: 0, cups: [],
    map: [
      '################',
      '#..............#',
      '#..............#',
      '#...WWW........#',
      '#...WWW...OOO..#',
      '#...WWW...OOO..#',
      '#....####......#',
      '#..............#',
      '#..............#',
      '#......####....#',
      '#..LL..........#',
      '#..LL.....WWW..#',
      '#..........WW..#',
      '#..............#',
      '#..............#',
      '################'
    ]
  };

  function Game() {
    LG.game = this;
    this.save = loadSave();
    this.canvas = $('gl'); this.hud = $('hud2d'); this.hctx = this.hud.getContext('2d');
    this.audio = new LG.Audio(); this.audio.enabled = this.save.sound; this.audio.music = this.save.music;
    this.fx = new LG.FX();
    try { this.renderer = new LG.Renderer(this.canvas); }
    catch (e) { this.fatal(e.message); return; }
    this.time = 0; this.acc = 0; this.state = 'title';
    this.view = { angle: 0, target: 0, vel: 0, scale: 40, ox: 0, oy: 0, cx: 8, cy: 8, pulse: 0 };
    this.renderScale = Math.min(root.devicePixelRatio || 1, 2);
    this.frameTimes = [];
    this.bindUI();
    this.resize();
    root.addEventListener('resize', this.resize.bind(this));
    this.startTitle();
    this.last = performance.now();
    this.running = true;
    var self = this;
    this._loop = function (ts) { self.frame(ts); };
    setTimeout(function () {
      var ft = self.frameTimes, avg = ft.length ? ft.reduce(function (a, b) { return a + b; }, 0) / ft.length : 0;
      console.info('LG started: ' + self.renderer.info + ', ' + (avg ? Math.round(1 / avg) : '?') + ' fps, scale ' + self.renderScale.toFixed(2));
    }, 6000);
    requestAnimationFrame(this._loop);
  }

  Game.prototype.fatal = function (msg) {
    var el = $('fatal'); el.textContent = 'This phone could not start the graphics engine. ' + msg; el.style.display = 'block';
  };

  Game.prototype.resize = function () {
    var w = root.innerWidth, h = root.innerHeight, rs = this.renderScale;
    this.cssW = w; this.cssH = h;
    this.renderer.resize(Math.round(w * rs), Math.round(h * rs));
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    var hd = Math.min(root.devicePixelRatio || 1, 2);
    this.hud.width = Math.round(w * hd); this.hud.height = Math.round(h * hd);
    this.hud.style.width = w + 'px'; this.hud.style.height = h + 'px';
    this.hudScale = hd;
    this.layout();
  };

  Game.prototype.layout = function () {
    if (!this.sim) return;
    var W = this.renderer.w, H = this.renderer.h, rs = this.renderScale;
    var size = Math.max(this.sim.W, this.sim.H);
    var top = this.state === 'title' ? 0.18 : 0.12, bottom = this.state === 'title' ? 0.3 : 0.16;
    var availH = H * (1 - top - bottom), availW = W * 0.94;
    this.baseScale = Math.min(availW, availH) / size;
    this.view.ox = W / 2; this.view.oy = H * (top + (1 - top - bottom) / 2);
    this.view.cx = this.sim.W / 2; this.view.cy = this.sim.H / 2;
  };

  // ---------- flow ----------
  Game.prototype.loadSim = function (def) {
    this.def = def;
    this.sim = new Sim(def, { seed: 1337 });
    this.fx.clear();
    this.view.angle = this.view.target = 0; this.view.vel = 0; this.view.pulse = 0;
    this.taps = 0; this.ended = false; this.failT = 0; this.winT = 0; this.acc = 0;
    this.cupSteps = this.sim.cups.map(function () { return 0; });
    this.renderer.theme = LG.THEMES[def.chapter || 0];
    this.layout();
    if (this.audio.ctx) this.audio.startPad(this.renderer.theme.chord);
  };

  Game.prototype.show = function (id) {
    ['screen-title', 'screen-levels', 'hud', 'overlay-result', 'overlay-settings'].forEach(function (s) {
      $(s).classList.toggle('show', s === id || (id === 'overlay-result' && s === 'hud'));
    });
    document.body.classList.toggle('playing', id === 'hud');
  };

  Game.prototype.startTitle = function () {
    this.state = 'title'; this.mode = null;
    this.loadSim(TITLE_LEVEL);
    this.titleT = 0;
    this.show('screen-title');
    var total = 0; for (var k in this.save.stars) total += this.save.stars[k];
    $('title-stars').textContent = total + ' / ' + LG.LEVELS.length * 3;
    var dn = dayIndex();
    $('daily-sub').textContent = this.save.daily[dn] ? 'Done in ' + this.save.daily[dn] + ' taps' : 'New level today';
  };

  Game.prototype.showLevels = function () {
    this.state = 'levels';
    if (!this.sim || this.def !== TITLE_LEVEL) this.loadSim(TITLE_LEVEL);
    this.show('screen-levels');
    var wrap = $('level-grid'); wrap.innerHTML = '';
    var self = this;
    LG.THEMES.forEach(function (th, ci) {
      var lv = LG.LEVELS.map(function (l, i) { return { l: l, i: i }; }).filter(function (o) { return o.l.chapter === ci; });
      if (!lv.length) return;
      var sec = document.createElement('div'); sec.className = 'chapter'; sec.style.setProperty('--accent', th.css);
      var h = document.createElement('h3'); h.textContent = th.name; sec.appendChild(h);
      var grid = document.createElement('div'); grid.className = 'grid';
      lv.forEach(function (o) {
        var b = document.createElement('button'); b.className = 'lvl';
        var locked = o.i + 1 > self.save.unlocked;
        if (locked) b.classList.add('locked');
        var st = self.save.stars[o.i] || 0;
        b.innerHTML = '<span class="num">' + (o.i + 1) + '</span><span class="st">' + [0, 1, 2].map(function (k) { return '<i class="' + (k < st ? 'on' : '') + '"></i>'; }).join('') + '</span>';
        b.onclick = function () { if (locked) { self.audio.thud(0); haptic(20, 60); b.classList.add('shake'); setTimeout(function () { b.classList.remove('shake'); }, 400); return; } self.audio.click(); self.playLevel(o.i); };
        grid.appendChild(b);
      });
      sec.appendChild(grid); wrap.appendChild(sec);
    });
  };

  Game.prototype.playLevel = function (i) {
    this.mode = 'level'; this.levelIndex = i;
    this.state = 'play';
    this.loadSim(LG.LEVELS[i]);
    this.show('hud');
    this.updateHud();
    this.toast(this.def.hint, 3800);
  };

  Game.prototype.playDaily = function () {
    this.mode = 'daily'; this.state = 'play';
    var n = dayIndex();
    this.loadSim(dailyLevel(n));
    this.show('hud'); this.updateHud(); this.toast(this.def.hint, 3800);
  };

  Game.prototype.restart = function () {
    if (this.state !== 'play' && this.state !== 'result') return;
    this.audio.whoosh(-1);
    this.state = 'play';
    this.loadSim(this.def);
    this.show('hud'); this.updateHud();
  };

  Game.prototype.nextLevel = function () {
    if (this.mode === 'level' && this.levelIndex + 1 < LG.LEVELS.length) this.playLevel(this.levelIndex + 1);
    else this.showLevels();
  };

  Game.prototype.updateHud = function () {
    $('hud-title').textContent = this.mode === 'daily' ? this.def.name : (this.levelIndex + 1) + ' · ' + this.def.name;
    $('hud-taps').textContent = this.taps;
    $('hud-par').textContent = 'par ' + (this.def.par || '?');
    $('hud-taps').classList.toggle('over', this.def.par && this.taps > this.def.par);
    document.documentElement.style.setProperty('--accent', this.renderer.theme.css);
  };

  Game.prototype.toast = function (text, ms) {
    var t = $('toast'); if (!text) return;
    t.textContent = text; t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(function () { t.classList.remove('show'); }, ms || 2500);
  };

  // ---------- input ----------
  Game.prototype.bindUI = function () {
    var self = this;
    var unlockAudio = function () { self.audio.init(); if (self.audio.ctx && self.renderer) self.audio.startPad(self.renderer.theme.chord); };
    document.addEventListener('pointerdown', unlockAudio, true);

    this.canvas.addEventListener('pointerdown', function (e) {
      if (self.state !== 'play' || self.ended) return;
      e.preventDefault();
      var dir = e.clientX < self.cssW / 2 ? -1 : 1;
      self.turn(dir, e.clientX, e.clientY);
    });
    root.addEventListener('keydown', function (e) {
      if (self.state !== 'play' || self.ended) return;
      if (e.key === 'ArrowLeft' || e.key === 'a') self.turn(-1);
      if (e.key === 'ArrowRight' || e.key === 'd') self.turn(1);
      if (e.key === 'r') self.restart();
    });

    $('btn-play').onclick = function () { self.audio.click(); var i = Math.min(self.save.unlocked, LG.LEVELS.length) - 1; self.playLevel(i); };
    $('btn-levels').onclick = function () { self.audio.click(); self.showLevels(); };
    $('btn-daily').onclick = function () { self.audio.click(); self.playDaily(); };
    $('btn-levels-back').onclick = function () { self.audio.click(); self.startTitle(); };
    $('btn-hud-back').onclick = function () { self.audio.click(); if (self.mode === 'daily') self.startTitle(); else self.showLevels(); };
    $('btn-hud-restart').onclick = function () { self.audio.click(); self.restart(); };
    $('btn-res-next').onclick = function () { self.audio.click(); if (self.mode === 'daily') self.startTitle(); else self.nextLevel(); };
    $('btn-res-replay').onclick = function () { self.audio.click(); self.restart(); };
    $('btn-res-share').onclick = function () { self.audio.click(); self.share(); };
    $('btn-settings').onclick = function () { self.audio.click(); self.openSettings(); };
    $('btn-settings-close').onclick = function () { self.audio.click(); $('overlay-settings').classList.remove('show'); };
    [['set-sound', 'sound'], ['set-music', 'music'], ['set-haptics', 'haptics']].forEach(function (p) {
      $(p[0]).onclick = function () {
        self.save[p[1]] = !self.save[p[1]]; saveSave(self.save); self.refreshSettings();
        if (p[1] === 'sound') self.audio.setEnabled(self.save.sound);
        if (p[1] === 'music') self.audio.setMusic(self.save.music);
        if (p[1] === 'haptics' && self.save.haptics) haptic(30, 150);
        self.audio.click();
      };
    });
  };

  Game.prototype.openSettings = function () { this.refreshSettings(); $('overlay-settings').classList.add('show'); };
  Game.prototype.refreshSettings = function () {
    $('set-sound').classList.toggle('on', this.save.sound);
    $('set-music').classList.toggle('on', this.save.music);
    $('set-haptics').classList.toggle('on', this.save.haptics);
  };

  Game.prototype.turn = function (dir, sx, sy) {
    this.view.target += dir * HALF_PI;
    this.view.vel += dir * 1.5;
    this.view.pulse = 1;
    this.taps++;
    this.updateHud();
    var hint = $('tap-hint-' + (dir > 0 ? 'r' : 'l')); hint.classList.remove('flash'); void hint.offsetWidth; hint.classList.add('flash');
    this.audio.whoosh(dir);
    haptic(14, 110);
    if (this.def.par && this.taps === this.def.par + 1) $('hud-taps').classList.add('bump');
  };

  // ---------- main loop ----------
  Game.prototype.frame = function (ts) {
    if (!this.running) return;
    requestAnimationFrame(this._loop);
    var dt = Math.min(0.05, Math.max(0.001, (ts - this.last) / 1000)); this.last = ts;
    this.time += dt;
    this.trackPerf(dt);
    var v = this.view;

    if (this.state === 'title' || this.state === 'levels') {
      this.titleT += dt;
      if (this.titleT > 2.8) { this.titleT = 0; v.target += (Math.random() < 0.5 ? -1 : 1) * HALF_PI; v.pulse = 1; }
    }
    // spring toward target angle with a little overshoot
    var k = 150, c = 2 * Math.sqrt(k) * 0.68;
    v.vel += ((v.target - v.angle) * k - v.vel * c) * dt;
    v.angle += v.vel * dt;
    v.pulse = Math.max(0, v.pulse - dt * 2.2);
    v.scale = this.baseScale * (1 - 0.045 * Math.sin(Math.PI * (1 - v.pulse)) * (v.pulse > 0 ? 1 : 0));

    var sim = this.sim;
    sim.setAngle(v.angle);
    if (this.state !== 'paused') {
      this.acc += dt;
      var steps = 0;
      while (this.acc >= STEP && steps < 3) { sim.step(); this.handleEvents(); this.acc -= STEP; steps++; }
      if (steps === 3) this.acc = 0;
    }
    var gx = Math.sin(v.angle), gy = Math.cos(v.angle);
    this.fx.update(dt, gx, gy);
    if (this.state === 'play' || this.state === 'result') this.checkEnd(dt);
    this.renderer.render(sim, v, this.fx, this.time, dt);
    this.frameNo = (this.frameNo || 0) + 1;
    if (this.frameNo === 40 || this.frameNo === 80) this.checkGraphics();
    this.drawHud2d();
  };

  // If the screen comes out black, fall back to 8-bit buffers once.
  Game.prototype.checkGraphics = function () {
    var d = this.renderer.diagnose();
    console.info('LG graphics check ' + this.frameNo + ': ' + JSON.stringify(d));
    if (this.frameNo === 40 && d.scene === 0 && this.renderer.halfFloat) { this.renderer.safeMode(); console.info('LG switched to 8-bit buffers'); }
  };

  Game.prototype.trackPerf = function (dt) {
    var ft = this.frameTimes; ft.push(dt); if (ft.length > 90) ft.shift();
    if (ft.length < 90 || this.time < 4) return;
    var avg = ft.reduce(function (a, b) { return a + b; }, 0) / ft.length;
    if (avg > 0.024 && this.renderScale > 1.1) {
      this.renderScale = Math.max(1, this.renderScale - 0.35); ft.length = 0; this.resize();
    }
  };

  Game.prototype.screenPan = function (x, y) {
    var p = this.renderer.worldToScreen(this.view, x, y);
    return clamp((p[0] / this.renderer.w) * 2 - 1, -1, 1) * 0.7;
  };

  Game.prototype.handleEvents = function () {
    var sim = this.sim, fx = this.fx, ev = sim.events, self = this;
    var gxw = Math.sin(this.view.angle), gyw = Math.cos(this.view.angle);
    var FC = LG.FLUID_COLORS, cols = [FC.water.light, FC.oil.light, FC.lava.light];
    var nSplash = 0;
    for (var i = 0; i < ev.length; i++) {
      var e = ev[i], k;
      switch (e.type) {
        case 'splash':
          if (nSplash++ > 6) break;
          for (k = 0; k < 3; k++) {
            var sp = 1.5 + Math.random() * 3 * Math.min(1, e.v * 10);
            fx.spawn({ x: e.x, y: e.y, vx: (e.nx + (Math.random() - 0.5) * 1.4) * sp, vy: (e.ny + (Math.random() - 0.5) * 1.4) * sp, life: 0.35 + Math.random() * 0.3, size: 0.045 + Math.random() * 0.04, color: cols[e.fluid], alpha: 0.9, grav: 22, drag: 1, kind: 1 });
          }
          if (this.state === 'play') this.audio.drip(e.v, this.screenPan(e.x, e.y), e.fluid);
          break;
        case 'drain':
          if (Math.random() < 0.3) fx.spawn({ x: e.x, y: e.y, vx: (Math.random() - 0.5), vy: (Math.random() - 0.5), life: 0.6, size: 0.12, color: [0.6, 0.3, 1.0], alpha: 0.8, kind: 4, drag: 2 });
          break;
        case 'stone':
          for (k = 0; k < 2; k++) fx.spawn({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3, life: 0.5 + Math.random() * 0.4, size: 0.05, color: [1.0, 0.55, 0.15], alpha: 1.2, grav: 18, drag: 1.5, kind: 1 });
          this.audio.sizzle(this.screenPan(e.x, e.y));
          if (Math.random() < 0.2) haptic(8, 60);
          break;
        case 'steam':
          fx.spawn({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 0.8 - gxw * 1.2, vy: (Math.random() - 0.5) * 0.8 - gyw * 1.2, life: 1.0 + Math.random() * 0.8, size: 0.25, grow: 0.5, color: [0.55, 0.6, 0.68], alpha: 0.55, drag: 1.2, kind: 2 });
          break;
        case 'flame':
        case 'fire':
          fx.spawn({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 0.6 - gxw * 1.5, vy: (Math.random() - 0.5) * 0.6 - gyw * 1.5, life: 0.5 + Math.random() * 0.4, size: 0.22, grow: -0.25, color: [1.0, 0.42 + Math.random() * 0.25, 0.08], alpha: 1.1, drag: 1, kind: 0 });
          if (Math.random() < 0.35) fx.spawn({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 2 - gxw * 2.5, vy: (Math.random() - 0.5) * 2 - gyw * 2.5, life: 0.9, size: 0.035, color: [1, 0.75, 0.3], alpha: 1.4, drag: 0.8, kind: 1 });
          if (e.type === 'flame') this.audio.crackle(this.screenPan(e.x, e.y));
          break;
        case 'ignite':
          this.audio.crackle(this.screenPan(e.x, e.y)); haptic(18, 90);
          break;
        case 'burnt':
          for (k = 0; k < 6; k++) fx.spawn({ x: e.x + (Math.random() - 0.5) * 0.8, y: e.y + (Math.random() - 0.5) * 0.8, vx: (Math.random() - 0.5) * 1.2 - gxw, vy: (Math.random() - 0.5) * 1.2 - gyw, life: 1.4, size: 0.3, grow: 0.4, color: [0.25, 0.22, 0.24], alpha: 0.6, drag: 1, kind: 2 });
          for (k = 0; k < 10; k++) fx.spawn({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, life: 0.7, size: 0.04, color: [1, 0.6, 0.2], alpha: 1.5, grav: 10, drag: 1.5, kind: 1 });
          this.audio.thud(this.screenPan(e.x, e.y)); haptic(30, 140);
          break;
        case 'absorb':
          fx.spawn({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, life: 0.8, size: 0.14, color: cols[e.fluid], alpha: 1.2, drag: 2, kind: 4 });
          break;
        case 'seal':
          var cup = sim.cups.filter(function (c) { return c.id === e.cup; })[0];
          var col = LG.cupColor(e.fluid);
          fx.spawn({ x: e.x, y: e.y, life: 0.9, size: 0.6, grow: 6, color: col, alpha: 1.2, drag: 0, kind: 3 });
          fx.spawn({ x: e.x, y: e.y, life: 1.2, size: 0.4, grow: 3.5, color: [1, 1, 1], alpha: 0.7, drag: 0, kind: 3 });
          for (k = 0; k < 26; k++) {
            var a = Math.random() * Math.PI * 2, s2 = 2 + Math.random() * 5;
            fx.spawn({ x: e.x, y: e.y, vx: Math.cos(a) * s2, vy: Math.sin(a) * s2, life: 0.8 + Math.random() * 0.6, size: 0.1 + Math.random() * 0.12, color: k % 3 ? col : [1, 1, 1], alpha: 1.4, drag: 2.5, kind: 4 });
          }
          var p = this.renderer.worldToScreen(this.view, e.x, e.y);
          this.renderer.addWave(p[0] / this.renderer.w, 1 - p[1] / this.renderer.h, 1.4);
          this.audio.seal(this.screenPan(e.x, e.y));
          hapticPattern([0, 25, 50, 40], [0, 160, 0, 255]);
          break;
      }
    }
    ev.length = 0;
    // cup filling ticks
    sim.cups.forEach(function (c, ci) {
      if (c.sealed) return;
      var st = Math.floor(c.progress * 8);
      if (st > self.cupSteps[ci]) { self.cupSteps[ci] = st; self.audio.fillTick(st, c.fluid, self.screenPan(c.cx, c.cy)); haptic(6, 50); }
    });
  };

  Game.prototype.checkEnd = function (dt) {
    var sim = this.sim;
    if (this.ended) return;
    if (sim.allSealed()) {
      this.winT += dt;
      if (this.winT > 0.7) this.win();
      return;
    }
    if (sim.impossible()) { this.failT += dt; if (this.failT > 1.4) this.lose(); }
    else this.failT = 0;
  };

  Game.prototype.starsFor = function (taps) {
    var par = this.def.par || taps;
    return taps <= par ? 3 : (taps <= par + 2 ? 2 : 1);
  };

  Game.prototype.win = function () {
    this.ended = true; this.state = 'result';
    var stars = this.starsFor(this.taps), self = this, i = this.levelIndex;
    if (this.mode === 'level') {
      var prev = this.save.best[i];
      if (prev === undefined || this.taps < prev) this.save.best[i] = this.taps;
      this.save.stars[i] = Math.max(this.save.stars[i] || 0, stars);
      this.save.unlocked = Math.max(this.save.unlocked, i + 2);
    } else if (this.mode === 'daily') {
      var dn = this.def.daily;
      if (!this.save.daily[dn] || this.taps < this.save.daily[dn]) this.save.daily[dn] = this.taps;
    }
    saveSave(this.save);
    this.audio.win();
    hapticPattern([0, 30, 60, 30, 60, 60], [0, 120, 0, 180, 0, 255]);
    var titles = ['Poured!', 'Nice flow!', 'Perfect pour!'];
    $('res-title').textContent = titles[stars - 1];
    $('res-sub').textContent = this.taps + (this.taps === 1 ? ' tap' : ' taps') + ' · par ' + (this.def.par || '?');
    $('res-best').textContent = this.mode === 'level' ? 'Best: ' + this.save.best[i] : 'Daily drop #' + this.def.daily;
    $('btn-res-share').style.display = this.mode === 'daily' ? '' : 'none';
    $('btn-res-next').textContent = this.mode === 'daily' ? 'Done' : 'Next';
    var starEls = document.querySelectorAll('#res-stars i');
    starEls.forEach(function (el) { el.className = ''; });
    $('overlay-result').classList.remove('fail');
    this.show('overlay-result');
    for (var s = 0; s < 3; s++) (function (s) {
      setTimeout(function () { if (s < stars) { starEls[s].className = 'on'; self.audio.star(s); haptic(20, 120 + s * 50); } }, 450 + s * 260);
    })(s);
    this.lastStars = stars;
  };

  Game.prototype.lose = function () {
    this.ended = true; this.state = 'result';
    this.audio.fail(); haptic(60, 90);
    $('res-title').textContent = 'Not enough left';
    $('res-sub').textContent = 'The cups can no longer be filled.';
    $('res-best').textContent = '';
    $('btn-res-share').style.display = 'none';
    $('btn-res-next').textContent = this.mode === 'daily' ? 'Done' : 'Levels';
    document.querySelectorAll('#res-stars i').forEach(function (el) { el.className = 'off'; });
    $('overlay-result').classList.add('fail');
    this.show('overlay-result');
    var self = this;
    $('btn-res-next').onclick = function () { self.audio.click(); $('btn-res-next').onclick = function () { self.audio.click(); if (self.mode === 'daily') self.startTitle(); else self.nextLevel(); }; if (self.mode === 'daily') self.startTitle(); else self.showLevels(); };
  };

  Game.prototype.share = function () {
    var n = this.def.daily, stars = this.lastStars || 1;
    var drops = ['💧', '💧💧', '💧💧💧'][stars - 1];
    var text = 'Liquid Gravity · Daily drop #' + n + '\n' + drops + ' ' + this.taps + (this.taps === 1 ? ' tap' : ' taps') + ' (par ' + this.def.par + ')\nCan you pour it in fewer?';
    try {
      if (root.AndroidBridge && root.AndroidBridge.share) { root.AndroidBridge.share(text); return; }
      if (navigator.share) { navigator.share({ text: text }); return; }
      navigator.clipboard.writeText(text); this.toast('Copied to clipboard', 1500);
    } catch (e) { }
  };

  // ---------- in-world HUD (cup rings, tap hints) ----------
  Game.prototype.drawHud2d = function () {
    var c = this.hctx, hs = this.hudScale, rs = this.renderScale;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.hud.width, this.hud.height);
    if (this.state !== 'play' && this.state !== 'result') return;
    var sim = this.sim, k = hs / rs, t = this.time;
    for (var i = 0; i < sim.cups.length; i++) {
      var cup = sim.cups[i];
      var p = this.renderer.worldToScreen(this.view, cup.cx, cup.cy);
      var x = p[0] * k, y = p[1] * k;
      var size = Math.min(cup.rect[2] - cup.rect[0], cup.rect[3] - cup.rect[1]);
      var r = Math.max(10 * hs, Math.min(22 * hs, size * this.view.scale * k * 0.32));
      var col = LG.cupCss(cup.fluid);
      if (cup.sealed) {
        var a = Math.max(0, 1 - cup.sealT / 50);
        if (a <= 0) continue;
        c.globalAlpha = a; c.strokeStyle = '#fff'; c.lineWidth = 3 * hs; c.lineCap = 'round';
        c.beginPath(); c.moveTo(x - r * 0.45, y); c.lineTo(x - r * 0.1, y + r * 0.35); c.lineTo(x + r * 0.5, y - r * 0.35); c.stroke();
        c.globalAlpha = 1; continue;
      }
      c.lineWidth = 3 * hs; c.lineCap = 'round';
      c.strokeStyle = 'rgba(255,255,255,0.16)';
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = 10 * hs;
      c.beginPath(); c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * cup.progress); c.stroke();
      c.shadowBlur = 0;
      // drop icon
      var d = r * 0.42; c.fillStyle = col; c.globalAlpha = 0.75 + 0.25 * Math.sin(t * 3 + i);
      c.beginPath(); c.moveTo(x, y - d * 1.2); c.bezierCurveTo(x + d * 0.9, y - d * 0.1, x + d * 0.8, y + d, x, y + d);
      c.bezierCurveTo(x - d * 0.8, y + d, x - d * 0.9, y - d * 0.1, x, y - d * 1.2); c.fill(); c.globalAlpha = 1;
    }
  };

  // ---------- platform hooks ----------
  LG.onBack = function () {
    var g = LG.game; if (!g) return false;
    if ($('overlay-settings').classList.contains('show')) { $('overlay-settings').classList.remove('show'); return true; }
    if (g.state === 'play' || g.state === 'result') { if (g.mode === 'daily') g.startTitle(); else g.showLevels(); return true; }
    if (g.state === 'levels') { g.startTitle(); return true; }
    return false;
  };
  LG.onPause = function () { var g = LG.game; if (!g) return; g.running = false; g.audio.suspend(); };
  LG.onResume = function () {
    var g = LG.game; if (!g || g.running) return; g.running = true; g.last = performance.now(); g.audio.resume(); requestAnimationFrame(g._loop);
  };
  document.addEventListener('visibilitychange', function () { if (document.hidden) LG.onPause(); else LG.onResume(); });

  LG.Game = Game;
  LG.dailyLevel = dailyLevel; LG.dayIndex = dayIndex;
})(window);
