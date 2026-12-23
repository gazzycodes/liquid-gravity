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
  // Elements that get a short card the first time a board has them.
  var ELEMENTS = [
    { k: 'drain', has: /D/, name: 'Drains', text: 'Purple drains swallow liquid. Keep the liquid away from them, or the cups cannot fill.' },
    { k: 'oil', has: /O/, name: 'Oil', text: 'Oil is lighter than water, so it floats on top. Gold cups want oil.' },
    { k: 'lava', has: /L/, name: 'Lava', text: 'Lava is heavy and hot. It burns wood and oil, and orange cups want it.' },
    { k: 'stone', has: function (m) { return /L/.test(m) && /[WI]/.test(m); }, name: 'Stone', text: 'Where water meets lava, both turn to stone. Stone can block the way, so keep them apart.' },
    { k: 'wood', has: /w/, name: 'Wood', text: 'Lava burns through wood. Water and oil cannot.' },
    { k: 'ice', has: /I/, name: 'Ice', text: 'Ice blocks the way. Pour lava on it and it melts into water.' },
    { k: 'salt', has: /X/, name: 'Salt', text: 'Salt blocks the way. Water wears it away. Oil and lava cannot.' },
    { k: 'gate', has: /[ABC]/, name: 'Gates', text: 'A gate opens when the cup of the same colour is full.' }
  ];
  function elementOn(el, map) { return typeof el.has === 'function' ? el.has(map) : el.has.test(map); }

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
    if (s.freeHints === undefined) s.freeHints = 3;
    // the how-to pages open once for new players; players from earlier builds already know
    if (s.howto === undefined) s.howto = s.unlocked > 1 || Object.keys(s.stars).length ? 1 : 0; // three hint unlocks on the house for everyone
    s.endless = s.endless || { best: 0, runs: 0 };
    s.drops = s.drops || 0; s.owned = s.owned || {};
    if (s.freeze === undefined) s.freeze = 1;
    s.weekly = s.weekly || { w: -1, best: {}, paid: false };
    migrateOrder(s);
    // players from earlier builds have already met the elements in the levels they passed
    if (!s.seen) {
      s.seen = {};
      LG.LEVELS.slice(0, Math.max(0, s.unlocked - 1)).forEach(function (l) {
        var m = l.map.join(''); ELEMENTS.forEach(function (el) { if (elementOn(el, m)) s.seen[el.k] = 1; });
      });
    }
    return s;
  }
  // Progress is stored by level position. When the level list changes between builds,
  // move stars and best taps to the same level by name and keep the same levels open.
  var BUILD5_ORDER = ['First Pour', 'Under the Shelf', 'Mind the Drain', 'Two Cups', 'Oil Floats', 'Layers', 'Two Fluids', 'Hot Cup', 'Fire Gate', 'Ember Run', 'Lava Lake', 'Four Elements'];
  function migrateOrder(s) {
    var now = LG.LEVELS.map(function (l) { return l.name; });
    var old = s.order || BUILD5_ORDER;
    s.best = s.best || {}; s.stars = s.stars || {};
    if (old.join('|') === now.join('|')) { s.order = now; return; }
    var best = {}, stars = {}, open = 1;
    var lastOpen = -1;
    old.forEach(function (name, i) {
      var j = now.indexOf(name); if (j < 0) return;
      if (s.best[i] !== undefined) best[j] = s.best[i];
      if (s.stars[i] !== undefined) stars[j] = s.stars[i];
      if (i < s.unlocked) { open = Math.max(open, j + 1); lastOpen = Math.max(lastOpen, i); }
    });
    // levels that were taken out: the next level after the furthest one still open is open too,
    // so nobody loses their place
    if (s.unlocked - 1 > lastOpen) open = Math.min(now.length, open + 1);
    // a player who had every level open keeps every level open, new ones included
    if (s.order && s.unlocked > old.length) open = now.length;
    s.best = best; s.stars = stars; s.unlocked = open; s.order = now;
  }
  function saveSave(s) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) { } if (LG.cloud) LG.cloud.pushSoon(s); }
  Game.prototype.saveNow = function () { saveSave(this.save); };

  // ---------- level transforms for the daily level ----------
  function dayIndex(d) {
    d = d || new Date();
    var start = Date.UTC(2026, 11, 1), now = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.floor((now - start) / 86400000) + 1;
  }
  // weeks run Monday to Sunday (day 7 of the calendar above is a Monday)
  function weekIndex(dn) { return Math.floor((dn || dayIndex()) / 7); }
  var WEEKLY_N = 5, WEEKLY_PRIZE = 60;
  function weeklyLevels(w) {
    var all = LG.ENDLESS || [], pool = all.filter(function (l) { return l.par >= 3; });
    if (pool.length < WEEKLY_N) pool = all.slice();
    if (!pool.length) return [];
    var r = (w * 2654435761) >>> 0 || 1, picks = [], used = {};
    var rand = function () { r ^= r << 13; r >>>= 0; r ^= r >>> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; };
    for (var t = 0; picks.length < Math.min(WEEKLY_N, pool.length) && t < 500; t++) { var j = Math.floor(rand() * pool.length); if (!used[j]) { used[j] = 1; picks.push(pool[j]); } }
    picks.sort(function (a, b) { return a.par - b.par; });
    return picks.map(function (b, k) {
      var map = b.map.slice(), path = b.path || '';
      return { name: 'Weekly ' + (k + 1), chapter: b.chapter, par: b.par, cups: b.cups, map: map, path: path, weekly: { w: w, k: k },
        hint: k ? '' : 'Five levels, the same for everyone this week. Finish all five for ' + WEEKLY_PRIZE + ' drops.' };
    });
  }
  // The daily level comes from the endless pool, which stays the same from build to build, so a
  // new level list never changes today's board halfway through the day (everyone on today's
  // leaderboard plays the same board, whichever build they have).
  function dailyLevel(n) {
    var src = (LG.ENDLESS && LG.ENDLESS.length) ? LG.ENDLESS : LG.LEVELS;
    var pool = src.filter(function (l) { return l.daily !== false && l.par >= 2; });
    var base = pool[(n * 7 + 3) % pool.length];
    // boards are played exactly as they were checked: a mirrored copy can play differently
    // (the fluid is not perfectly symmetric), so it would need its own dead-end check
    var map = base.map.slice(), path = base.path || '';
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
    this.refreshUnlock();
    this.canvas = $('gl'); this.hud = $('hud2d'); this.hctx = this.hud.getContext('2d');
    this.audio = new LG.Audio(); this.audio.enabled = this.save.sound; this.audio.music = this.save.music;
    LG.setSkin(this.save.skin);
    this.fx = new LG.FX();
    try { this.renderer = new LG.Renderer(this.canvas); }
    catch (e) { this.fatal(e.message); return; }
    this.applyLook();
    $('fps-readout').classList.toggle('hide', !this.save.fps);
    this.time = 0; this.acc = 0; this.state = 'title';
    this.view = { angle: 0, target: 0, vel: 0, scale: 40, ox: 0, oy: 0, cx: 8, cy: 8, pulse: 0 };
    this.renderScale = this.maxScale = Math.min(root.devicePixelRatio || 1, 2);
    // a software renderer (an emulator, or a phone with no working graphics driver) draws on the
    // CPU, so it starts and stays at 1x; real graphics chips start sharp and adjust as they go
    if (/swiftshader|llvmpipe|software/i.test(this.renderer.info || '') && !/[?&]gpu=1/.test(root.location.search)) this.renderScale = this.maxScale = 1;
    this.frameTimes = [];
    // sharpness is kept apart for the menu and for boards, so a slow menu never blurs the levels
    this.pctx = 'title'; this.ctxScale = {}; this.ctxBad = { title: {}, board: {} }; this.ctxNoGain = {};
    this.perfSum = { n: 0, phys: 0, draw: 0, hud: 0, js: 0 };
    this.glassEls = {
      title: Array.prototype.slice.call(document.querySelectorAll('#screen-title .pill, #screen-title .btn.glass, #screen-title .icon-btn')),
      hud: Array.prototype.slice.call(document.querySelectorAll('#hud .icon-btn'))
    };
    this.glassBuf = { n: 0, rects: new Float32Array(64), extra: new Float32Array(32), blur: 0 };
    this.applySpeedTest();
    this.bindUI(); this.bindCloud();
    this.maker = new LG.Maker(this);
    this.rec = new LG.Recorder(); this.replay = new LG.Replay(this);
    this.coach = new LG.Coach(this);
    this.howto = new LG.HowTo(this); this.introView = new LG.MiniView($('intro-canvas'));
    this.resize();
    root.addEventListener('resize', this.resize.bind(this));
    this.startTitle();
    if (!this.save.howto) this.howto.open();
    this.last = this.lastInput = performance.now();
    this.running = true;
    var self = this;
    this._loop = function (ts) { self.frame(ts); };
    setTimeout(function () {
      var ft = self.frameTimes.length ? self.frameTimes : (self.rawDts || []).map(function (x) { return x / 1000; }), avg = ft.length ? ft.reduce(function (a, b) { return a + b; }, 0) / ft.length : 0;
      console.info('LG started: ' + self.renderer.info + ', ' + (avg ? Math.round(1 / avg) : '?') + ' fps, scale ' + self.renderScale.toFixed(2));
    }, 6000);
    this.rafId = requestAnimationFrame(this._loop);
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
    this.taps = 0; this.ended = false; this.failT = 0; this.winT = 0; this.acc = 0; this.stranded = false; this.strandAcc = 0; this.stillT = 0; this.sinceTap = 0;
    this.undoStack = []; this.moves = ''; this.winnable = { '': true }; this.pendingHint = false; this.auto = null; this.calmTaps = true; this.far = null;
    $('stuck').classList.remove('show'); document.body.classList.remove('stuck-on'); this._nudge = false;
    if (this.coach) this.coach.reset();
    $('btn-hint').classList.remove('wait');
    if (this.rec) this.rec.reset(true);
    this.cupSteps = this.sim.cups.map(function () { return 0; });
    this.renderer.theme = LG.THEMES[def.chapter || 0];
    this.clearGuide();
    this.layout();
    if (this.audio.ctx) this.audio.startPad(this.renderer.theme.chord);
  };

  Game.prototype.show = function (id) {
    // the Worlds map is built again each time it opens, so once it has faded out its ~1000 parts are
    // dropped: every later change of screen and every frame's styles then have far less to go through
    var grid = $('level-grid'), self = this;
    if (id !== 'screen-levels' && grid.firstChild && $('screen-levels').classList.contains('show')) {
      clearTimeout(this._gridDrop);
      this._gridDrop = setTimeout(function () { if (!$('screen-levels').classList.contains('show')) grid.innerHTML = ''; }, 500);
    }
    ['screen-title', 'screen-levels', 'hud', 'overlay-result', 'overlay-settings', 'overlay-skins', 'overlay-weekly', 'overlay-leaders', 'screen-maker', 'overlay-maker'].forEach(function (s) {
      $(s).classList.toggle('show', s === id || (id === 'overlay-result' && s === 'hud'));
    });
    document.body.classList.toggle('playing', id === 'hud');
    if (id !== 'hud' && id !== 'overlay-result') { document.body.classList.remove('stuck-on'); }
    if (id !== 'hud') { $('overlay-intro').classList.remove('show'); this._introNext = null; if (this.introView) this.introView.stop(); this.closeHintAsk(); }
    if (this.replay && id !== 'overlay-result') this.replay.close();
    $('overlay-mkhelp').classList.remove('show'); $('overlay-mkex').classList.remove('show');
    $('btn-res-continue').classList.remove('show');
  };

  Game.prototype.startTitle = function () {
    this.hintKey = null;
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
    var gw = this.gatedWorld();
    $('play-sub').textContent = gw ? gw.need + ' stars to open ' + LG.THEMES[gw.ch].name : 'Level ' + (next + 1) + ' · ' + LG.THEMES[LG.LEVELS[next].chapter].name;
    var worldsOpen = LG.THEMES.filter(function (th, ci) { var f = LG.LEVELS.findIndex(function (l) { return l.chapter === ci; }); return f >= 0 && f < this.save.unlocked; }, this).length;
    var pool = (LG.ENDLESS || []).length;
    $('btn-endless').style.display = pool ? '' : 'none';
    $('endless-sub').textContent = this.save.endless.best ? 'Best run ' + this.save.endless.best : 'How far can you pour?';
    var wk = this.weekly(), wn = weeklyLevels(wk.w).length, wd = Object.keys(wk.best).length;
    $('btn-weekly').style.display = wn ? '' : 'none';
    $('weekly-sub').textContent = wk.paid ? 'Done · new in ' + this.weeklyEnds().split(' ')[0] : wd + ' of ' + wn + ' · ends in ' + this.weeklyEnds().split(' ')[0];
    $('title-drops').textContent = this.save.drops;
    var worldsAll = LG.THEMES.filter(function (th, ci) { return LG.LEVELS.some(function (l) { return l.chapter === ci; }); }).length;
    $('worlds-sub').textContent = worldsOpen + ' of ' + worldsAll + ' worlds open';
  };

  Game.prototype.totalStars = function () { var t = 0; for (var k in this.save.stars) t += this.save.stars[k]; return t; };
  // Worlds after the first also need stars: about half of what the earlier worlds hold
  var GATE_SHARE = 0.45;
  Game.prototype.worldGate = function (ch) {
    var before = 0; LG.LEVELS.forEach(function (l) { if (l.chapter < ch) before++; });
    return ch ? Math.floor(GATE_SHARE * 3 * before) : 0;
  };
  // the world the player is waiting on: last open level beaten, next one starts a new world
  Game.prototype.gatedWorld = function () {
    var u = this.save.unlocked, last = u - 1, next = LG.LEVELS[u];
    if (!next || !this.save.stars[last] || LG.LEVELS[last].chapter === next.chapter) return null;
    var need = this.worldGate(next.chapter) - this.totalStars();
    return need > 0 ? { ch: next.chapter, need: need } : null;
  };
  // open the next world once the stars are there (after a replay earns them)
  Game.prototype.refreshUnlock = function () {
    var u = this.save.unlocked, next = LG.LEVELS[u];
    if (!next || !this.save.stars[u - 1] || this.gatedWorld()) return false;
    this.save.unlocked = u + 1; saveSave(this.save);
    return next.chapter !== LG.LEVELS[u - 1].chapter;
  };
  Game.prototype.streakNow = function () {
    var s = this.save.streak, dn = dayIndex();
    if (s.last >= dn - 1) return s.n;
    return s.n && dn - s.last - 1 <= this.save.freeze ? s.n : 0; // a freeze will cover the missed days
  };
  Game.prototype.addDrops = function (n) { if (n > 0) { this.save.drops += n; this.gained = (this.gained || 0) + n; } };
  var LEAGUE = { finish: 20, perStar: 10, endless: 5, star: 10, boss: 50 };
  var STREAK_PRIZE = { 3: 20, 7: 50, 14: 100, 30: 250 };
  Game.prototype.weekly = function () {
    var w = weekIndex();
    if (this.save.weekly.w !== w) this.save.weekly = { w: w, best: {}, paid: false };
    return this.save.weekly;
  };
  Game.prototype.weeklyEnds = function () {
    var left = 7 * (weekIndex() + 1) - dayIndex() - 1;
    return (left > 0 ? left + 'd ' : '') + this.untilTomorrow();
  };
  Game.prototype.untilTomorrow = function () {
    var d = new Date(), m = 24 * 60 - (d.getHours() * 60 + d.getMinutes());
    return Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  };

  Game.prototype.gateNote = function (ci) {
    var need = this.worldGate(ci), have = this.totalStars(), prev = ci ? LG.THEMES[ci - 1].name : '';
    var prevDone = LG.LEVELS.some(function (l, k) { return l.chapter === ci && k === this.save.unlocked; }, this) && !!this.save.stars[this.save.unlocked - 1];
    if (have >= need) return 'Finish ' + prev + ' to open this world';
    if (prevDone) return 'Earn ' + (need - have) + ' more stars to open this world';
    return 'Finish ' + prev + ' and hold ' + need + ' stars to open this world';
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
        '<div class="gate-note">' + self.gateNote(ci) + '</div>';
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
      // worlds off screen are not drawn until scrolled to (content-visibility), with their real height
      // kept, so the map opens quickly however many levels there are
      sec.style.containIntrinsicSize = 'auto ' + (h + 106) + 'px';
      path.innerHTML = '<svg class="line" viewBox="0 0 100 ' + h + '" preserveAspectRatio="none"><path d="' + d + '" vector-effect="non-scaling-stroke"/><path class="done" d="' + dDone + '" vector-effect="non-scaling-stroke"/></svg>';
      // one string for the whole world and one tap handler for the map (below): far quicker to build
      var nodes = '';
      lv.forEach(function (o, k) {
        var lk = o.i + 1 > self.save.unlocked, st = self.save.stars[o.i] || 0, cls = 'node';
        if (lk) cls += ' locked'; else if (st) cls += ' done';
        if (o.i === cur && !lk) cls += ' current';
        if (LG.LEVELS[o.i].boss) cls += ' boss';
        nodes += '<button class="' + cls + '" data-i="' + o.i + '" style="left:' + pts[k][0] + '%;top:' + pts[k][1] + 'px;--fill:' + (st ? 30 + st * 22 : 0) + '%">' +
          '<span class="liq"></span>' + (lk ? '<svg class="lock" viewBox="0 0 24 24"><use href="#i-lock"/></svg>' : '<span class="n">' + (o.i + 1) + '</span>') +
          '<span class="st">' + [0, 1, 2].map(function (q) { return STAR.replace('<svg', '<svg class="' + (q < st ? 'on' : '') + '"'); }).join('') + '</span></button>';
      });
      path.insertAdjacentHTML('beforeend', nodes);
      if (path.querySelector('.node.current')) scrollTo = path.querySelector('.node.current');
      sec.appendChild(path); wrap.appendChild(sec);
    });
    wrap.onclick = function (e) {
      var b = e.target.closest && e.target.closest('.node'); if (!b) return;
      if (b.classList.contains('locked')) { self.audio.thud(0); haptic(20, 60); b.classList.add('shake'); setTimeout(function () { b.classList.remove('shake'); }, 400); return; }
      self.audio.click(); self.playLevel(+b.dataset.i);
    };
    if (scrollTo) setTimeout(function () {
      var top = wrap.getBoundingClientRect().top, sec = scrollTo.closest('.world') || scrollTo;
      var secY = sec.getBoundingClientRect().top - top + wrap.scrollTop, nodeY = scrollTo.getBoundingClientRect().top - top + wrap.scrollTop;
      // keep the world's own heading on screen when the level is near its top
      wrap.scrollTop = Math.max(0, nodeY - secY < wrap.clientHeight * 0.55 ? secY - 8 : nodeY - wrap.clientHeight * 0.35);
    }, 30);
  };

  Game.prototype.playLevel = function (i) {
    this.mode = 'level'; this.levelIndex = i; console.info('LG level ' + (i + 1));
    this.state = 'play';
    this.loadSim(LG.LEVELS[i]);
    this.show('hud');
    this.updateHud();
    this.meet(this.def.boss ? 'Boss level: fill every cup in ' + this.def.limit + ' taps or fewer.' : this.def.hint, this.def.boss ? 3200 : undefined);
  };

  Game.prototype.playCustom = function (def, msg, autoPath) {
    this.mode = 'custom'; this.state = 'play';
    this.loadSim(def);
    this.auto = autoPath ? { path: autoPath, i: 0 } : null;
    this.show('hud'); this.updateHud();
    this.meet(msg, 3400);
  };
  // where Back goes from a level, for every mode
  Game.prototype.goBack = function () {
    if (this.mode === 'endless') this.leaveRun();
    else if (this.mode === 'daily') this.startTitle();
    else if (this.mode === 'weekly') { this.startTitle(); this.openWeekly(); }
    else if (this.mode === 'custom') this.maker.back();
    else this.showLevels();
  };

  // The first board with a new element pauses on a short card about it. Then the board's own note.
  Game.prototype.meet = function (note, ms) {
    var map = this.def.map.join(''), self = this, el = null;
    for (var i = 0; i < ELEMENTS.length && !el; i++) if (!this.save.seen[ELEMENTS[i].k] && elementOn(ELEMENTS[i], map)) el = ELEMENTS[i];
    if (!el) { this.state = 'play'; if (note) this.toast(note, ms || 3800); return; }
    this.save.seen[el.k] = 1; saveSave(this.save);
    this.state = 'paused';
    $('intro-sw').className = 'intro-sw ' + el.k;
    var live = this.introView && this.introView.show(el.k);
    $('intro-sw').style.display = live ? 'none' : ''; $('intro-canvas').style.display = live ? '' : 'none';
    $('intro-name').textContent = el.name;
    $('intro-text').textContent = el.text;
    $('overlay-intro').classList.add('show');
    this.audio.click();
    this._introNext = function () { $('overlay-intro').classList.remove('show'); self.introView.stop(); self.meet(note, ms); };
  };
  Game.prototype.closeIntro = function () {
    if (!$('overlay-intro').classList.contains('show')) return false;
    var f = this._introNext; this._introNext = null; if (f) f(); else { $('overlay-intro').classList.remove('show'); this.introView.stop(); }
    return true;
  };

  Game.prototype.playDaily = function () {
    this.mode = 'daily'; this.state = 'play';
    var n = dayIndex();
    this.loadSim(dailyLevel(n));
    this.show('hud'); this.updateHud(); this.meet(this.def.hint);
  };

  // ---------- endless: solver-checked levels back to back on a budget of spare taps ----------
  var RUN_SPARE = 5, RUN_MAX_SPARE = 9;
  Game.prototype.startEndless = function () {
    var seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
    this.run = { k: 0, spare: RUN_SPARE, rng: seed || 1, used: {}, over: false, best0: this.save.endless.best };
    this.save.endless.runs++; saveSave(this.save);
    this.playEndless();
  };
  Game.prototype.runRand = function () { var r = this.run; r.rng ^= r.rng << 13; r.rng >>>= 0; r.rng ^= r.rng >>> 17; r.rng ^= r.rng << 5; r.rng >>>= 0; return r.rng / 4294967296; };
  Game.prototype.pickEndless = function () {
    var pool = LG.ENDLESS || [], r = this.run, want = Math.min(2 + Math.floor(r.k / 3), 7), best = null, bd = 1e9, cands = [];
    for (var i = 0; i < pool.length; i++) {
      if (r.used[i]) continue;
      var d = Math.abs(pool[i].par - want);
      if (d < bd) { bd = d; cands = [i]; } else if (d === bd) cands.push(i);
    }
    if (!cands.length) { r.used = {}; return this.pickEndless(); }
    var pick = cands[Math.floor(this.runRand() * cands.length)]; r.used[pick] = 1;
    var b = pool[pick];
    return { name: 'Endless ' + (r.k + 1), chapter: b.chapter, par: b.par, path: b.path || '', cups: b.cups, map: b.map, endless: true };
  };
  Game.prototype.playEndless = function () {
    this.mode = 'endless'; this.state = 'play';
    this.loadSim(this.pickEndless());
    this.show('hud'); this.updateHud();
    this.meet(this.run.k ? '' : 'Every tap over par costs a spare tap. Beat par to earn one back.', 4200);
  };
  Game.prototype.spend = function (n, why) {
    var r = this.run; r.spare -= n;
    if (n > 0) this.toast(why + ': ' + n + ' spare ' + (n === 1 ? 'tap' : 'taps'), 1600);
    if (r.spare < 0) { this.runOver(); return true; }
    return false;
  };
  Game.prototype.runOver = function () {
    var r = this.run, e = this.save.endless; r.over = true;
    r.afterWin = this.state === 'result' && this.lastWin;
    this.ended = true; this.state = 'result'; this.lastWin = false; $('stuck').classList.remove('show'); document.body.classList.remove('stuck-on'); this._nudge = false;
    var newBest = r.k > (r.best0 || 0) && r.k > 1; if (r.k > e.best) e.best = r.k; saveSave(this.save);
    this.audio.fail();
    $('res-title').textContent = 'Run over';
    $('res-sub').textContent = 'You poured ' + r.k + (r.k === 1 ? ' level' : ' levels') + ' in a row.';
    $('res-badge').className = 'badge' + (newBest ? ' show' : ''); $('res-badge').textContent = 'New best';
    $('res-prog-label').textContent = 'Best run ' + e.best;
    $('res-prog-fill').style.width = Math.round(100 * Math.min(1, r.k / Math.max(1, e.best))) + '%';
    document.querySelectorAll('#res-stars svg').forEach(function (el) { el.setAttribute('class', ''); });
    $('btn-res-replay').textContent = 'Again'; $('btn-res-replay').style.display = '';
    $('btn-res-share').textContent = 'Share'; $('btn-res-share').style.display = r.k ? '' : 'none';
    $('btn-res-next').textContent = 'Home';
    $('btn-res-replay').className = 'btn primary'; $('btn-res-share').className = 'btn glass'; $('btn-res-next').className = 'btn glass';
    $('overlay-result').classList.add('fail');
    this.show('overlay-result'); $('btn-undo').classList.add('hide'); this.postScore(); this.boardLink();
    // one ad per run buys three more spare taps
    $('btn-res-continue').classList.toggle('show', !r.continued && LG.ads.mode() === 'ready');
  };
  Game.prototype.continueRun = function () {
    var r = this.run, self = this;
    if (!r || !r.over || r.continued) return;
    this.audio.click();
    var cb = $('btn-res-continue'), label = cb.textContent;
    if (cb.classList.contains('busy')) return;
    cb.classList.add('busy'); cb.innerHTML = '<i class="spin"></i>Opening the ad…';
    LG.ads.rewarded('continue', function (res) {
      cb.classList.remove('busy'); cb.textContent = label;
      if (res === 'no') { self.toast('The ad was closed early, so the run stays over', 2400); return; }
      if (res === 'none') { $('btn-res-continue').classList.remove('show'); self.toast('No ad could play just now', 2000); return; }
      $('btn-res-continue').classList.remove('show');
      r.over = false; r.continued = true; r.spare = 3; self.lastWin = false;
      if (r.afterWin) { self.playEndless(); self.toast('+3 spare taps. Keep going!', 2000); return; }
      self.mode = 'endless'; self.loadSim(self.def); self.state = 'play';
      self.show('hud'); self.updateHud(); self.toast('+3 spare taps. Keep going!', 2000);
    });
  };

  Game.prototype.leaveRun = function () {
    var r = this.run, e = this.save.endless;
    if (r && !r.over && r.k > e.best) { e.best = r.k; saveSave(this.save); this.postScore('endless'); }
    this.startTitle();
  };

  Game.prototype.restart = function () {
    if (this.state !== 'play' && this.state !== 'result') return;
    if (this.mode === 'endless') {
      if (this.run.over) { this.startEndless(); return; }
      // a restart mid-level costs a spare tap; retrying after a dead end was already paid for
      if (this.state === 'play' && this.taps > 0 && this.spend(1, 'Restart')) return;
    }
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
    $('hud-title').textContent = this.mode === 'daily' || this.mode === 'weekly' || this.mode === 'custom' ? this.def.name : this.mode === 'endless' ? 'Endless · ' + (this.run.k + 1) : (this.levelIndex + 1) + ' · ' + this.def.name;
    $('hud-taps').textContent = this.taps;
    // three stars that drop away as taps pass par and par + 2; no limit on taps
    var par = this.def.par || 0, html = '', st = par ? this.starsFor(Math.max(this.taps, 0)) : 3;
    for (var p = 0; p < 3; p++) html += '<svg class="' + (p < st ? '' : 'off') + '"><use href="#i-star"/></svg>';
    var left = this.def.limit ? Math.max(0, this.def.limit - this.taps) : null;
    $('hud-pips').innerHTML = html + '<b>PAR ' + (par || '?') + '</b>' + (this.mode === 'endless' ? '<b class="spare">SPARE ' + Math.max(0, this.run.spare) + '</b>' : '') +
      (left !== null ? '<b class="boss' + (left <= 1 ? ' low' : '') + '">BOSS \u00b7 ' + left + ' LEFT</b>' : '');
    // a gentle way out once a run has drifted well past par
    this._nudge = this.nudgeOn(); $('stuck').classList.toggle('show', this._nudge);
    $('hud-taps').classList.toggle('over', par && this.taps > par);
    $('btn-undo').classList.toggle('hide', !this.undoStack || !this.undoStack.length || this.state !== 'play' || this.mode === 'endless');
    var canHint = !!this.def.path && !(this.mode === 'custom' && this.def.testing);
    $('btn-hint').classList.toggle('hide', this.state !== 'play' || !canHint);
    // the Stuck bar only names what this board offers
    var open = this.hintKey === this.levelKey(), adm = LG.ads.mode();
    var far = this.far && this.far.moves === this.moves && this.mode !== 'endless';
    this.farBack = far ? this.backToWinnable() : 0; if (this.farBack >= this.taps) this.farBack = 0;
    $('btn-stuck-restart').textContent = this.farBack ? 'Back ' + this.farBack + (this.farBack === 1 ? ' tap' : ' taps') : 'Restart';
    $('stuck-text').textContent = far ? 'No way in the next ' + this.far.clear + ' taps. ' + (this.farBack ? 'Go back to your last winnable tap?' : 'Start again?') : !canHint ? 'Stuck? Try a fresh start.' : this.mode === 'endless' ? 'Stuck? A hint or a restart costs 1 spare tap.' :
      open || adm === 'free' ? 'Stuck? The bulb shows which side to tap next.' : this.save.freeHints > 0 ? 'Stuck? Tap the bulb. You have ' + this.save.freeHints + ' free ' + (this.save.freeHints === 1 ? 'hint' : 'hints') + '.' : 'Stuck? Hints for a level cost a short ad or 20 drops.';
    // what the bulb costs, on the bulb itself
    var badge = $('hint-badge'), bt = '';
    if (canHint) bt = this.mode === 'endless' ? '\u22121 tap' : open || adm === 'free' ? '' : this.save.freeHints > 0 ? 'FREE' : adm === 'ready' ? 'AD' : HINT_PRICE + ' DROPS';
    badge.textContent = bt; badge.classList.toggle('show', !!bt); badge.classList.toggle('free', bt === 'FREE');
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
    document.addEventListener('pointerdown', function () { self.lastInput = performance.now(); }, true);

    this.canvas.addEventListener('pointerdown', function (e) {
      if (self.state !== 'play' || self.ended) return;
      e.preventDefault();
      var dir = e.clientX < self.cssW / 2 ? -1 : 1;
      if (self.auto) { self.auto = null; self.clearGuide(); self.toast('Your turn now.', 1400); }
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
    $('btn-hud-back').onclick = function () { self.audio.click(); self.goBack(); };
    $('btn-endless').onclick = function () { self.audio.click(); self.startEndless(); };
    $('btn-weekly').onclick = function () { self.audio.click(); self.openWeekly(); };
    $('btn-weekly-close').onclick = function () { self.audio.click(); $('overlay-weekly').classList.remove('show'); self.startTitle(); };
    $('shop-freeze').onclick = function () { self.buyFreeze(); };
    $('btn-hud-restart').onclick = function () { self.audio.click(); self.restart(); };
    $('btn-stuck-restart').onclick = function () { self.audio.click(); if (self.farBack) { self.backN = self.farBack; self.undoBack(); } else self.restart(); };
    $('btn-intro-ok').onclick = function () { self.closeIntro(); };
    // a tap beside the card closes it too, the same as Got it
    $('overlay-intro').onclick = function (e) { if (e.target === $('overlay-intro')) self.closeIntro(); };
    $('set-howto').onclick = function () { self.audio.click(); $('overlay-settings').classList.remove('show'); self.howto.open(); };
    $('btn-res-next').onclick = function () { self.audio.click(); self.resultNext(); };
    $('btn-res-replay').onclick = function () { self.audio.click(); self.restart(); };
    $('btn-res-continue').onclick = function () { self.continueRun(); };
    $('set-privacy').onclick = function () { self.audio.click(); LG.ads.privacyOptions(); };
    $('btn-res-share').onclick = function () { self.audio.click(); if (self.lastWin || (self.mode === 'endless' && self.run.over)) self.share(); else self.undoBack(); };
    $('btn-undo').onclick = function () { self.undo(); };
    $('btn-hint').onclick = function () { self.hint(); };
    Array.prototype.forEach.call(document.querySelectorAll('#set-look button'), function (b) {
      b.onclick = function () { self.audio.click(); self.setLook(b.dataset.look); };
    });
    $('btn-skins').onclick = function () { self.audio.click(); self.openSkins(); };
    $('btn-skins-close').onclick = function () { self.audio.click(); self.armed = null; $('overlay-skins').classList.remove('show'); self.startTitle(); };
    $('btn-settings').onclick = function () { self.audio.click(); self.openSettings(); };
    $('btn-settings-close').onclick = function () { self.audio.click(); $('overlay-settings').classList.remove('show'); };
    // smoothness test (temporary, see bench.js)
    $('set-bench').onclick = function () {
      self.audio.click(); $('overlay-settings').classList.remove('show');
      if (self.bench || !LG.Bench) return;
      self.bench = new LG.Bench(self); self.bench.start();
    };
    [['set-sound', 'sound'], ['set-music', 'music'], ['set-haptics', 'haptics'], ['set-fps', 'fps'], ['set-oldglass', 'oldGlass'], ['set-noanim', 'noAnim']].forEach(function (p) {
      $(p[0]).onclick = function () {
        self.save[p[1]] = !self.save[p[1]]; saveSave(self.save); self.refreshSettings(); self.applySpeedTest();
        if (p[1] === 'sound') self.audio.setEnabled(self.save.sound);
        if (p[1] === 'music') self.audio.setMusic(self.save.music);
        if (p[1] === 'haptics' && self.save.haptics) haptic(30, 150);
        self.audio.click();
      };
    });
  };

  Game.prototype.openSettings = function () {
    var v = ''; try { v = root.AndroidBridge && root.AndroidBridge.version ? root.AndroidBridge.version() : ''; } catch (e) { }
    var bn = v ? String(v).split('.').pop() : '';
    $('set-version').textContent = 'Liquid Gravity' + (bn ? ' · Build ' + bn : '') + ' · by URUJ Labs';
    $('set-privacy').classList.toggle('hide', !LG.ads.privacyRequired());
    this.refreshSettings(); this.refreshAccount(); $('overlay-settings').classList.add('show'); };
  Game.prototype.refreshSettings = function () {
    $('set-sound').classList.toggle('on', this.save.sound);
    $('set-music').classList.toggle('on', this.save.music);
    $('set-haptics').classList.toggle('on', this.save.haptics);
    $('set-fps').classList.toggle('on', !!this.save.fps);
    $('fps-readout').classList.toggle('hide', !this.save.fps);
    // speed test switches, only while the frame rate shows (they exist to compare numbers)
    $('set-speedtest').classList.toggle('hide', !this.save.fps);
    $('set-oldglass').classList.toggle('on', !!this.save.oldGlass);
    $('set-noanim').classList.toggle('on', !!this.save.noAnim);
    var look = this.save.look;
    Array.prototype.forEach.call(document.querySelectorAll('#set-look button'), function (b) { b.classList.toggle('sel', b.dataset.look === look); });
  };

  Game.prototype.turn = function (dir, sx, sy) {
    this.undoStack.push({ sim: this.sim.clone(), target: this.view.target, angle: this.view.angle, taps: this.taps, steps: this.cupSteps.slice(), moves: this.moves, calm: this.calmTaps });
    if (this.undoStack.length > 16) this.undoStack.shift();
    // a tap on a still board is the kind every route assumes; one made while liquid still moves isn't
    this.calmTaps = (this.taps === 0 ? true : this.calmTaps !== false) && (this.stillT || 0) > 0.4;
    this.coach.reset(); this.pendingHint = false; this.sinceTap = 0; $('btn-hint').classList.remove('wait');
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
    if (this.mode === 'endless') return;
    if (!this.undoStack.length || (this.state !== 'play' && this.state !== 'result')) return;
    var u = this.undoStack.pop();
    this.coach.reset(); this.pendingHint = false; $('btn-hint').classList.remove('wait');
    this.sim = u.sim; this.taps = u.taps; this.cupSteps = u.steps; this.moves = u.moves || ''; this.calmTaps = u.calm !== false;
    this.view.target = u.target; this.view.vel = (u.angle - this.view.angle) * 2; this.view.pulse = 1;
    this.ended = false; this.failT = 0; this.winT = 0; this.state = 'play'; this.stranded = false; this.strandAcc = 0; this.stillT = 0; this.sinceTap = 0;
    this.fx.clear(); this.show('hud'); this.updateHud();
    if (quiet) return;
    this.clearGuide();
    this.audio.undo ? this.audio.undo() : this.audio.whoosh(-1); haptic(18, 90);
  };

  // ---------- hints ----------
  // Every level carries the solver's route in def.path. A hint shows the next tap on that
  // route. If the taps so far have left the route, it first steps back to where they left it.
  // Hints: three starter hints are free; after that a level's hints cost a rewarded ad or drops.
  Game.prototype.hint = function () {
    if (this.state !== 'play' || this.ended || !this.def.path) return;
    var self = this;
    this.audio.click();
    // a second press while it is still looking stops the wait (nothing is charged again)
    if (this.pendingHint) {
      this.pendingHint = false; $('btn-hint').classList.remove('wait');
      this.toast('Stopped waiting. Press the bulb again any time.', 2000); return;
    }
    // in endless a hint is paid for with a spare tap, like a restart
    if (this.mode === 'endless') {
      if (this.run.spare < 1) { this.toast('No spare taps left for a hint', 1800); return; }
      if (this.spend(1, 'Hint')) return;
      this.updateHud(); this.giveHint(); return;
    }
    // one payment opens hints for the rest of this level: an ad, or drops
    if (this.hintKey === this.levelKey()) { this.giveHint(); return; }
    this.openHintAsk();
  };
  var HINT_PRICE = 20;
  Game.prototype.levelKey = function () {
    var d = this.def || {}; return this.mode + '|' + (d.name || '') + '|' + (d.map ? d.map.join('') : '');
  };
  Game.prototype.openHintAsk = function () {
    var self = this;
    if (LG.ads.mode() === 'free') { this.hintKey = this.levelKey(); this.updateHud(); this.giveHint(); return; }
    var ad = $('btn-hint-ad'), dr = $('btn-hint-drops'), fr = $('btn-hint-free'), note = $('hint-drops-note'), earn = $('btn-hint-earn');
    var unlock = function () { clearInterval(self._adPoll); self.closeHintAsk(); self.hintKey = self.levelKey(); self.updateHud(); self.giveHint(); };
    fr.classList.toggle('hide', !(this.save.freeHints > 0));
    fr.textContent = 'Use a free hint (' + this.save.freeHints + ' left)';
    // the card's buttons follow what can be done right now; an ad that loads while it is open turns on by itself
    var paint = function () {
      var m = LG.ads.mode(), adOk = m === 'ready', free = self.save.freeHints > 0, enough = self.save.drops >= HINT_PRICE;
      if (ad.classList.contains('busy')) return;
      ad.textContent = adOk ? 'Watch a short ad' : 'No ad available right now';
      ad.classList.toggle('off', !adOk); ad.disabled = !adOk;
      ad.className = 'btn ' + (adOk && !free ? 'primary' : 'glass') + (adOk ? '' : ' off');
      dr.textContent = 'Use ' + HINT_PRICE + ' drops (you have ' + self.save.drops + ')';
      dr.className = 'btn ' + (!adOk && !free && enough ? 'primary' : 'glass') + (enough ? '' : ' off');
      note.classList.toggle('hide', enough);
      note.textContent = 'You need ' + (HINT_PRICE - self.save.drops) + ' more drops. You get them from the daily drop, new stars, endless runs and the weekly five.';
      earn.classList.toggle('hide', enough || self.mode === 'daily');
    };
    paint();
    clearInterval(this._adPoll); this._adPoll = setInterval(function () { if (!$('overlay-hintask').classList.contains('show')) { clearInterval(self._adPoll); return; } paint(); }, 1000);
    fr.onclick = function () {
      if (!(self.save.freeHints > 0)) return;
      self.audio.click(); self.save.freeHints--; saveSave(self.save); unlock();
    };
    this.state = 'paused';
    $('overlay-hintask').classList.add('show');
    ad.onclick = function () {
      if (ad.disabled || ad.classList.contains('busy')) return;
      self.audio.click();
      // the ad can take a moment to open: the button says so
      ad.classList.add('busy'); ad.innerHTML = '<i class="spin"></i>Opening the ad…';
      LG.ads.rewarded('hint', function (r) {
        ad.classList.remove('busy'); paint();
        // only an ad watched to the end (or a build with no ads at all) gives the hint
        if (r === 'yes' || r === 'free') { unlock(); return; }
        if (r === 'no') { self.toast('The ad was closed early, so no hint this time.', 2400); return; }
        self.toast('The ad couldn\'t open, so nothing was used. You can use drops instead.', 2800);
      });
    };
    dr.onclick = function () {
      if (self.save.drops < HINT_PRICE) { self.audio.thud(0); self.toast('You need ' + (HINT_PRICE - self.save.drops) + ' more drops', 1800); return; }
      self.audio.click(); self.save.drops -= HINT_PRICE; saveSave(self.save); unlock();
    };
    earn.onclick = function () { self.audio.click(); clearInterval(self._adPoll); self.closeHintAsk(); self.playDaily(); };
    $('btn-hint-cancel').onclick = function () { self.audio.click(); clearInterval(self._adPoll); self.closeHintAsk(); };
  };
  Game.prototype.closeHintAsk = function () {
    var el = $('overlay-hintask');
    if (!el || !el.classList.contains('show')) return false;
    el.classList.remove('show');
    if (this.state === 'paused') this.state = 'play';
    return true;
  };
  Game.prototype.giveHint = function () {
    if (this.state !== 'play' || this.ended) return;
    this.save.hints++; saveSave(this.save);
    this.pendingHint = true;
    if (!this.showHint()) {
      // the next tap is only shown on a still board, the way every route is proven
      var moving = !(this.stillT > 0.4);
      this.toast(moving ? 'Let the liquid settle. The bulb will show your next tap.' : 'Finding a way from here…', 2600);
    }
  };
  // Lights the side to tap next, if it is known for the board as it stands. The route in the
  // level is used while the taps follow it; off that route, the coach works one out.
  Game.prototype.showHint = function () {
    if (!this.pendingHint || this.state !== 'play' || this.ended) return false;
    if (!(this.stillT > 0.4)) return false;
    var m = this.moves || '', path = this.def.path || '', c = this.coach.cur, next = null, left = 0;
    if (c && c.state === 'win' && c.moves === m && c.path) { next = c.path[0]; left = c.path.length; }
    // the level's own route only from the start, or when the coach can't run; after that the
    // coach works from the board as it really is, since routes depend on how the liquid fell
    else if (path && path.length > m.length && path.indexOf(m) === 0 && (!m.length || this.calmTaps || (c && c.state === 'off'))) { next = path[m.length]; left = path.length - m.length; }
    if (!next) { $('btn-hint').classList.add('wait'); return false; }
    this.pendingHint = false; $('btn-hint').classList.remove('wait');
    this.guide(next);
    this.toast('Next: turn ' + (next === 'L' ? 'left' : 'right') + (left > 1 ? '  (' + left + ' taps to go)' : '  (last tap)'), 3000);
    haptic(12, 80);
    return true;
  };
  // the coach's answer for the board as it stands
  // while the bulb waits on the coach, show how far the search has got and how to stop waiting
  Game.prototype.onCoachProgress = function (c) {
    if (!this.pendingHint || c.moves !== this.moves || this.state !== 'play') return;
    this.toast('Finding a way from here\u2026 ' + Math.round(100 * c.progress) + '%. Press the bulb again to stop waiting.', 1600);
  };
  Game.prototype.onCoach = function (c) {
    if (c.state === 'win') { this.winnable[c.moves] = true; if (this.pendingHint) this.showHint(); return; }
    if (c.state === 'off') { if (this.pendingHint) this.showHint(); return; }
    if (c.state !== 'win') $('btn-hint').classList.remove('wait');
    if (c.state === 'unknown' && this.pendingHint && c.moves === this.moves) { this.pendingHint = false; this.toast('No short way found from here. Undo a tap or start again.', 3000); }
    if (c.state === 'noway' && c.moves === this.moves && this.state === 'play' && !this.ended && !this.def.noCard) this.lose('noway');
    // no way within the next few taps, but not proven impossible: a way back, not a game over
    if (c.state === 'far' && c.moves === this.moves && this.state === 'play' && !this.ended) {
      this.far = { moves: c.moves, clear: c.clear };
      if (this.pendingHint) { this.pendingHint = false; this.toast('No way in the next ' + c.clear + ' taps from here. Go back a few taps or start again.', 3200); }
      this.updateHud();
    }
  };
  // how many taps back the last board that could still be won is (0: none within reach)
  Game.prototype.backToWinnable = function () {
    var st = this.undoStack;
    for (var k = 1; k <= st.length; k++) if (this.winnable[st[st.length - k].moves || '']) return k;
    return 0;
  };
  Game.prototype.undoBack = function () {
    var n = this.backN || 1;
    for (var i = 0; i < n - 1; i++) this.undo(true);
    this.undo();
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
    // one game loop only. A second callback for the same screen refresh means a second loop got
    // started (a pause and resume while a frame was still waiting, as when an ad or another app
    // covers the game); it ends here instead of doing every frame twice.
    if (ts === this.rafTs) { this.dupFrames = (this.dupFrames || 0) + 1; return; }
    this.rafTs = ts;
    this.rafId = requestAnimationFrame(this._loop);
    // battery: screens that cover the board draw nothing; the title draws at 30 fps,
    // and a board that has gone still drops to 20 fps until something moves again.
    // Skipped frames return at once, so they cost next to nothing.
    // the screen's own refresh rate, from the time between refreshes (for the frame rate readout)
    var raw = this.rawT ? ts - this.rawT : 0; this.rawT = ts;
    if (raw > 2 && raw < 60) { var rw = this.rawDts || (this.rawDts = []); rw.push(raw); if (rw.length > 120) rw.shift(); }
    if (this.state === 'levels' || this.state === 'maker') { this.idleT = 0; this.last = ts; return; }
    // the title runs at full speed for a while after any touch, then eases down to 30 fps
    // ...and also while a card (how to play, settings, leaders and so on) covers it
    if (!this.coverAt || ts - this.coverAt > 400) { this.coverAt = ts; this.covered = !!document.querySelector('section.screen.show[id^="overlay-"]'); }
    var titleIdle = this.state === 'title' && ((ts - (this.lastInput || 0)) > 20000 || this.covered);
    var gap = this.bench ? 0 : (titleIdle ? 33 : ((this.idleT || 0) > 1.5 ? 50 : 0)); // smoothness test: always full speed
    if (gap && ts - this.last < gap - 4) return;
    // 90, 120 and 144 Hz screens: the physics moves 60 times a second, so a frame that would show
    // no new step is skipped. Each frame drawn shows the liquid one step on, and none is wasted.
    if (!gap && this.state !== 'paused' && this.screenHz() > 75 && this.acc + (ts - this.last) / 1000 < STEP - 0.0005) return;
    var dt = Math.min(0.05, Math.max(0.001, (ts - this.last) / 1000)); this.last = ts;
    this.time += dt;
    var tA = performance.now();
    if (this.bench) this.bench.tick(ts); // smoothness test: scripted taps and phases; sharpness held
    else this.perfContext();
    // only frames drawn at full speed say how fast the phone is; slowed-down ones are slow on purpose
    if (!gap && !this.wasThrottled && !this.bench) this.trackPerf(dt);
    this.wasThrottled = !!gap;
    // optional readout (Settings > Show frame rate): full-speed frame rate and sharpness
    if (this.save.fps && ts - (this.fpsAt || 0) > 500) {
      this.fpsAt = ts;
      var rws = (this.rawDts || []).slice().sort(function (a, b) { return a - b; }), hz = rws.length ? Math.round(1000 / rws[rws.length >> 1]) : 0;
      this.fpsReadout(gap, hz);
    }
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
    var tB = performance.now();
    if (this.state !== 'paused') {
      this.acc += dt;
      var steps = 0;
      while (this.acc >= STEP && steps < 3) { sim.step(); this.handleEvents(); this.acc -= STEP; steps++; }
      if (steps === 3) this.acc = 0;
    }
    var tC = performance.now();
    var gx = Math.sin(v.angle), gy = Math.cos(v.angle);
    this.fx.update(dt, gx, gy);
    if (this.state === 'play' || this.state === 'result') this.checkEnd(dt);
    var tD = performance.now();
    if (this.state !== 'levels') { this.glassFrame(); this.renderer.timeGpu = !!this.save.fps; this.renderer.render(sim, v, this.fx, this.time, dt); }
    var tE = performance.now();
    this.drawHud2d();
    var tF = performance.now();
    if (this.state === 'play' && this.rec) {
      // a square around the board, wide enough to keep it in view while the world turns
      var cw = this.canvas.width, ch = this.canvas.height, side = Math.min(cw, ch, v.scale * Math.max(sim.W, sim.H) * 1.55);
      this.rec.capture(dt, this.canvas, this.hud, { x: clamp(v.ox - side / 2, 0, cw - side), y: clamp(v.oy - side / 2, 0, ch - side), s: side });
    }
    // pouring sound follows how much liquid is moving fast
    if (this.audio.flow && (this.frameNo = (this.frameNo || 0) + 1) % 3 === 0) {
      var fast = 0, cx = 0, n = Math.min(sim.n, 1500), ft = [0, 0, 0];
      for (var q = 0; q < n; q++) { var sp = sim.vx[q] * sim.vx[q] + sim.vy[q] * sim.vy[q]; if (sp > 0.0016) { fast++; cx += sim.x[q]; ft[sim.t[q]]++; } }
      var amt = this.state === 'play' || this.state === 'result' ? Math.min(1, fast / 260) : 0;
      this.audio.flow(amt, fast ? clamp((cx / fast) / sim.W * 2 - 1, -1, 1) * 0.6 : 0, ft[2] > ft[0] && ft[2] > ft[1] ? 2 : (ft[1] > ft[0] ? 1 : 0));
      this.lastFast = fast;
    }
    // how long the board has been still: no turning, no fast liquid, no sparks
    var calm = (this.state === 'play' || this.state === 'paused' || this.state === 'result') && Math.abs(v.target - v.angle) < 0.002 && Math.abs(v.vel) < 0.01 && !this.lastFast && !this.fx.n;
    this.idleT = calm ? (this.idleT || 0) + dt : 0;
    // time spent per frame, for the readout (full-speed frames only)
    if (this.bench) this.bench.after(dt * 1000, tC - tB, tE - tD - (this.renderer.stallMs || 0), tF - tE, performance.now() - tA - (this.renderer.stallMs || 0)); // smoothness test
    if (this.save.fps && !gap) { var P = this.perfSum; P.n++; P.phys += tC - tB; P.draw += tE - tD - (this.renderer.stallMs || 0); P.hud += tF - tE; P.js += performance.now() - tA - (this.renderer.stallMs || 0); }
  };

  // Settings > Show frame rate: frames a second, the screen's rate, sharpness, then where each
  // frame's time goes: physics, drawing (the game's own work to send the picture), the buttons'
  // canvas, the graphics chip (where the phone can tell), and the rest, which is the browser
  // putting the page together.
  Game.prototype.fpsReadout = function (gap, hz) {
    var el = $('fps-readout'), P = this.perfSum, ft = this.fpsShown, f1 = function (x) { return x.toFixed(1); };
    if (!this.hzAt2 || this.time - this.hzAt2 > 2) {
      this.hzAt2 = this.time;
      try { var d = root.AndroidBridge && root.AndroidBridge.displayHz ? String(root.AndroidBridge.displayHz()).split(',') : null; this.devHz = d && d.length === 2 ? d : null; } catch (e) { this.devHz = null; }
    }
    var line1 = (gap ? 'battery saver' : (ft ? Math.round(1 / ft) + ' fps' : '\u2026')) + ' \u00b7 screen ' + (this.devHz ? this.devHz[0] + ' Hz (up to ' + this.devHz[1] + ')' : (hz || '?') + ' Hz') + ' \u00b7 sharpness ' + this.renderScale.toFixed(2) + 'x of ' + this.maxScale.toFixed(2) + 'x';
    var line2 = '';
    if (P.n >= 5) {
      var n = P.n, frame = ft ? ft * 1000 : 0, js = P.js / n, gpu = this.renderer.gpuMs;
      // late: frames that took over 1.5 times a 60 Hz frame (a visible hitch)
      var fts = this.frameTimes.slice(-120), late = fts.length ? Math.round(100 * fts.filter(function (x) { return x > 0.025; }).length / fts.length) : 0;
      var rest = frame ? Math.max(0, frame - js) : 0;
      line2 = 'physics ' + f1(P.phys / n) + ' \u00b7 drawing ' + f1(P.draw / n) + ' \u00b7 buttons ' + f1(P.hud / n) + ' \u00b7 rest ' + f1(rest) + ' ms' +
        '\n' + (gpu != null ? 'graphics chip ' + f1(gpu) + ' ms' + (this.renderer.gpuSync ? ' (sampled)' : '') + ' \u00b7 ' : '') + 'late frames ' + late + '% \u00b7 glass ' + (document.body.classList.contains('gl-glass') ? 'new' : 'old');
      if ((this.probeN = (this.probeN || 0) + 1) % 4 === 0) this.renderer.syncProbe = true; // one timed frame every 2 s while the readout shows
      this.perfSum = { n: 0, phys: 0, draw: 0, hud: 0, js: 0 };
    } else if (this.lastLine2) line2 = this.lastLine2;
    this.lastLine2 = line2;
    el.textContent = line1 + (line2 ? '\n' + line2 : '');
  };

  // Speed test switches (Settings, under Show frame rate). Both are for comparing numbers only and
  // are off for everyone else: old glass puts back the browser's own live blur behind the buttons,
  // and pausing the title animations stops the logo shine, float and Play button glow.
  Game.prototype.applySpeedTest = function () {
    var ft = !!this.save.fps;
    document.body.classList.toggle('gl-glass', !(ft && this.save.oldGlass));
    document.body.classList.toggle('no-anim', !!(ft && this.save.noAnim));
    this.perfSum = { n: 0, phys: 0, draw: 0, hud: 0, js: 0 };
  };

  // Frosted glass behind the menu and game buttons, drawn by the game's own graphics pass: each
  // frame it notes where those buttons are on screen, and the renderer shows the blurred scene
  // through them. The browser then has no backdrop to blur again for every button on every frame.
  Game.prototype.glassFrame = function () {
    var G = this.glassBuf; G.n = 0;
    var list = !document.body.classList.contains('gl-glass') ? null : (this.state === 'title' ? this.glassEls.title : (this.state === 'play' || this.state === 'paused' || this.state === 'result' || this.state === 'bench' ? this.glassEls.hud : null));
    if (this.bench && this.bench.noFrost) list = null; // smoothness test: frost off
    if (!list) { this.renderer.glass = null; return; }
    var sec = this.state === 'title' ? $('screen-title') : $('hud');
    var secOp = +getComputedStyle(sec).opacity; if (!(secOp > 0.005)) { this.renderer.glass = null; return; }
    var cs = this.renderer.w / (this.cssW || root.innerWidth);
    for (var i = 0; i < list.length && G.n < 16; i++) {
      var el = list[i], r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      var st = getComputedStyle(el), op = secOp * (+st.opacity);
      if (!(op > 0.005) || st.visibility === 'hidden') continue;
      var rad = parseFloat(st.borderTopLeftRadius) || 0;
      G.rects[G.n * 4] = r.left * cs; G.rects[G.n * 4 + 1] = r.top * cs; G.rects[G.n * 4 + 2] = r.right * cs; G.rects[G.n * 4 + 3] = r.bottom * cs;
      G.extra[G.n * 2] = rad * cs; G.extra[G.n * 2 + 1] = op;
      G.n++;
    }
    G.blur = 13 * cs;
    this.renderer.glass = G.n ? G : null;
  };

  // The menu and the boards keep their own sharpness: switching between them restores each one's.
  Game.prototype.perfContext = function () {
    var key = this.state === 'title' ? 'title' : 'board';
    if (key === this.pctx) return;
    this.ctxScale[this.pctx] = this.renderScale; this.pctx = key; this.probe = null;
    var sc = this.ctxScale[key] || this.maxScale; this.frameTimes.length = 0;
    if (Math.abs(sc - this.renderScale) > 0.001) { this.renderScale = sc; this.resize(); }
  };

  // Sharpness follows how fast the phone really draws. Only full-speed frames count. A phone that
  // keeps missing frames (over 24 ms on average for 1.5 s) steps down a little; once it has had
  // room to spare for 5 s it steps back up. A size that had to be left twice is not tried again,
  // so the picture never keeps flipping between two sizes.
  // the screen's refresh rate, from the middle of the recent times between refreshes
  Game.prototype.screenHz = function () {
    var rw = this.rawDts; if (!rw || rw.length < 20) return 60;
    if (!this.hzAt || this.time - this.hzAt > 2) { var srt = rw.slice().sort(function (a, b) { return a - b; }); this.hz = 1000 / srt[srt.length >> 1]; this.hzAt = this.time; }
    return this.hz;
  };
  Game.prototype.trackPerf = function (dt) {
    var ft = this.frameTimes; ft.push(dt); if (ft.length > 300) ft.shift();
    this.fpsShown = ft.length >= 30 ? ft.slice(-30).reduce(function (a, b) { return a + b; }, 0) / 30 : 0;
    if (this.time < 4) return;
    var max = this.maxScale, key = this.pctx, avg = function (n) { var t = 0; for (var i = ft.length - n; i < ft.length; i++) t += ft[i]; return t / n; };
    var bad = this.ctxBad[key] || (this.ctxBad[key] = {});
    // after a step down, check that it brought the speed back; if the frames are no quicker, pixels
    // were not what held the phone back, so the sharpness goes back up and stays there
    if (this.probe) {
      if (ft.length < 120) return;
      var now = avg(120), pr = this.probe; this.probe = null;
      if (now > pr.avg * 0.85) {
        this.ctxNoGain[key] = true; this.renderScale = pr.from; ft.length = 0; this.resize();
        console.info('LG sharpness back to ' + pr.from.toFixed(2) + ' (' + key + '): lower did not make it faster');
      }
      return;
    }
    if (!this.ctxNoGain[key] && ft.length >= 90 && avg(90) > 0.024 && this.renderScale > 1.05) {
      bad[this.renderScale.toFixed(2)] = (bad[this.renderScale.toFixed(2)] || 0) + 1;
      this.probe = { from: this.renderScale, avg: avg(90) };
      this.renderScale = Math.max(1, Math.round((this.renderScale - 0.25) * 100) / 100); ft.length = 0; this.resize();
      console.info('LG sharpness down to ' + this.renderScale.toFixed(2) + ' (' + key + ')');
    } else if (ft.length >= 300 && avg(300) < 0.019 && this.renderScale < max - 0.01) {
      var up = Math.min(max, Math.round((this.renderScale + 0.25) * 100) / 100);
      if ((bad[up.toFixed(2)] || 0) < 2) { this.renderScale = up; ft.length = 0; this.resize(); console.info('LG sharpness up to ' + up.toFixed(2) + ' (' + key + ')'); }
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
    // only buzz the phone for the board being played, not the title screen's moving background
    var buzz = this.state === 'play' ? haptic : function () { };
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
          if (Math.random() < 0.2) buzz(8, 60);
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
          this.audio.crackle(this.screenPan(e.x, e.y)); buzz(18, 90);
          break;
        case 'burnt':
          for (k = 0; k < 6; k++) fx.spawn({ x: e.x + (Math.random() - 0.5) * 0.8, y: e.y + (Math.random() - 0.5) * 0.8, vx: (Math.random() - 0.5) * 1.2 - gxw, vy: (Math.random() - 0.5) * 1.2 - gyw, life: 1.4, size: 0.3, grow: 0.4, color: [0.25, 0.22, 0.24], alpha: 0.6, drag: 1, kind: 2 });
          for (k = 0; k < 10; k++) fx.spawn({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, life: 0.7, size: 0.04, color: [1, 0.6, 0.2], alpha: 1.5, grav: 10, drag: 1.5, kind: 1 });
          this.audio.thud(this.screenPan(e.x, e.y)); buzz(30, 140);
          break;
        case 'melt':
          for (k = 0; k < 10; k++) fx.spawn({ x: e.x + (Math.random() - 0.5) * 0.9, y: e.y + (Math.random() - 0.5) * 0.9, vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3, life: 0.7 + Math.random() * 0.5, size: 0.06 + Math.random() * 0.06, color: [0.85, 0.97, 1.0], alpha: 1.2, grav: 6, drag: 1.5, kind: 4 });
          fx.spawn({ x: e.x, y: e.y, vx: -gxw, vy: -gyw, life: 1.2, size: 0.4, grow: 0.6, color: [0.75, 0.85, 0.95], alpha: 0.5, drag: 1, kind: 2 });
          if (this.audio.iceMelt) this.audio.iceMelt(this.screenPan(e.x, e.y)); else this.audio.sizzle(this.screenPan(e.x, e.y));
          buzz(16, 90);
          break;
        case 'dissolve':
          for (k = 0; k < 12; k++) fx.spawn({ x: e.x + (Math.random() - 0.5) * 0.9, y: e.y + (Math.random() - 0.5) * 0.9, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, life: 0.6 + Math.random() * 0.6, size: 0.04 + Math.random() * 0.05, color: [1.0, 0.9, 0.94], alpha: 1.2, grav: 4, drag: 2, kind: 4 });
          fx.spawn({ x: e.x, y: e.y, vx: -gxw * 0.5, vy: -gyw * 0.5, life: 1.0, size: 0.35, grow: 0.5, color: [0.95, 0.85, 0.9], alpha: 0.4, drag: 1, kind: 2 });
          if (this.audio.dissolve) this.audio.dissolve(this.screenPan(e.x, e.y));
          buzz(12, 70);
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
      if (st > self.cupSteps[ci]) { self.cupSteps[ci] = st; self.audio.fillTick(st, c.fluid, self.screenPan(c.cx, c.cy)); buzz(6, 50); }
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
    if (this.strandAcc > 0.25 && !this.def.noCard) { this.strandAcc = 0; this.stranded = sim.stranded(); }
    if (this.stranded) { this.failT += dt; if (this.failT > 1.6) this.lose('blocked'); }
    else this.failT = 0;
    // a still board after par taps with cups still open: offer the hint and restart bar
    // settled = the turn is done and the liquid has stopped, or has kept moving for as long as the
    // solver ever waits after a tap (260 steps), so boards with a liquid that never quite rests still settle
    this.sinceTap = (this.sinceTap || 0) + dt;
    var still = Math.abs(this.view.target - this.view.angle) < 0.02 && (sim.kineticEnergy() < 4e-5 || this.sinceTap > 4.4);
    this.stillT = still ? (this.stillT || 0) + dt : 0;
    // a boss level is lost once its taps are used up and the liquid has come to rest
    if (this.def.limit && this.taps >= this.def.limit && still && this.stillT > 1.2 && this.state === 'play') { this.lose('limit'); return; }
    // Surprise me plays its own solution: one tap each time the liquid settles
    if (this.auto && still && this.stillT > 0.6) {
      var a = this.auto;
      if (a.i < a.path.length) {
        var d = a.path[a.i++];
        this.guide(d); this.turn(d === 'L' ? -1 : 1); this.auto = a;
        this.toast('Watch: turn ' + (d === 'L' ? 'left' : 'right') + '  (' + a.i + ' of ' + a.path.length + ')', 1800);
        this.stillT = 0;
        return;
      }
      // the route is used up and cups are still open: liquid can land a little differently on a phone
      if (this.stillT > 1.5) { this.auto = null; this.toast('That replay slipped. Your turn: tap the bulb and it shows the way from here.', 3200); }
    }
    // once the board has settled after a tap, the coach checks whether it can still be won
    if (still && this.stillT > 0.5 && !this.coach.cur && this.taps > 0) this.coach.ask(this.moves);
    if (this.pendingHint && still && this.stillT > 0.4) this.showHint();
    var nudge = this.nudgeOn();
    if (nudge !== !!this._nudge) { this._nudge = nudge; $('stuck').classList.toggle('show', nudge); document.body.classList.toggle('stuck-on', nudge); }
  };

  Game.prototype.nudgeOn = function () {
    var par = this.def && this.def.par;
    if (this.state === 'play' && this.far && this.far.moves === this.moves && this.mode !== 'endless') return true;
    return this.state === 'play' && !!par && (this.taps >= par + 4 || (this.taps >= par && (this.stillT || 0) > 6));
  };

  // ---------- weekly league ----------
  // One board that starts fresh every week. Points come from what players do anyway: a finished
  // daily drop or weekly level (more for more stars), each new best endless run, new stars on the
  // levels, and the first win of each world's boss.
  Game.prototype.leagueWeek = function () {
    var w = weekIndex(), lg = this.save.league;
    if (!lg || lg.w !== w) lg = this.save.league = { w: w, pts: 0, daily: {}, weekly: {}, endless: 0 };
    return lg;
  };
  Game.prototype.league = function (pts, why) {
    if (!(pts > 0)) return;
    var lg = this.leagueWeek(); lg.pts += pts; this.leagueGain = (this.leagueGain || 0) + pts;
    saveSave(this.save); this.postScore('league');
  };
  // a daily drop or weekly level: points for the best result this week, and only the difference again
  Game.prototype.leagueBest = function (kind, k, stars) {
    var lg = this.leagueWeek(), worth = LEAGUE.finish + LEAGUE.perStar * stars, had = lg[kind][k] || 0;
    if (worth > had) { lg[kind][k] = worth; this.league(worth - had, kind); }
  };
  Game.prototype.starsFor = function (taps) {
    var par = this.def.par || taps;
    return taps <= par ? 3 : (taps <= par + 2 ? 2 : 1);
  };

  Game.prototype.win = function () {
    this.hintKey = null; this.leagueGain = 0;
    this.ended = true; this.state = 'result'; $('stuck').classList.remove('show'); document.body.classList.remove('stuck-on'); this._nudge = false;
    var stars = this.starsFor(this.taps), self = this, i = this.levelIndex, newBest = false;
    var prevUnlocked = this.save.unlocked;
    if (this.mode === 'level') {
      var prev = this.save.best[i];
      newBest = prev !== undefined && this.taps < prev;
      if (prev === undefined || this.taps < prev) this.save.best[i] = this.taps;
      this.addDrops(5 * Math.max(0, stars - (this.save.stars[i] || 0)));
      var gained = Math.max(0, stars - (this.save.stars[i] || 0)), bossNew = this.def.boss && !this.save.stars[i];
      this.league(LEAGUE.star * gained + (bossNew ? LEAGUE.boss : 0), bossNew ? 'boss' : 'stars');
      this.save.stars[i] = Math.max(this.save.stars[i] || 0, stars);
      var cand = i + 2, nxt = LG.LEVELS[i + 1];
      if (nxt && cand > this.save.unlocked && nxt.chapter !== this.def.chapter && this.totalStars() < this.worldGate(nxt.chapter)) cand = i + 1;
      this.save.unlocked = Math.max(this.save.unlocked, cand);
      var opened = this.refreshUnlock();
    } else if (this.mode === 'endless') {
      var rn = this.run, over = this.taps - (this.def.par || this.taps);
      rn.k++; this.addDrops(1);
      if (over <= 0) rn.spare = Math.min(RUN_MAX_SPARE, rn.spare + 1); else rn.spare -= over;
      if (rn.k > this.save.endless.best) { this.save.endless.best = rn.k; newBest = rn.k > 1; }
      var lg = this.leagueWeek(); if (rn.k > lg.endless) { this.league(LEAGUE.endless * (rn.k - lg.endless), 'endless'); lg.endless = rn.k; }
    } else if (this.mode === 'daily') {
      var dn = this.def.daily;
      newBest = !!this.save.daily[dn] && this.taps < this.save.daily[dn];
      if (!this.save.daily[dn] || this.taps < this.save.daily[dn]) this.save.daily[dn] = this.taps;
      this.leagueBest('daily', dn, stars);
      var sk = this.save.streak;
      // the day's drops and streak come once per new day; moving the phone's date back and forth
      // doesn't pay out the same day again
      if (dn > sk.last) {
        var gap = dn - sk.last - 1;
        if (sk.n && gap > 0 && gap <= this.save.freeze) { this.save.freeze -= gap; sk.n++; this.toast('Streak freeze used: your streak is safe', 2600); }
        else sk.n = sk.last === dn - 1 ? sk.n + 1 : 1;
        sk.last = dn; this.streakUp = true;
        this.addDrops(10);
        var prize = STREAK_PRIZE[sk.n] || (sk.n > 30 && sk.n % 30 === 0 ? 250 : 0);
        if (prize) this.addDrops(prize);
        if (sk.n % 7 === 0 && this.save.freeze < 2) { this.save.freeze++; this.toast(sk.n + '-day streak: +' + prize + ' drops and a streak freeze', 3000); }
        else if (prize) this.toast(sk.n + '-day streak: +' + prize + ' drops', 3000);
      }
    } else if (this.mode === 'custom') {
      if (this.def.testing && !this.def.par) this.toast('It works. Tap Check to get a share code.', 3200);
    } else if (this.mode === 'weekly') {
      var wk = this.weekly(), wi = this.def.weekly.k, pb = wk.best[wi];
      newBest = pb !== undefined && this.taps < pb;
      if (pb === undefined) this.addDrops(5);
      if (pb === undefined || this.taps < pb) wk.best[wi] = this.taps;
      this.leagueBest('weekly', wi, stars);
      if (!wk.paid && Object.keys(wk.best).length >= weeklyLevels(wk.w).length) { wk.paid = true; this.addDrops(WEEKLY_PRIZE); this.toast('Weekly challenge done: +' + WEEKLY_PRIZE + ' drops', 3000); }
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
      var gw = this.gatedWorld(), nextGate = null;
      LG.THEMES.forEach(function (th, c) { if (nextGate === null && c > ch && LG.LEVELS.some(function (l) { return l.chapter === c; }) && self.totalStars() < self.worldGate(c)) nextGate = c; });
      var nextSkin = LG.SKINS.filter(function (k) { return k.stars > self.totalStars(); })[0];
      if (gw) {
        label = gw.need + ' more ' + (gw.need === 1 ? 'star' : 'stars') + ' to open ' + LG.THEMES[gw.ch].name;
        pct = this.totalStars() / this.worldGate(gw.ch);
        if (i === this.save.unlocked - 1) this.toast('Replay levels for 3 stars to open ' + LG.THEMES[gw.ch].name, 3200);
      } else if (nextGate !== null) label += ' · ' + (this.worldGate(nextGate) - this.totalStars()) + ' to open ' + LG.THEMES[nextGate].name;
      else if (nextSkin) label += ' · ' + (nextSkin.stars - this.totalStars()) + ' more for ' + nextSkin.name;
      var nl = LG.LEVELS[this.save.unlocked - 1];
      if (opened || (nl && nl.chapter !== ch && this.save.unlocked > prevUnlocked && LG.LEVELS[this.save.unlocked - 2].chapter !== nl.chapter)) { this.toast('New world open: ' + LG.THEMES[nl.chapter].name, 2600); if (this.audio.unlock) this.audio.unlock(); }
    } else if (this.mode === 'endless') {
      var rr = this.run;
      label = 'Run ' + rr.k + ' · ' + Math.max(0, rr.spare) + ' spare ' + (rr.spare === 1 ? 'tap' : 'taps') + ' · best ' + this.save.endless.best;
      pct = Math.min(1, rr.k / Math.max(10, this.save.endless.best));
    } else if (this.mode === 'weekly') {
      var wk2 = this.weekly(), dn2 = Object.keys(wk2.best).length, tot = weeklyLevels(wk2.w).length;
      label = 'Weekly ' + dn2 + ' / ' + tot + (wk2.paid ? ' · all done this week' : ' · finish all ' + tot + ' for ' + WEEKLY_PRIZE + ' drops');
      pct = dn2 / tot;
    } else if (this.mode === 'custom') {
      label = this.def.shared ? 'A level made by a friend' : 'Your level'; pct = 1;
    } else {
      var n = this.streakNow();
      label = n + '-day streak' + (n >= 7 ? '. Amazing!' : '. Come back tomorrow for day ' + (n + 1));
      pct = Math.min(1, n / 7);
      if (this.streakUp && this.audio.streak) setTimeout(function () { self.audio.streak(); }, 1300);
      this.streakUp = false;
    }
    $('res-prog-label').textContent = label;
    $('res-drops').textContent = this.gained ? '+' + this.gained + ' drops' : ''; this.gained = 0;
    $('res-prog-fill').style.transition = 'none'; $('res-prog-fill').style.width = '0';
    setTimeout(function () { $('res-prog-fill').style.transition = ''; $('res-prog-fill').style.width = Math.round(pct * 100) + '%'; }, 60);
    $('btn-res-replay').textContent = 'Retry';
    $('btn-res-share').textContent = 'Share';
    $('btn-res-share').style.display = '';
    $('btn-res-next').textContent = this.mode === 'daily' ? 'Done' : this.mode === 'weekly' ? 'Weekly' : this.mode === 'custom' ? 'Back' : 'Next';
    if (this.mode === 'endless') { $('btn-res-replay').style.display = 'none'; $('btn-res-share').style.display = 'none'; }
    else $('btn-res-replay').style.display = '';
    if (this.mode === 'custom' && !this.def.code) $('btn-res-share').style.display = 'none';
    var starEls = document.querySelectorAll('#res-stars svg');
    starEls.forEach(function (el) { el.setAttribute('class', ''); });
    $('overlay-result').classList.remove('fail');
    $('btn-res-replay').className = 'btn glass'; $('btn-res-share').className = 'btn glass'; $('btn-res-next').className = 'btn primary';
    this.show('overlay-result'); this.postScore(); this.boardLink();
    if (this.leagueGain) { var lgg = this.leagueGain; this.leagueGain = 0; setTimeout(function () { self.toast('+' + lgg + ' league points this week', 2400); }, 1100); }
    $('btn-undo').classList.add('hide');
    for (var s = 0; s < 3; s++) (function (s) {
      setTimeout(function () { if (s < stars) { starEls[s].setAttribute('class', 'on'); self.audio.star(s); haptic(20, 120 + s * 50); } }, 450 + s * 260);
    })(s);
    this.lastStars = stars; this.lastWin = true;
    // a 3-star pour can be watched again in slow motion and shared as a clip
    var where = this.mode === 'level' ? 'Level ' + (this.levelIndex + 1) + ' "' + this.def.name + '"' : this.mode === 'endless' ? 'Endless level ' + this.run.k : this.def.name;
    this.replay.offer(stars === 3 ? this.rec.take() : null, where + ' · 3 stars in ' + this.taps + (this.taps === 1 ? ' tap' : ' taps'));
  };

  Game.prototype.lose = function (why) {
    this.replay.offer(null);
    this.ended = true; this.state = 'result'; this.lastWin = false; $('stuck').classList.remove('show'); document.body.classList.remove('stuck-on'); this._nudge = false;
    this.clearGuide();
    $('btn-res-replay').style.display = '';
    if (this.mode === 'endless' && this.spend(2, 'Dead end')) return;
    this.audio.fail(); haptic(60, 90);
    if (why === 'noway') {
      $('res-title').textContent = 'No way through';
      $('res-sub').textContent = this.mode === 'endless' ? 'No taps can fill every cup from here. That cost 2 spare taps.' : 'No taps can fill every cup from here. Go back to your last winnable tap, or start again.';
    } else if (why === 'blocked') {
      $('res-title').textContent = 'No way through';
      $('res-sub').textContent = this.mode === 'endless' ? 'Walls now cut a cup off from the liquid it needs. That cost 2 spare taps.' : 'Walls now cut a cup off from the liquid it needs. Undo a tap or try again.';
    } else if (why === 'limit') {
      $('res-title').textContent = 'Out of taps';
      $('res-sub').textContent = 'This boss gives you ' + this.def.limit + ' taps. Go back a few, or start again.';
    } else {
      $('res-title').textContent = 'Not enough left';
      $('res-sub').textContent = 'The drains took too much. The cups can no longer be filled.';
    }
    $('res-badge').className = 'badge';
    $('btn-res-replay').textContent = 'Retry';
    // the way back goes to the last board the coach proved can still be won
    this.backN = this.backToWinnable();
    if (!this.backN && why !== 'noway' && this.undoStack.length) this.backN = 1;
    // going back to the very start is what Retry already does, so then there is one button for it
    if (this.backN && this.backN >= this.taps) this.backN = 0;
    if (why === 'noway' && this.mode !== 'endless' && !this.backN) $('res-sub').textContent = 'No taps can fill every cup from here, and none of your taps so far could be proven to still win. Start again.';
    // the card only names a way back when it offers one
    if (!this.backN && this.mode !== 'endless') {
      if (why === 'blocked') $('res-sub').textContent = 'Walls now cut a cup off from the liquid it needs. Start again from the top.';
      if (why === 'limit') $('res-sub').textContent = 'This boss gives you ' + this.def.limit + ' taps. Start again from the top.';
    }
    $('res-drops').textContent = ''; $('res-drops').classList.remove('show'); // nothing is earned on a loss
    $('btn-res-share').textContent = this.backN > 1 ? 'Back ' + this.backN + ' taps' : 'Undo';
    $('btn-res-share').style.display = this.backN ? '' : 'none';
    // on a loss the way back is the main button, not the level list
    $('btn-res-next').className = 'btn glass';
    $('btn-res-share').className = 'btn ' + (this.backN ? 'primary' : 'glass');
    $('btn-res-replay').className = 'btn ' + (this.backN ? 'glass' : 'primary');
    $('btn-res-next').textContent = this.mode === 'level' ? 'Levels' : this.mode === 'custom' ? 'Back' : 'Home';
    if (this.mode === 'endless') $('btn-res-share').style.display = 'none';
    $('overlay-result').classList.add('fail');
    this.show('overlay-result'); this.boardLink();
    $('btn-undo').classList.add('hide');
  };

  Game.prototype.resultNext = function () {
    if (this.mode === 'endless') {
      if (this.lastWin && this.run.spare >= 0) this.playEndless();
      else if (this.lastWin) this.runOver();
      else this.leaveRun();
      return;
    }
    if (this.mode === 'daily') this.startTitle();
    else if (this.mode === 'weekly') { this.startTitle(); this.openWeekly(); }
    else if (this.mode === 'custom') this.maker.back();
    else if (this.lastWin) this.nextLevel();
    else this.showLevels();
  };

  Game.prototype.share = function () {
    var stars = this.lastStars || 1, text;
    var drops = ['💧', '💧💧', '💧💧💧'][stars - 1];
    if (this.mode === 'endless') text = 'Liquid Gravity · Endless\n' + this.run.k + ' levels poured in a row (best ' + this.save.endless.best + ')\nHow far can you go?';
    else if (this.mode === 'weekly') text = 'Liquid Gravity · Weekly #' + this.def.weekly.w + ' level ' + (this.def.weekly.k + 1) + '\n' + drops + ' ' + this.taps + (this.taps === 1 ? ' tap' : ' taps') + ' (par ' + this.def.par + ')\nSame levels for everyone this week. Can you beat it?';
    else if (this.mode === 'custom') text = 'Liquid Gravity · "' + this.def.name + '"\n' + drops + ' ' + this.taps + (this.taps === 1 ? ' tap' : ' taps') + ' (par ' + this.def.par + ')\nPlay it: open the level maker, tap Play a code and paste\n' + this.def.code;
    else if (this.mode === 'daily') text = 'Liquid Gravity · Daily drop #' + this.def.daily + '\n' + drops + ' ' + this.taps + (this.taps === 1 ? ' tap' : ' taps') + ' (par ' + this.def.par + ')' + (this.streakNow() > 1 ? ' · ' + this.streakNow() + '-day streak' : '') + '\nCan you pour it in fewer?';
    else text = 'Liquid Gravity · Level ' + (this.levelIndex + 1) + ' "' + this.def.name + '"\n' + drops + ' ' + this.taps + (this.taps === 1 ? ' tap' : ' taps') + ' (par ' + this.def.par + ')\nTurn the world, pour the light. Can you beat it?';
    try {
      if (root.AndroidBridge && root.AndroidBridge.share) { root.AndroidBridge.share(text); return; }
      if (navigator.share) { navigator.share({ text: text }); return; }
      navigator.clipboard.writeText(text); this.toast('Copied to clipboard', 1500);
    } catch (e) { }
  };

  // ---------- Google sign-in, cloud save and leaderboards ----------
  var BOARD_INFO = {
    daily: { low: true, unit: ['tap', 'taps'], empty: 'Nobody has finished today\'s drop yet. Be the first.' },
    weekly: { low: true, unit: ['tap', 'taps'], empty: 'Finish all five weekly levels to get a total on this board.' },
    endless: { low: false, unit: ['level', 'levels'], empty: 'No runs on the board yet.' },
    league: { low: false, unit: ['point', 'points'], empty: 'Nobody has points yet this week. Play a daily drop to be first.' }
  };
  Game.prototype.boardKey = function (kind) {
    if (kind === 'daily') return 'daily-' + dayIndex();
    if (kind === 'weekly') return 'weekly-' + weekIndex();
    if (kind === 'league') return 'league-' + weekIndex();
    return 'endless';
  };
  // the player's own score for a board, if they have one
  Game.prototype.myScore = function (kind) {
    if (kind === 'daily') return this.save.daily[dayIndex()];
    if (kind === 'endless') return this.save.endless.best || undefined;
    if (kind === 'league') { var lgw = this.leagueWeek(); return lgw.pts || undefined; }
    var wk = this.weekly(), lv = weeklyLevels(wk.w), sum = 0, all = true;
    lv.forEach(function (l, k) { if (wk.best[k] === undefined) all = false; else sum += wk.best[k]; });
    return all ? sum : undefined;
  };
  Game.prototype.postScore = function (kind) {
    if (!LG.cloud || !LG.cloud.user()) return;
    var self = this, kinds = kind ? [kind] : (this.mode === 'daily' || this.mode === 'weekly' || this.mode === 'endless' ? [this.mode] : []);
    this.sent = this.sent || {};
    kinds.forEach(function (k) {
      var sc = self.myScore(k); if (sc === undefined) return;
      var key = self.boardKey(k), rec = self.sent[key];
      if (rec && rec.score === sc && (rec.state === 'sent' || rec.state === 'sending')) return;
      self.sent[key] = { score: sc, state: 'sending' }; self.showMine(k); self.boardLink();
      LG.cloud.submit(key, sc, function (r) {
        // a score that doesn't beat the one already on the board counts as sent: the better one is there
        self.sent[key] = { score: sc, state: r.ok || r.why === 'not-better' ? 'sent' : r.why === 'timeout' ? 'waiting' : r.why === 'denied' ? 'off' : 'failed' };
        if (r.ok) { self.save.posted = self.save.posted || {}; if (!self.save.posted[key]) { self.save.posted[key] = 1; saveSave(self.save); } }
        self.showMine(k); self.boardLink();
      });
    });
  };
  Game.prototype.showMine = function (kind) {
    var el = $('lb-mine'); if (!el) return;
    if (kind !== this.lbKind) return;
    var sc = this.myScore(kind), info = BOARD_INFO[kind], rec = (this.sent || {})[this.boardKey(kind)];
    if (sc === undefined || !LG.cloud || !LG.cloud.user()) { el.textContent = ''; return; }
    var unit = sc + ' ' + info.unit[sc === 1 ? 0 : 1], st = rec ? rec.state : '';
    el.className = 'small-status ' + (st === 'sent' ? 'status-ok' : st === 'failed' || st === 'waiting' ? 'status-bad' : '');
    el.innerHTML = st === 'sending' ? '<i class="spin"></i>Sending your ' + unit + '…' : st === 'sent' ? 'Your best, ' + unit + ', is on the board.' :
      st === 'off' ? 'Your ' + unit + ' are kept on this phone and go up once the league opens.' :
      st === 'waiting' ? 'Your ' + unit + ' goes up when you\'re online.' : st === 'failed' ? 'Your ' + unit + ' didn\'t go up. Open this board again to retry.' : 'Your best: ' + unit + '.';
  };
  Game.prototype.boardLink = function () {
    var on = LG.cloud && LG.cloud.available() && (this.mode === 'daily' || this.mode === 'weekly' || this.mode === 'endless');
    var b = $('btn-res-board'); b.classList.toggle('show', !!on);
    if (on) {
      var rec = LG.cloud.user() && (this.sent || {})[this.boardKey(this.mode)], st = rec ? rec.state : '';
      b.querySelector('span').textContent = !LG.cloud.user() ? 'Put your score on the leaderboard' : st === 'sending' ? 'Sending your score…' : st === 'sent' ? 'Score sent · see the leaderboard' : st === 'waiting' ? 'Score goes up when online · leaderboard' : st === 'failed' ? 'Score not sent · open the leaderboard to retry' : 'See the leaderboard';
    }
  };
  Game.prototype.signIn = function (then) {
    var self = this;
    if (!LG.cloud || !LG.cloud.available()) { this.toast('Sign-in works in the Android app.', 2200); return; }
    if (this.signingIn) return;
    this.signingIn = true; this.signInFailed = ''; this.refreshAccount(); this.refreshSignInButtons();
    LG.cloud.signIn(function (r) {
      self.signingIn = false;
      if (!r.ok) {
        if (r.why === 'cancelled') { self.toast('Sign-in cancelled. You can try again any time.', 2400); }
        else { self.signInFailed = 'Sign-in didn\'t work. Check that you\'re online and that this phone has a Google account, then try again.'; self.toast('Sign-in didn\'t work. You can try again in Settings.', 2800); }
        self.refreshAccount(); self.refreshSignInButtons();
        return;
      }
      self.signInFailed = '';
      // join this phone's progress with the copy in the cloud, then back up the result
      LG.cloud.pull(function (p) {
        if (p.ok && p.save) {
          try {
            var remote = JSON.parse(p.save);
            remote.best = remote.best || {}; remote.stars = remote.stars || {}; remote.unlocked = remote.unlocked || 1;
            migrateOrder(remote);
            if (remote && typeof remote === 'object' && remote.stars) migrateOrder(remote); // its stars may be stored for an older level list
            LG.cloud.merge(self.save, remote);
            self.refreshUnlock && self.refreshUnlock();
          } catch (e) { }
        }
        saveSave(self.save); LG.cloud.pushNow(self.save);
        ['daily', 'weekly', 'endless'].forEach(function (k) { self.postScore(k); });
        var u = LG.cloud.user();
        self.toast('Signed in' + (u && u.name ? ' as ' + u.name : '') + '. Your progress is backed up.', 2600);
        self.refreshAccount(); self.refreshCloud(); self.refreshSignInButtons();
        if (self.state === 'title') self.startTitle();
        if (then) then();
      });
    });
  };
  // plain words for where the backup stands
  function ago(t) {
    var s = Math.round((Date.now() - t) / 1000);
    return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago';
  }
  Game.prototype.cloudLine = function () {
    var st = LG.cloud.status;
    switch (st.state) {
      case 'saving': return { text: 'Backing up…', cls: 'busy', pill: 'Saving' };
      case 'pending': return { text: 'Backing up your latest progress in a moment.', cls: 'busy', pill: 'Saving' };
      case 'saved': return { text: 'Backed up ' + ago(st.at) + '.', cls: 'saved', pill: 'Saved' };
      case 'waiting': return { text: 'No connection. Your progress is safe on this phone and backs up when you\'re online.', cls: 'bad', pill: 'Offline' };
      case 'failed': return { text: 'The last backup didn\'t go through. Trying again in a minute.', cls: 'bad', pill: 'Not saved' };
      default: return { text: 'Your progress backs up a few seconds after it changes.', cls: '', pill: 'Signed in' };
    }
  };
  Game.prototype.refreshCloud = function () {
    var pill = $('cloud-pill'), u = LG.cloud && LG.cloud.available() && LG.cloud.user();
    pill.classList.toggle('on', !!u);
    if (u) {
      var l = this.cloudLine();
      pill.className = 'pill cloud-pill on ' + l.cls;
      $('cloud-text').innerHTML = (l.cls === 'busy' ? '<i class="spin"></i>' : '') + l.pill;
    }
    if ($('overlay-settings').classList.contains('show')) this.refreshAccount();
  };
  Game.prototype.refreshAccount = function () {
    var av = LG.cloud && LG.cloud.available(), u = av && LG.cloud.user();
    $('set-account').style.display = av ? '' : 'none';
    $('set-account-text').textContent = u ? 'Signed in as ' + u.name + '. Your progress is backed up.' : 'Sign in to back up your progress and join the leaderboards.';
    $('btn-account').textContent = u ? 'Sign out' : (this.signInFailed ? 'Try again' : 'Sign in with Google');
    $('btn-account').classList.toggle('busy', !!this.signingIn);
    $('btn-delete-account').classList.toggle('hide', !u);
    if (this.signingIn) $('btn-account').innerHTML = '<i class="spin"></i>Signing in…';
    var stEl = $('set-account-status');
    if (u) { var l = this.cloudLine(); stEl.className = 'small-status ' + (l.cls === 'saved' ? 'status-ok' : l.cls === 'bad' ? 'status-bad' : ''); stEl.innerHTML = (l.cls === 'busy' ? '<i class="spin"></i>' : '') + l.text; }
    else if (this.signInFailed) { stEl.className = 'small-status status-bad'; stEl.textContent = this.signInFailed; }
    else stEl.textContent = '';
  };
  // Deletes the player's rows on every board they posted to, their cloud backup and their sign-in.
  Game.prototype.deleteAccount = function (again) {
    var self = this, go = $('btn-del-go'), st = $('del-status');
    if (go.classList.contains('busy')) return;
    var boards = Object.keys(this.save.posted || {}).concat(Object.keys(this.sent || {}), ['endless', this.boardKey('league'), this.boardKey('weekly'), this.boardKey('daily')]);
    boards = boards.filter(function (b, i) { return boards.indexOf(b) === i; }).join(',');
    go.classList.add('busy'); go.innerHTML = '<i class="spin"></i>Deleting…'; st.className = 'small-status'; st.textContent = '';
    LG.cloud.deleteAccount(boards, function (r) {
      go.classList.remove('busy'); go.textContent = 'Delete';
      if (r.ok) {
        self.save.posted = {}; self.sent = {}; saveSave(self.save); LG.cloud.setStatus('idle');
        $('overlay-delete').classList.remove('show'); self.refreshAccount(); self.refreshCloud();
        self.toast('Your account and scores are deleted. Your progress stays on this phone.', 3200); return;
      }
      st.className = 'small-status status-bad';
      if (r.why === 'relogin' && !again) {
        st.textContent = 'Google wants you to sign in once more before the account can go.';
        self.signIn(function (ok) { if (LG.cloud.user()) self.deleteAccount(true); });
        return;
      }
      st.textContent = r.why === 'denied' ? 'Deleting isn\'t switched on yet on the game\'s server. Nothing was deleted.' :
        r.why === 'timeout' ? 'No answer from the server. Check your connection, then press Delete again.' : 'Something went wrong, so nothing more was deleted. Press Delete to try again.';
    });
  };
  Game.prototype.refreshSignInButtons = function () {
    var busy = !!this.signingIn;
    ['btn-lb-signin'].forEach(function (id) {
      var b = $(id); b.classList.toggle('busy', busy);
      b.innerHTML = busy ? '<i class="spin"></i>Signing in…' : 'Sign in with Google';
    });
    var rb = $('btn-res-board'); if (rb.classList.contains('show') && busy) rb.querySelector('span').textContent = 'Signing in…';
  };
  Game.prototype.openLeaders = function (kind) {
    kind = kind || this.lbKind || 'league'; this.lbKind = kind;
    document.querySelectorAll('#lb-tabs button').forEach(function (b) { b.classList.toggle('sel', b.dataset.b === kind); });
    var self = this, info = BOARD_INFO[kind], list = $('lb-list'), note = $('lb-note'), av = LG.cloud && LG.cloud.available(), u = av && LG.cloud.user();
    var mine = this.myScore(kind), unit = function (n) { return n + ' ' + info.unit[n === 1 ? 0 : 1]; };
    list.innerHTML = '';
    $('btn-lb-signin').classList.toggle('hide', !av || !!u);
    // the main action is signing in until the player has done it
    $('btn-lb-signin').className = 'btn ' + (u ? 'glass hide' : 'primary') + (!av ? ' hide' : '');
    $('btn-lb-close').className = 'btn ' + (av && !u ? 'glass' : 'primary');
    if (!av) note.textContent = 'Leaderboards work in the Android app.';
    else if (!u) note.textContent = 'Sign in with Google to see who poured best and put your scores up. Only your first name is shown.';
    else { note.innerHTML = '<i class="spin"></i>Loading the board…'; this.postScore(kind); }
    $('btn-lb-retry').classList.add('hide');
    this.showMine(kind);
    $('overlay-leaders').classList.add('show');
    if (!u) return;
    var ask = this.lbAsk = (this.lbAsk || 0) + 1;
    LG.cloud.top(this.boardKey(kind), info.low, function (r) {
      if (ask !== self.lbAsk) return;
      if (!r.ok && r.why === 'denied' && kind === 'league') { note.textContent = 'The weekly league opens soon. Your points this week are kept on this phone until then.'; return; }
      if (!r.ok) { note.textContent = 'The board couldn\'t load. Check your connection, then try again.'; $('btn-lb-retry').classList.remove('hide'); return; }
      var rows = r.rows || [], meIn = false;
      note.textContent = kind === 'league' ? 'Points this week from daily drops, the weekly five, endless runs, new stars and boss wins. Starts fresh in ' + self.weeklyEnds().split(' ')[0] + '.' : kind === 'daily' ? 'Fewest taps on today\'s drop.' : kind === 'weekly' ? 'Fewest taps across all five weekly levels.' : 'Most levels in one endless run.';
      if (!rows.length) { list.innerHTML = '<p class="dim lb-empty">' + info.empty + '</p>'; return; }
      rows.forEach(function (row, i) {
        var d = document.createElement('div'); d.className = 'lb-row' + (row.me ? ' me' : '');
        if (row.me) meIn = true;
        var name = document.createElement('span'); name.className = 'lb-name'; name.textContent = row.name + (row.me ? ' (you)' : '');
        d.innerHTML = '<b class="lb-rank">' + (i + 1) + '</b>'; d.appendChild(name);
        var sc = document.createElement('small'); sc.textContent = unit(row.score); d.appendChild(sc);
        list.appendChild(d);
      });
      if (!meIn && mine !== undefined) {
        var m = document.createElement('p'); m.className = 'dim lb-mine'; m.textContent = 'Your best: ' + unit(mine) + '. Not in the top ' + rows.length + ' yet.';
        list.appendChild(m);
      }
    });
  };
  Game.prototype.closeLeaders = function () {
    $('overlay-leaders').classList.remove('show');
    if (this.state === 'title') this.startTitle();
  };
  Game.prototype.bindCloud = function () {
    var self = this;
    $('btn-leaders').onclick = function () { self.audio.click(); self.openLeaders(); };
    $('btn-lb-close').onclick = function () { self.audio.click(); self.closeLeaders(); };
    $('btn-lb-retry').onclick = function () { self.audio.click(); self.openLeaders(self.lbKind); };
    $('cloud-pill').onclick = function () { self.audio.click(); self.openSettings(); };
    if (LG.cloud) LG.cloud.onStatus = function () { self.refreshCloud(); };
    this.refreshCloud();
    // the time in "Backed up 2 min ago" stays right without redrawing anything else
    setInterval(function () { if (self.state === 'title' || $('overlay-settings').classList.contains('show')) self.refreshCloud(); }, 30000);
    $('btn-lb-signin').onclick = function () { self.audio.click(); self.signIn(function () { self.openLeaders(); }); };
    document.querySelectorAll('#lb-tabs button').forEach(function (b) { b.onclick = function () { self.audio.click(); self.openLeaders(b.dataset.b); }; });
    $('btn-account').onclick = function () {
      self.audio.click();
      if (LG.cloud.user()) { LG.cloud.pushNow(self.save); LG.cloud.signOut(); LG.cloud.setStatus('idle'); self.sent = {}; self.toast('Signed out. Your progress stays on this phone.', 2400); self.refreshAccount(); self.refreshCloud(); }
      else self.signIn();
    };
    $('btn-delete-account').onclick = function () { self.audio.click(); $('del-status').textContent = ''; $('btn-del-go').textContent = 'Delete'; $('overlay-delete').classList.add('show'); };
    $('btn-del-cancel').onclick = function () { self.audio.click(); $('overlay-delete').classList.remove('show'); };
    $('btn-del-go').onclick = function () { self.audio.click(); self.deleteAccount(); };
    $('btn-res-board').onclick = function () {
      self.audio.click();
      var kind = self.mode;
      if (LG.cloud.user()) self.openLeaders(kind); else self.signIn(function () { self.openLeaders(kind); });
    };
  };

  Game.prototype.openWeekly = function () {
    var self = this, wk = this.weekly(), lv = weeklyLevels(wk.w), list = $('weekly-list'); list.innerHTML = '';
    $('weekly-when').textContent = 'Week ' + wk.w + ' · ends in ' + this.weeklyEnds();
    lv.forEach(function (l, k) {
      var b = document.createElement('button'), t = wk.best[k], st = t === undefined ? 0 : (t <= l.par ? 3 : t <= l.par + 2 ? 2 : 1);
      b.className = 'shop-row week' + (t !== undefined ? ' done' : '');
      b.innerHTML = '<b>' + (k + 1) + '</b><span>' + (t === undefined ? 'Par ' + l.par : t + (t === 1 ? ' tap' : ' taps') + ' · par ' + l.par) + '</span><small>' +
        [0, 1, 2].map(function (q) { return '<svg class="ic ' + (q < st ? 'gold' : 'off') + '" viewBox="0 0 24 24"><use href="#i-star"/></svg>'; }).join('') + '</small>';
      b.onclick = function () { self.audio.click(); $('overlay-weekly').classList.remove('show'); self.playWeekly(k); };
      list.appendChild(b);
    });
    $('weekly-reward').textContent = wk.paid ? 'You finished this week and earned ' + WEEKLY_PRIZE + ' drops. New levels arrive Monday.' : 'Finish all ' + lv.length + ' for ' + WEEKLY_PRIZE + ' drops, plus 5 for each level.';
    $('overlay-skins').classList.remove('show');
    $('overlay-weekly').classList.add('show');
  };
  Game.prototype.playWeekly = function (k) {
    var lv = weeklyLevels(this.weekly().w)[k]; if (!lv) return;
    this.mode = 'weekly'; this.state = 'play';
    this.loadSim(lv);
    this.show('hud'); this.updateHud(); this.meet(this.def.hint);
  };
  var FREEZE_PRICE = 80, FREEZE_MAX = 2;
  Game.prototype.buyFreeze = function () {
    var s = this.save;
    if (s.freeze >= FREEZE_MAX) { this.audio.thud(0); this.toast('You already hold ' + FREEZE_MAX + ' freezes', 1800); return; }
    if (s.drops < FREEZE_PRICE) { this.audio.thud(0); this.toast('You need ' + (FREEZE_PRICE - s.drops) + ' more drops', 1800); return; }
    if (this.armed !== 'freeze') { this.armed = 'freeze'; this.audio.click(); this.openSkins(); return; }
    s.drops -= FREEZE_PRICE; s.freeze++; this.armed = null; saveSave(s);
    if (this.audio.unlock) this.audio.unlock(); haptic(25, 120); this.toast('Streak freeze added', 1600); this.openSkins();
  };
  Game.prototype.openSkins = function () {
    var self = this, total = this.totalStars(), grid = $('skin-grid'); grid.innerHTML = '';
    LG.SKINS.forEach(function (sk) {
      var b = document.createElement('button'), forSale = !!sk.price && !self.save.owned[sk.id], locked = forSale || total < sk.stars;
      b.className = 'skin' + (locked ? ' locked' : '') + (self.save.skin === sk.id ? ' sel' : '');
      var c1 = 'rgb(' + sk.light.map(function (v) { return Math.round(v * 255); }).join(',') + ')', c2 = 'rgb(' + sk.deep.map(function (v) { return Math.round(v * 255); }).join(',') + ')';
      b.style.setProperty('--c1', c1); b.style.setProperty('--c2', c2);
      if (forSale && self.armed === sk.id) b.classList.add('armed');
      b.innerHTML = '<span class="blob"></span><span>' + sk.name + '</span>' + (forSale ? '<small><svg class="ic dropc" viewBox="0 0 24 24"><use href="#i-drop"/></svg>' + (self.armed === sk.id ? 'Tap to buy · ' : '') + sk.price + '</small>' :
        locked ? '<small><svg class="ic gold" viewBox="0 0 24 24"><use href="#i-star"/></svg>' + sk.stars + '</small>' : '<small>' + (self.save.skin === sk.id ? 'In use' : 'Tap to use') + '</small>');
      b.onclick = function () {
        if (forSale) {
          if (self.save.drops < sk.price) { self.audio.thud(0); haptic(20, 60); self.toast('You need ' + (sk.price - self.save.drops) + ' more drops for ' + sk.name, 2000); return; }
          if (self.armed !== sk.id) { self.armed = sk.id; self.audio.click(); self.openSkins(); return; }
          self.save.drops -= sk.price; self.save.owned[sk.id] = 1; self.armed = null; haptic(25, 120);
        } else if (locked) { self.audio.thud(0); haptic(20, 60); b.classList.add('shake'); setTimeout(function () { b.classList.remove('shake'); }, 400); self.toast('Earn ' + (sk.stars - total) + ' more stars to unlock ' + sk.name, 2000); return; }
        self.save.skin = sk.id; saveSave(self.save); LG.setSkin(sk.id); if (self.audio.unlock) self.audio.unlock(); else self.audio.click(); self.openSkins();
      };
      grid.appendChild(b);
    });
    $('shop-drops').textContent = this.save.drops;
    var fz = this.save.freeze, fb = $('shop-freeze');
    fb.className = 'shop-row' + (this.armed === 'freeze' ? ' armed' : '');
    fb.innerHTML = '<svg class="ic frz" viewBox="0 0 24 24"><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/></svg><span><b>Streak freeze</b><br>Keeps your daily streak if you miss a day. You hold ' + fz + ' of ' + FREEZE_MAX + '.</span>' +
      '<small>' + (fz >= FREEZE_MAX ? 'Full' : (this.armed === 'freeze' ? 'Tap to buy · ' : '') + '<svg class="ic dropc" viewBox="0 0 24 24"><use href="#i-drop"/></svg>' + FREEZE_PRICE) + '</small>';
    $('overlay-weekly').classList.remove('show');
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
    if (g.bench) { g.bench.finish(true); return true; } // smoothness test: Back stops it
    var ob = $('overlay-bench'); if (ob && ob.classList.contains('show')) { ob.classList.remove('show'); return true; }
    if ($('overlay-delete').classList.contains('show')) { if (!$('btn-del-go').classList.contains('busy')) $('overlay-delete').classList.remove('show'); return true; }
    if ($('overlay-settings').classList.contains('show')) { $('overlay-settings').classList.remove('show'); return true; }
    if (g.howto && g.howto.close()) return true;
    if (g.closeIntro()) return true;
    if (g.closeHintAsk()) return true;
    if (g.maker.closeHelp() || g.maker.closeExamples()) return true;
    if (g.replay.close()) return true;
    if ($('overlay-skins').classList.contains('show')) { g.armed = null; $('overlay-skins').classList.remove('show'); g.startTitle(); return true; }
    if ($('overlay-weekly').classList.contains('show')) { $('overlay-weekly').classList.remove('show'); g.startTitle(); return true; }
    if ($('overlay-leaders').classList.contains('show')) { g.closeLeaders(); return true; }
    if (g.state === 'play' || g.state === 'result' || g.state === 'paused') { g.goBack(); return true; }
    if (g.state === 'maker') { if ($('screen-maker').classList.contains('show')) g.maker.leaveEditor(); else g.startTitle(); return true; }
    if (g.state === 'levels') { g.startTitle(); return true; }
    return false;
  };
  LG.onPause = function () { var g = LG.game; if (!g) return; if (LG.benchEvent && g.running) LG.benchEvent('app hidden'); g.running = false; g.audio.suspend(); };
  LG.onResume = function () {
    var g = LG.game; if (!g || g.running) return; if (LG.benchEvent) LG.benchEvent('app back'); g.running = true; g.last = performance.now(); g.audio.resume();
    if (g.rafId) cancelAnimationFrame(g.rafId); // a frame still waiting from before the pause
    g.rafId = requestAnimationFrame(g._loop);
  };
  document.addEventListener('visibilitychange', function () { if (document.hidden) LG.onPause(); else LG.onResume(); });

  LG.Game = Game;
  LG.dailyLevel = dailyLevel; LG.dayIndex = dayIndex;
})(window);
