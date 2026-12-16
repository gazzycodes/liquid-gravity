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
    s.streak = s.streak || { n: 0, last: 0 };
    s.skin = s.skin || 'classic';
    if (['dark', 'light', 'geek'].indexOf(s.look) < 0) s.look = 'dark';
    s.hints = s.hints || 0;
    migrateOrder(s);
    return s;
  }
  // Progress is stored by level position. When the level list changes between builds,
  // move stars and best taps to the same level by name and keep the same levels open.
  var BUILD5_ORDER = ['First Pour', 'Under the Shelf', 'Mind the Drain', 'Two Cups', 'Oil Floats', 'Layers', 'Two Fluids', 'Hot Cup', 'Fire Gate', 'Ember Run', 'Lava Lake', 'Four Elements'];
  function migrateOrder(s) {
    var now = LG.LEVELS.map(function (l) { return l.name; });
    var old = s.order || BUILD5_ORDER;
    if (old.join('|') === now.join('|')) { s.order = now; return; }
    var best = {}, stars = {}, open = 1;
    old.forEach(function (name, i) {
      var j = now.indexOf(name); if (j < 0) return;
      if (s.best[i] !== undefined) best[j] = s.best[i];
      if (s.stars[i] !== undefined) stars[j] = s.stars[i];
      if (i < s.unlocked) open = Math.max(open, j + 1);
    });
    s.best = best; s.stars = stars; s.unlocked = open; s.order = now;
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
    var map = base.map.slice(), path = base.path || '';
    if (Math.floor(n / pool.length) % 2 === (n & 1)) { map = mirrorMap(map); path = path.replace(/[LR]/g, function (c) { return c === 'L' ? 'R' : 'L'; }); }
    return { name: 'Daily drop #' + n, chapter: base.chapter, par: base.par, cups: base.cups, map: map, path: path, daily: n, hint: 'Same level for everyone today. Beat the par, then share your taps.' };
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
    LG.setSkin(this.save.skin);
    this.fx = new LG.FX();
    try { this.renderer = new LG.Renderer(this.canvas); }
    catch (e) { this.fatal(e.message); return; }
    this.applyLook();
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
    this.taps = 0; this.ended = false; this.failT = 0; this.winT = 0; this.acc = 0; this.stranded = false; this.strandAcc = 0; this.stillT = 0;
    this.undoStack = []; this.moves = '';
    this.cupSteps = this.sim.cups.map(function () { return 0; });
    this.renderer.theme = LG.THEMES[def.chapter || 0];
    this.clearGuide();
    this.layout();
    if (this.audio.ctx) this.audio.startPad(this.renderer.theme.chord);
  };

  Game.prototype.show = function (id) {
    ['screen-title', 'screen-levels', 'hud', 'overlay-result', 'overlay-settings', 'overlay-skins'].forEach(function (s) {
      $(s).classList.toggle('show', s === id || (id === 'overlay-result' && s === 'hud'));
    });
    document.body.classList.toggle('playing', id === 'hud');
  };

  Game.prototype.startTitle = function () {
    this.state = 'title'; this.mode = null;
    this.loadSim(TITLE_LEVEL);
    this.titleT = 0;
    this.show('screen-title');
    var total = this.totalStars();
    $('title-stars').textContent = total + ' / ' + LG.LEVELS.length * 3;
    var dn = dayIndex(), st = this.streakNow();
    $('title-streak').textContent = st; $('streak-pill').classList.toggle('cold', !this.save.daily[dn]);
    $('daily-sub').textContent = this.save.daily[dn] ? 'Done in ' + this.save.daily[dn] + ' taps · next ' + this.untilTomorrow() : (st ? 'Keep your ' + st + '-day streak' : 'New level today');
    var next = Math.min(this.save.unlocked, LG.LEVELS.length) - 1;
    $('play-sub').textContent = 'Level ' + (next + 1) + ' · ' + LG.THEMES[LG.LEVELS[next].chapter].name;
    var worldsOpen = LG.THEMES.filter(function (th, ci) { var f = LG.LEVELS.findIndex(function (l) { return l.chapter === ci; }); return f >= 0 && f < this.save.unlocked; }, this).length;
    var worldsAll = LG.THEMES.filter(function (th, ci) { return LG.LEVELS.some(function (l) { return l.chapter === ci; }); }).length;
    $('worlds-sub').textContent = worldsOpen + ' of ' + worldsAll + ' worlds open';
  };

  Game.prototype.totalStars = function () { var t = 0; for (var k in this.save.stars) t += this.save.stars[k]; return t; };
  Game.prototype.streakNow = function () { var s = this.save.streak, dn = dayIndex(); return s.last >= dn - 1 ? s.n : 0; };
  Game.prototype.untilTomorrow = function () {
    var d = new Date(), m = 24 * 60 - (d.getHours() * 60 + d.getMinutes());
    return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  };

  Game.prototype.showLevels = function () {
    this.state = 'levels';
    if (!this.sim || this.def !== TITLE_LEVEL) this.loadSim(TITLE_LEVEL);
    this.show('screen-levels');
    $('levels-stars').textContent = this.totalStars() + ' / ' + LG.LEVELS.length * 3;
    var wrap = $('level-grid'); wrap.innerHTML = '';
    var self = this, scrollTo = null, cur = Math.min(this.save.unlocked, LG.LEVELS.length) - 1;
    var STAR = '<svg viewBox="0 0 24 24"><use href="#i-star"/></svg>';
    LG.THEMES.forEach(function (th, ci) {
      var lv = LG.LEVELS.map(function (l, i) { return { l: l, i: i }; }).filter(function (o) { return o.l.chapter === ci; });
      if (!lv.length) return;
      var got = 0; lv.forEach(function (o) { got += self.save.stars[o.i] || 0; });
      var locked = lv[0].i + 1 > self.save.unlocked;
      var sec = document.createElement('div'); sec.className = 'world' + (locked ? ' locked' : ''); sec.style.setProperty('--accent', self.accentCss(th));
      sec.innerHTML = '<div class="world-head"><div><div class="num">World ' + (ci + 1) + '</div><h3>' + th.name + '</h3><div class="sub">' + th.sub + '</div></div>' +
        '<div class="world-stars"><svg class="ic gold" viewBox="0 0 24 24"><use href="#i-star"/></svg>' + got + ' / ' + lv.length * 3 + '</div></div>' +
        '<div class="world-bar"><i style="width:' + Math.round(100 * got / (lv.length * 3)) + '%"></i></div>' +
        '<div class="gate-note">Finish ' + (ci ? LG.THEMES[ci - 1].name : '') + ' to open this world</div>';
      var path = document.createElement('div'); path.className = 'path';
      var cols = 4, rows = Math.ceil(lv.length / cols), rowH = 82;
      path.style.height = (rows * rowH + 20) + 'px';
      var pts = lv.map(function (o, k) {
        var r = Math.floor(k / cols), c = k % cols; if (r & 1) c = cols - 1 - c;
        return [12 + c * (76 / (cols - 1)), 44 + r * rowH + (c & 1 ? 10 : -6)];
      });
      var d = '', dDone = '';
      pts.forEach(function (p, k) {
        if (!k) return; var q = pts[k - 1];
        var seg = 'M' + q[0] + ' ' + q[1] + ' C' + (q[0] + p[0]) / 2 + ' ' + q[1] + ' ' + (q[0] + p[0]) / 2 + ' ' + p[1] + ' ' + p[0] + ' ' + p[1] + ' ';
        if (q[0] === p[0] || Math.abs(q[1] - p[1]) > 40) seg = 'M' + q[0] + ' ' + q[1] + ' C' + (q[0] + (q[0] > 50 ? 14 : -14)) + ' ' + q[1] + ' ' + (p[0] + (p[0] > 50 ? 14 : -14)) + ' ' + p[1] + ' ' + p[0] + ' ' + p[1] + ' ';
        if (lv[k].i < self.save.unlocked) dDone += seg; else d += seg;
      });
      // x in percent, y in px: draw in a viewBox stretched horizontally
      var h = rows * rowH + 20;
      path.innerHTML = '<svg class="line" viewBox="0 0 100 ' + h + '" preserveAspectRatio="none"><path d="' + d + '" vector-effect="non-scaling-stroke"/><path class="done" d="' + dDone + '" vector-effect="non-scaling-stroke"/></svg>';
      lv.forEach(function (o, k) {
        var b = document.createElement('button'); b.className = 'node';
        var lk = o.i + 1 > self.save.unlocked, st = self.save.stars[o.i] || 0;
        if (lk) b.classList.add('locked'); else if (st) b.classList.add('done');
        if (o.i === cur && !lk) { b.classList.add('current'); scrollTo = sec; }
        b.style.left = pts[k][0] + '%'; b.style.top = pts[k][1] + 'px';
        b.style.setProperty('--fill', (st ? 30 + st * 22 : 0) + '%');
        b.innerHTML = '<span class="liq"></span>' + (lk ? '<svg class="lock" viewBox="0 0 24 24"><use href="#i-lock"/></svg>' : '<span class="n">' + (o.i + 1) + '</span>') +
          '<span class="st">' + [0, 1, 2].map(function (q) { return STAR.replace('<svg', '<svg class="' + (q < st ? 'on' : '') + '"'); }).join('') + '</span>';
        b.onclick = function () {
          if (lk) { self.audio.thud(0); haptic(20, 60); b.classList.add('shake'); setTimeout(function () { b.classList.remove('shake'); }, 400); return; }
          self.audio.click(); self.playLevel(o.i);
        };
        path.appendChild(b);
      });
      sec.appendChild(path); wrap.appendChild(sec);
    });
    if (scrollTo) setTimeout(function () { wrap.scrollTop = Math.max(0, scrollTo.offsetTop - 20); }, 30);
  };

  Game.prototype.playLevel = function (i) {
    this.mode = 'level'; this.levelIndex = i; console.info('LG level ' + (i + 1));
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
    // three stars that drop away as taps pass par and par + 2; no limit on taps
    var par = this.def.par || 0, html = '', st = par ? this.starsFor(Math.max(this.taps, 0)) : 3;
    for (var p = 0; p < 3; p++) html += '<svg class="' + (p < st ? '' : 'off') + '"><use href="#i-star"/></svg>';
    $('hud-pips').innerHTML = html + '<b>PAR ' + (par || '?') + '</b>';
    // a gentle way out once a run has drifted well past par
    this._nudge = this.nudgeOn(); $('stuck').classList.toggle('show', this._nudge);
    $('hud-taps').classList.toggle('over', par && this.taps > par);
    $('btn-undo').classList.toggle('hide', !this.undoStack || !this.undoStack.length || this.state !== 'play');
    $('btn-hint').classList.toggle('hide', this.state !== 'play' || !this.def.path);
    document.documentElement.style.setProperty('--accent', this.accentCss(this.renderer.theme));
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
    var unlockAudio = function () { try { self.audio.init(); if (self.audio.ctx && self.renderer) self.audio.startPad(self.renderer.theme.chord); } catch (e) { console.warn('audio: ' + e.message); } };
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
      if (e.key === 'z' || e.key === 'u') self.undo();
      if (e.key === 'h') self.hint();
    });

    $('btn-play').onclick = function () { self.audio.click(); var i = Math.min(self.save.unlocked, LG.LEVELS.length) - 1; self.playLevel(i); };
    $('btn-levels').onclick = function () { self.audio.click(); self.showLevels(); };
    $('btn-daily').onclick = function () { self.audio.click(); self.playDaily(); };
    $('btn-levels-back').onclick = function () { self.audio.click(); self.startTitle(); };
    $('btn-hud-back').onclick = function () { self.audio.click(); if (self.mode === 'daily') self.startTitle(); else self.showLevels(); };
    $('btn-hud-restart').onclick = function () { self.audio.click(); self.restart(); };
    $('btn-stuck-restart').onclick = function () { self.audio.click(); self.restart(); };
    $('btn-res-next').onclick = function () { self.audio.click(); self.resultNext(); };
    $('btn-res-replay').onclick = function () { self.audio.click(); self.restart(); };
    $('btn-res-share').onclick = function () { self.audio.click(); if (self.lastWin) self.share(); else self.undo(); };
    $('btn-undo').onclick = function () { self.undo(); };
    $('btn-hint').onclick = function () { self.hint(); };
    Array.prototype.forEach.call(document.querySelectorAll('#set-look button'), function (b) {
      b.onclick = function () { self.audio.click(); self.setLook(b.dataset.look); };
    });
    $('btn-skins').onclick = function () { self.audio.click(); self.openSkins(); };
    $('btn-skins-close').onclick = function () { self.audio.click(); $('overlay-skins').classList.remove('show'); self.startTitle(); };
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
    var look = this.save.look;
    Array.prototype.forEach.call(document.querySelectorAll('#set-look button'), function (b) { b.classList.toggle('sel', b.dataset.look === look); });
  };

  Game.prototype.turn = function (dir, sx, sy) {
    this.undoStack.push({ sim: this.sim.clone(), target: this.view.target, angle: this.view.angle, taps: this.taps, steps: this.cupSteps.slice(), moves: this.moves });
    if (this.undoStack.length > 8) this.undoStack.shift();
    this.view.target += dir * HALF_PI;
    this.view.vel += dir * 1.5;
    this.view.pulse = 1;
    this.taps++; this.moves += dir > 0 ? 'R' : 'L';
    this.clearGuide();
    this.updateHud();
    var hint = $('tap-hint-' + (dir > 0 ? 'r' : 'l')); hint.classList.remove('flash'); void hint.offsetWidth; hint.classList.add('flash');
    this.audio.whoosh(dir);
    haptic(14, 110);
    if (this.def.par && this.taps === this.def.par + 1) $('hud-taps').classList.add('bump');
  };

  Game.prototype.undo = function (quiet) {
    if (!this.undoStack.length || (this.state !== 'play' && this.state !== 'result')) return;
    var u = this.undoStack.pop();
    this.sim = u.sim; this.taps = u.taps; this.cupSteps = u.steps; this.moves = u.moves || '';
    this.view.target = u.target; this.view.vel = (u.angle - this.view.angle) * 2; this.view.pulse = 1;
    this.ended = false; this.failT = 0; this.winT = 0; this.state = 'play'; this.stranded = false; this.strandAcc = 0; this.stillT = 0;
    this.fx.clear(); this.show('hud'); this.updateHud();
    if (quiet) return;
    this.clearGuide();
    this.audio.undo ? this.audio.undo() : this.audio.whoosh(-1); haptic(18, 90);
  };

  // ---------- hints ----------
  // Every level carries the solver's route in def.path. A hint shows the next tap on that
  // route. If the taps so far have left the route, it first steps back to where they left it.
  // Hints go through LG.ads.rewarded, the spot for a rewarded ad later; for now it is free.
  Game.prototype.hint = function () {
    if (this.state !== 'play' || this.ended) return;
    var self = this;
    this.audio.click();
    LG.ads.rewarded('hint', function (granted) { if (granted) self.giveHint(); });
  };
  Game.prototype.giveHint = function () {
    if (this.state !== 'play' || this.ended) return;
    var path = this.def.path || '', m = this.moves || '';
    if (!path) { this.toast('No hint for this level yet.'); return; }
    this.save.hints++; saveSave(this.save);
    var k = 0; while (k < m.length && k < path.length && m[k] === path[k]) k++;
    var note = '';
    if (k < m.length) {
      var back = m.length - k;
      if (back <= this.undoStack.length) {
        for (var i = 0; i < back; i++) this.undo(true);
        this.audio.whoosh(-1);
        note = 'Stepped back ' + back + (back === 1 ? ' tap' : ' taps') + ' to the best route. ';
      } else {
        this.restart();
        note = 'Started over on the best route. ';
      }
      m = this.moves;
    }
    if (m.length >= path.length) { this.toast('That is the whole route. Give the liquid a moment to pour.', 3000); return; }
    var d = path[m.length];
    this.guide(d);
    this.toast(note + 'Next: turn ' + (d === 'L' ? 'left' : 'right') + '  (' + (m.length + 1) + ' of ' + path.length + ')', 3200);
    haptic(12, 80);
  };
  Game.prototype.guide = function (d) {
    this.clearGuide();
    var el = $('tap-hint-' + (d === 'L' ? 'l' : 'r')); el.classList.add('guide');
    document.body.classList.add('guiding'); document.body.dataset.guide = d;
  };
  Game.prototype.clearGuide = function () {
    ['l', 'r'].forEach(function (s) { $('tap-hint-' + s).classList.remove('guide'); });
    document.body.classList.remove('guiding');
  };

  // ---------- looks: dark, light, geek ----------
  Game.prototype.lookIndex = function () { return Math.max(0, ['dark', 'light', 'geek'].indexOf(this.save.look)); };
  Game.prototype.applyLook = function () {
    document.body.dataset.look = this.save.look;
    if (this.renderer) this.renderer.look = this.lookIndex();
    var mc = document.querySelector('meta[name=theme-color]'); if (mc) mc.content = this.save.look === 'light' ? '#eef3fb' : '#05060f';
    var acc = this.renderer && this.renderer.theme ? this.accentCss(this.renderer.theme) : null;
    if (acc) document.documentElement.style.setProperty('--accent', acc);
  };
  Game.prototype.accentCss = function (th) { return this.save.look === 'geek' ? '#3dff8a' : th.css; };
  Game.prototype.setLook = function (id) {
    this.save.look = id; saveSave(this.save); this.applyLook(); this.refreshSettings();
    if (this.state === 'levels') this.showLevels();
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
    if (this.state !== 'levels') this.renderer.render(sim, v, this.fx, this.time, dt);
    this.drawHud2d();
    // pouring sound follows how much liquid is moving fast
    if (this.audio.flow && (this.frameNo = (this.frameNo || 0) + 1) % 3 === 0) {
      var fast = 0, cx = 0, n = Math.min(sim.n, 1500), ft = [0, 0, 0];
      for (var q = 0; q < n; q++) { var sp = sim.vx[q] * sim.vx[q] + sim.vy[q] * sim.vy[q]; if (sp > 0.0016) { fast++; cx += sim.x[q]; ft[sim.t[q]]++; } }
      var amt = this.state === 'play' || this.state === 'result' ? Math.min(1, fast / 260) : 0;
      this.audio.flow(amt, fast ? clamp((cx / fast) / sim.W * 2 - 1, -1, 1) * 0.6 : 0, ft[2] > ft[0] && ft[2] > ft[1] ? 2 : (ft[1] > ft[0] ? 1 : 0));
    }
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
        case 'melt':
          for (k = 0; k < 10; k++) fx.spawn({ x: e.x + (Math.random() - 0.5) * 0.9, y: e.y + (Math.random() - 0.5) * 0.9, vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3, life: 0.7 + Math.random() * 0.5, size: 0.06 + Math.random() * 0.06, color: [0.85, 0.97, 1.0], alpha: 1.2, grav: 6, drag: 1.5, kind: 4 });
          fx.spawn({ x: e.x, y: e.y, vx: -gxw, vy: -gyw, life: 1.2, size: 0.4, grow: 0.6, color: [0.75, 0.85, 0.95], alpha: 0.5, drag: 1, kind: 2 });
          if (this.audio.iceMelt) this.audio.iceMelt(this.screenPan(e.x, e.y)); else this.audio.sizzle(this.screenPan(e.x, e.y));
          haptic(16, 90);
          break;
        case 'dissolve':
          for (k = 0; k < 12; k++) fx.spawn({ x: e.x + (Math.random() - 0.5) * 0.9, y: e.y + (Math.random() - 0.5) * 0.9, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, life: 0.6 + Math.random() * 0.6, size: 0.04 + Math.random() * 0.05, color: [1.0, 0.9, 0.94], alpha: 1.2, grav: 4, drag: 2, kind: 4 });
          fx.spawn({ x: e.x, y: e.y, vx: -gxw * 0.5, vy: -gyw * 0.5, life: 1.0, size: 0.35, grow: 0.5, color: [0.95, 0.85, 0.9], alpha: 0.4, drag: 1, kind: 2 });
          if (this.audio.dissolve) this.audio.dissolve(this.screenPan(e.x, e.y));
          haptic(12, 70);
          break;
        case 'gatebit':
          var gcol = LG.cupColor((sim.cups[e.cup] || {}).fluid);
          for (k = 0; k < 6; k++) fx.spawn({ x: e.x + (Math.random() - 0.5) * 0.8, y: e.y + (Math.random() - 0.5) * 0.8, vx: (Math.random() - 0.5) * 4, vy: (Math.random() - 0.5) * 4, life: 0.8, size: 0.08 + Math.random() * 0.08, color: gcol, alpha: 1.4, drag: 2, kind: 4 });
          break;
        case 'gate':
          if (this.audio.gateOpen) this.audio.gateOpen(this.screenPan(e.x, e.y));
          hapticPattern([0, 20, 40, 60], [0, 120, 0, 200]);
          var gp = this.renderer.worldToScreen(this.view, e.x, e.y);
          this.renderer.addWave(gp[0] / this.renderer.w, 1 - gp[1] / this.renderer.h, 0.9);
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
    if (sim.impossible()) { this.failT += dt; if (this.failT > 1.4) this.lose('drain'); return; }
    // walls (often stone from lava and water) have cut a cup off from its liquid
    this.strandAcc = (this.strandAcc || 0) + dt;
    if (this.strandAcc > 0.25) { this.strandAcc = 0; this.stranded = sim.stranded(); }
    if (this.stranded) { this.failT += dt; if (this.failT > 1.6) this.lose('blocked'); }
    else this.failT = 0;
    // a still board after par taps with cups still open: offer the hint and restart bar
    var still = Math.abs(this.view.target - this.view.angle) < 0.02 && sim.kineticEnergy() < 4e-5;
    this.stillT = still ? (this.stillT || 0) + dt : 0;
    var nudge = this.nudgeOn();
    if (nudge !== !!this._nudge) { this._nudge = nudge; $('stuck').classList.toggle('show', nudge); }
  };

  Game.prototype.nudgeOn = function () {
    var par = this.def && this.def.par;
    return this.state === 'play' && !!par && (this.taps >= par + 4 || (this.taps >= par && (this.stillT || 0) > 6));
  };

  Game.prototype.starsFor = function (taps) {
    var par = this.def.par || taps;
    return taps <= par ? 3 : (taps <= par + 2 ? 2 : 1);
  };

  Game.prototype.win = function () {
    this.ended = true; this.state = 'result'; $('stuck').classList.remove('show');
    var stars = this.starsFor(this.taps), self = this, i = this.levelIndex, newBest = false;
    var prevUnlocked = this.save.unlocked;
    if (this.mode === 'level') {
      var prev = this.save.best[i];
      newBest = prev !== undefined && this.taps < prev;
      if (prev === undefined || this.taps < prev) this.save.best[i] = this.taps;
      this.save.stars[i] = Math.max(this.save.stars[i] || 0, stars);
      this.save.unlocked = Math.max(this.save.unlocked, i + 2);
    } else if (this.mode === 'daily') {
      var dn = this.def.daily;
      newBest = !!this.save.daily[dn] && this.taps < this.save.daily[dn];
      if (!this.save.daily[dn] || this.taps < this.save.daily[dn]) this.save.daily[dn] = this.taps;
      var sk = this.save.streak;
      if (sk.last !== dn) { sk.n = sk.last === dn - 1 ? sk.n + 1 : 1; sk.last = dn; this.streakUp = true; }
    }
    saveSave(this.save);
    this.audio.win();
    hapticPattern([0, 30, 60, 30, 60, 60], [0, 120, 0, 180, 0, 255]);
    var titles = ['Poured!', 'Nice flow!', 'Perfect pour!'];
    $('res-title').textContent = titles[stars - 1];
    $('res-sub').textContent = this.taps + (this.taps === 1 ? ' tap' : ' taps') + ' · par ' + (this.def.par || '?');
    $('res-badge').className = 'badge' + (newBest ? ' show' : '');
    $('res-badge').textContent = 'New best';
    // progress: world stars for levels, streak for the daily
    var label = '', pct = 0;
    if (this.mode === 'level') {
      var ch = this.def.chapter, got = 0, max = 0;
      LG.LEVELS.forEach(function (l, k) { if (l.chapter === ch) { max += 3; got += self.save.stars[k] || 0; } });
      label = LG.THEMES[ch].name + ' stars ' + got + ' / ' + max;
      pct = got / max;
      var nextSkin = LG.SKINS.filter(function (k) { return k.stars > self.totalStars(); })[0];
      if (nextSkin) label += ' · ' + (nextSkin.stars - this.totalStars()) + ' more for ' + nextSkin.name;
      var nl = LG.LEVELS[i + 1];
      if (nl && nl.chapter !== ch && i + 2 > prevUnlocked) { this.toast('New world open: ' + LG.THEMES[nl.chapter].name, 2600); if (this.audio.unlock) this.audio.unlock(); }
    } else {
      var n = this.streakNow();
      label = n + '-day streak' + (n >= 7 ? '. Amazing!' : '. Come back tomorrow for day ' + (n + 1));
      pct = Math.min(1, n / 7);
      if (this.streakUp && this.audio.streak) setTimeout(function () { self.audio.streak(); }, 1300);
      this.streakUp = false;
    }
    $('res-prog-label').textContent = label;
    $('res-prog-fill').style.transition = 'none'; $('res-prog-fill').style.width = '0';
    setTimeout(function () { $('res-prog-fill').style.transition = ''; $('res-prog-fill').style.width = Math.round(pct * 100) + '%'; }, 60);
    $('btn-res-replay').textContent = 'Retry';
    $('btn-res-share').textContent = 'Share';
    $('btn-res-share').style.display = '';
    $('btn-res-next').textContent = this.mode === 'daily' ? 'Done' : 'Next';
    var starEls = document.querySelectorAll('#res-stars svg');
    starEls.forEach(function (el) { el.setAttribute('class', ''); });
    $('overlay-result').classList.remove('fail');
    this.show('overlay-result');
    $('btn-undo').classList.add('hide');
    for (var s = 0; s < 3; s++) (function (s) {
      setTimeout(function () { if (s < stars) { starEls[s].setAttribute('class', 'on'); self.audio.star(s); haptic(20, 120 + s * 50); } }, 450 + s * 260);
    })(s);
    this.lastStars = stars; this.lastWin = true;
  };

  Game.prototype.lose = function (why) {
    this.ended = true; this.state = 'result'; this.lastWin = false; $('stuck').classList.remove('show');
    this.clearGuide();
    this.audio.fail(); haptic(60, 90);
    if (why === 'blocked') {
      $('res-title').textContent = 'No way through';
      $('res-sub').textContent = 'Walls now cut a cup off from the liquid it needs. Undo a tap or try again.';
    } else {
      $('res-title').textContent = 'Not enough left';
      $('res-sub').textContent = 'The drains took too much. The cups can no longer be filled.';
    }
    $('res-badge').className = 'badge';
    $('btn-res-replay').textContent = 'Retry';
    $('btn-res-share').textContent = 'Undo';
    $('btn-res-share').style.display = this.undoStack.length ? '' : 'none';
    $('btn-res-next').textContent = this.mode === 'daily' ? 'Home' : 'Levels';
    $('overlay-result').classList.add('fail');
    this.show('overlay-result');
    $('btn-undo').classList.add('hide');
  };

  Game.prototype.resultNext = function () {
    if (this.mode === 'daily') this.startTitle();
    else if (this.lastWin) this.nextLevel();
    else this.showLevels();
  };

  Game.prototype.share = function () {
    var stars = this.lastStars || 1, text;
    var drops = ['💧', '💧💧', '💧💧💧'][stars - 1];
    if (this.mode === 'daily') text = 'Liquid Gravity · Daily drop #' + this.def.daily + '\n' + drops + ' ' + this.taps + (this.taps === 1 ? ' tap' : ' taps') + ' (par ' + this.def.par + ')' + (this.streakNow() > 1 ? ' · ' + this.streakNow() + '-day streak' : '') + '\nCan you pour it in fewer?';
    else text = 'Liquid Gravity · Level ' + (this.levelIndex + 1) + ' "' + this.def.name + '"\n' + drops + ' ' + this.taps + (this.taps === 1 ? ' tap' : ' taps') + ' (par ' + this.def.par + ')\nTurn the world, pour the light. Can you beat it?';
    try {
      if (root.AndroidBridge && root.AndroidBridge.share) { root.AndroidBridge.share(text); return; }
      if (navigator.share) { navigator.share({ text: text }); return; }
      navigator.clipboard.writeText(text); this.toast('Copied to clipboard', 1500);
    } catch (e) { }
  };

  Game.prototype.openSkins = function () {
    var self = this, total = this.totalStars(), grid = $('skin-grid'); grid.innerHTML = '';
    LG.SKINS.forEach(function (sk) {
      var b = document.createElement('button'), locked = total < sk.stars;
      b.className = 'skin' + (locked ? ' locked' : '') + (self.save.skin === sk.id ? ' sel' : '');
      var c1 = 'rgb(' + sk.light.map(function (v) { return Math.round(v * 255); }).join(',') + ')', c2 = 'rgb(' + sk.deep.map(function (v) { return Math.round(v * 255); }).join(',') + ')';
      b.style.setProperty('--c1', c1); b.style.setProperty('--c2', c2);
      b.innerHTML = '<span class="blob"></span><span>' + sk.name + '</span>' + (locked ? '<small><svg class="ic gold" viewBox="0 0 24 24"><use href="#i-star"/></svg>' + sk.stars + '</small>' : '<small>' + (self.save.skin === sk.id ? 'In use' : 'Tap to use') + '</small>');
      b.onclick = function () {
        if (locked) { self.audio.thud(0); haptic(20, 60); b.classList.add('shake'); setTimeout(function () { b.classList.remove('shake'); }, 400); self.toast('Earn ' + (sk.stars - total) + ' more stars to unlock ' + sk.name, 2000); return; }
        self.save.skin = sk.id; saveSave(self.save); LG.setSkin(sk.id); if (self.audio.unlock) self.audio.unlock(); else self.audio.click(); self.openSkins();
      };
      grid.appendChild(b);
    });
    $('overlay-skins').classList.add('show');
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
    if ($('overlay-skins').classList.contains('show')) { $('overlay-skins').classList.remove('show'); g.startTitle(); return true; }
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
