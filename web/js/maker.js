/* Liquid Gravity - level maker.
 * Paint a 16 x 16 room, test it, then "Check" runs the solver: only a level with a proven route
 * gets a share code. A code holds the map, cup liquids, look, par and route, so a friend's game
 * can replay the route to prove the level before it is played.
 */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  var N = 16, KEY = 'liquid-gravity-maker-v1', MAX_SAVED = 24;
  var SYM = '.#WOL123DwIXg';
  var TOOLS = [
    { k: '#', name: 'Wall' }, { k: '.', name: 'Erase' },
    { k: 'W', name: 'Water' }, { k: 'O', name: 'Oil' }, { k: 'L', name: 'Lava' },
    { k: '1', name: 'Cup 1' }, { k: '2', name: 'Cup 2' }, { k: '3', name: 'Cup 3' },
    { k: 'D', name: 'Drain' }, { k: 'w', name: 'Wood' }, { k: 'I', name: 'Ice' }, { k: 'X', name: 'Salt' }, { k: 'g', name: 'Glass' }
  ];
  var FLUIDS = [{ v: -1, name: 'Any' }, { v: 0, name: 'Water' }, { v: 1, name: 'Oil' }, { v: 2, name: 'Lava' }];
  var FLUID_KEY = ['water', 'oil', 'lava'];
  function $(id) { return document.getElementById(id); }

  // ---------- share codes ----------
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64(bytes) {
    var s = '', i;
    for (i = 0; i < bytes.length; i += 3) {
      var n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0), left = bytes.length - i;
      s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (left > 1 ? B64[(n >> 6) & 63] : '') + (left > 2 ? B64[n & 63] : '');
    }
    return s;
  }
  function unb64(s) {
    var out = [], buf = 0, bits = 0;
    for (var i = 0; i < s.length; i++) {
      var v = B64.indexOf(s[i]); if (v < 0) return null;
      buf = (buf << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
    }
    return out;
  }
  // level = { map: [16 strings], cups: [{fluid}], theme, par, path }
  function encode(lv) {
    var bytes = [1, (lv.theme & 7), 0, lv.par & 15, lv.path.length & 15], i;
    var f = 0;
    for (i = 0; i < 3; i++) { var c = (lv.cups[i] || {}).fluid; var v = c === undefined || c === null ? -1 : (typeof c === 'number' ? c : FLUID_KEY.indexOf(c)); f |= ((v + 1) & 3) << (i * 2); }
    bytes[2] = f;
    var pb = 0;
    for (i = 0; i < lv.path.length; i++) if (lv.path[i] === 'R') pb |= 1 << i;
    bytes.push(pb & 255, (pb >> 8) & 255);
    var cells = [];
    for (var y = 1; y < N - 1; y++) for (var x = 1; x < N - 1; x++) cells.push(SYM.indexOf(lv.map[y][x]));
    for (i = 0; i < cells.length;) {
      var run = 1; while (i + run < cells.length && cells[i + run] === cells[i] && run < 16) run++;
      bytes.push((cells[i] << 4) | (run - 1)); i += run;
    }
    var sum = 0; bytes.forEach(function (b) { sum = (sum * 31 + b) & 255; }); bytes.push(sum);
    return 'LG-' + b64(bytes);
  }
  function decode(code) {
    code = String(code || '').trim();
    var m = code.match(/LG-([A-Za-z0-9_\-]{12,400})/); if (!m) return null;
    var bytes = unb64(m[1]); if (!bytes || bytes.length < 9 || bytes[0] !== 1) return null;
    var sum = 0; for (var i = 0; i < bytes.length - 1; i++) sum = (sum * 31 + bytes[i]) & 255;
    if (sum !== bytes[bytes.length - 1]) return null;
    var theme = bytes[1] & 7, f = bytes[2], par = bytes[3], plen = bytes[4], pb = bytes[5] | (bytes[6] << 8);
    if (theme >= LG.THEMES.length || plen > 12) return null;
    var path = ''; for (i = 0; i < plen; i++) path += (pb >> i) & 1 ? 'R' : 'L';
    var cells = [];
    for (i = 7; i < bytes.length - 1; i++) {
      var s = bytes[i] >> 4, run = (bytes[i] & 15) + 1; if (s >= SYM.length) return null;
      for (var r = 0; r < run; r++) cells.push(SYM[s]);
    }
    if (cells.length !== (N - 2) * (N - 2)) return null;
    var map = [];
    for (var y = 0; y < N; y++) {
      var row = '';
      for (var x = 0; x < N; x++) row += (x === 0 || y === 0 || x === N - 1 || y === N - 1) ? '#' : cells[(y - 1) * (N - 2) + x - 1];
      map.push(row);
    }
    var cups = []; for (i = 0; i < 3; i++) { var v = ((f >> (i * 2)) & 3) - 1; cups.push(v < 0 ? {} : { fluid: FLUID_KEY[v] }); }
    return { map: map, cups: cups, theme: theme, par: par, path: path };
  }
  function toDef(lv, name) {
    var used = {};
    lv.map.join('').replace(/[123]/g, function (c) { used[c] = 1; return c; });
    var n = used['3'] ? 3 : used['2'] ? 2 : 1, cups = [];
    for (var i = 0; i < n; i++) cups.push(lv.cups[i] && lv.cups[i].fluid !== undefined ? { fluid: typeof lv.cups[i].fluid === 'number' ? FLUID_KEY[lv.cups[i].fluid] : lv.cups[i].fluid } : {});
    return { name: name || 'My level', chapter: lv.theme || 0, par: lv.par || 0, path: lv.path || '', cups: cups, map: lv.map.slice(), custom: true };
  }

  // quick checks before the solver runs, in words a player can act on
  function problems(lv) {
    var s = lv.map.join(''), has = function (c) { return s.indexOf(c) >= 0; };
    if (!has('1')) return 'Add Cup 1 first.';
    if (has('3') && !has('2')) return 'Use Cup 2 before Cup 3.';
    if (!has('W') && !has('O') && !has('L')) return 'Add some liquid.';
    for (var i = 0; i < 3; i++) {
      if (!has(String(i + 1))) continue;
      var fl = lv.cups[i] && lv.cups[i].fluid;
      if (fl === 0 && !has('W') && !(has('I') && has('L'))) return 'Cup ' + (i + 1) + ' wants water, and there is none.';
      if (fl === 1 && !has('O')) return 'Cup ' + (i + 1) + ' wants oil, and there is none.';
      if (fl === 2 && !has('L')) return 'Cup ' + (i + 1) + ' wants lava, and there is none.';
    }
    try {
      var sim = new LG.Sim(toDef(lv), { seed: 1337 });
      if (sim.n >= sim.cap - 1) return 'Too much liquid. Remove a few liquid tiles.';
      var need = 0; sim.cups.forEach(function (c) { need += c.need; });
      if (sim.n < need) return 'Not enough liquid to fill the cups.';
    } catch (e) { return 'Something on this board does not work.'; }
    return null;
  }

  // ---------- solving off the main thread where we can ----------
  function runSolver(def, onProgress, onDone) {
    var cancelled = false, worker = null;
    function mainThread() {
      var search = new LG.Solver.Search(def, 7, 700);
      (function tick() {
        if (cancelled) return;
        var done = search.step(40);
        onProgress(search.progress());
        if (done) onDone(search.result); else setTimeout(tick, 0);
      })();
    }
    try {
      worker = new Worker('js/solveworker.js');
      worker.onmessage = function (e) {
        if (cancelled) return;
        if (e.data.progress !== undefined) onProgress(e.data.progress);
        if (e.data.result) { onDone(e.data.result); worker.terminate(); }
      };
      worker.onerror = function () { if (worker) worker.terminate(); worker = null; if (!cancelled) mainThread(); };
      worker.postMessage({ def: def });
    } catch (e) { worker = null; mainThread(); }
    return function () { cancelled = true; if (worker) worker.terminate(); };
  }

  // ---------- the maker ----------
  function Maker(game) {
    this.game = game; this.tool = '#'; this.cupSel = 0;
    this.store = this.load();
    this.lv = null; this.idx = -1; this.checking = null;
    this.bind();
  }
  Maker.prototype.load = function () {
    try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.levels) return s; } catch (e) { }
    return { levels: [], made: 0 };
  };
  Maker.prototype.persist = function () { try { localStorage.setItem(KEY, JSON.stringify(this.store)); } catch (e) { } };
  Maker.prototype.blank = function () {
    var map = [];
    for (var y = 0; y < N; y++) { var r = ''; for (var x = 0; x < N; x++) r += (x === 0 || y === 0 || x === N - 1 || y === N - 1) ? '#' : '.'; map.push(r); }
    this.store.made++;
    return { name: 'My level ' + this.store.made, map: map, cups: [{}, {}, {}], theme: 0, par: 0, path: '', code: '' };
  };

  Maker.prototype.bind = function () {
    var self = this, g = this.game;
    $('btn-maker').onclick = function () { g.audio.click(); self.openHome(); };
    $('btn-mk-close').onclick = function () { g.audio.click(); g.startTitle(); };
    $('btn-mk-new').onclick = function () { g.audio.click(); self.edit(-1); };
    $('btn-mk-play').onclick = function () { g.audio.click(); self.playCode($('mk-code').value); };
    $('btn-ed-back').onclick = function () { g.audio.click(); self.leaveEditor(); };
    $('btn-ed-test').onclick = function () { g.audio.click(); self.test(); };
    $('btn-ed-check').onclick = function () { g.audio.click(); self.check(); };
    $('btn-ed-look').onclick = function () { g.audio.click(); self.lv.theme = (self.lv.theme + 1) % LG.THEMES.length; self.dirty(); self.draw(); };
    $('btn-ed-clear').onclick = function () {
      g.audio.click();
      if (self.armClear) { var nb = self.blank(); self.store.made--; self.lv.map = nb.map; self.armClear = false; self.dirty(); self.draw(); $('btn-ed-clear').textContent = 'Clear'; }
      else { self.armClear = true; $('btn-ed-clear').textContent = 'Tap to clear'; setTimeout(function () { self.armClear = false; $('btn-ed-clear').textContent = 'Clear'; }, 2500); }
    };
    // palette
    var pal = $('ed-tools');
    TOOLS.forEach(function (t) {
      var b = document.createElement('button'); b.className = 'tool'; b.dataset.k = t.k;
      b.innerHTML = '<i class="sw" data-k="' + t.k + '"></i><span>' + t.name + '</span>';
      b.onclick = function () { g.audio.click(); self.tool = t.k; if ('123'.indexOf(t.k) >= 0) self.cupSel = +t.k - 1; self.drawTools(); };
      pal.appendChild(b);
    });
    var fr = $('ed-fluids');
    FLUIDS.forEach(function (f) {
      var b = document.createElement('button'); b.dataset.v = f.v; b.textContent = f.name;
      b.onclick = function () { g.audio.click(); self.lv.cups[self.cupSel] = f.v < 0 ? {} : { fluid: f.v }; self.dirty(); self.drawTools(); self.draw(); };
      fr.appendChild(b);
    });
    // painting
    var cv = $('ed-canvas'), painting = false;
    function cell(e) {
      var r = cv.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * N), y = Math.floor((e.clientY - r.top) / r.height * N);
      if (x < 1 || y < 1 || x > N - 2 || y > N - 2) return;
      var row = self.lv.map[y]; if (row[x] === self.tool) return;
      self.lv.map[y] = row.substr(0, x) + self.tool + row.substr(x + 1);
      self.dirty(); self.draw();
    }
    cv.addEventListener('pointerdown', function (e) { painting = true; try { cv.setPointerCapture(e.pointerId); } catch (er) { } cell(e); e.preventDefault(); });
    cv.addEventListener('pointermove', function (e) { if (painting) cell(e); });
    cv.addEventListener('pointerup', function () { painting = false; });
    cv.addEventListener('pointercancel', function () { painting = false; });
    window.addEventListener('resize', function () { if (self.lv) self.draw(); });
  };

  // any change means the level must be checked again before it can be shared
  Maker.prototype.dirty = function () {
    if (!this.lv) return;
    this.lv.par = 0; this.lv.path = ''; this.lv.code = '';
    this.saveCurrent(); this.drawStatus();
  };
  Maker.prototype.saveCurrent = function () {
    if (!this.lv) return;
    if (this.idx < 0) { this.store.levels.unshift(this.lv); this.idx = 0; if (this.store.levels.length > MAX_SAVED) this.store.levels.length = MAX_SAVED; }
    this.persist();
  };

  Maker.prototype.openHome = function () {
    var self = this, g = this.game, list = $('mk-list'); list.innerHTML = '';
    g.state = 'maker'; g.mode = null;
    this.store.levels.forEach(function (lv, i) {
      var row = document.createElement('div'); row.className = 'mk-row';
      row.innerHTML = '<span><b></b><br>' + (lv.code ? 'Par ' + lv.par + ' · ready to share' : 'Not checked yet') + '</span>';
      row.querySelector('b').textContent = lv.name;
      var e = document.createElement('button'); e.textContent = 'Edit'; e.onclick = function () { g.audio.click(); self.edit(i); };
      row.appendChild(e);
      if (lv.code) { var s = document.createElement('button'); s.textContent = 'Share'; s.onclick = function () { g.audio.click(); self.shareCode(lv); }; row.appendChild(s); }
      list.appendChild(row);
    });
    $('mk-empty').style.display = this.store.levels.length ? 'none' : '';
    $('mk-code').value = '';
    g.show('overlay-maker');
  };

  Maker.prototype.edit = function (i) {
    this.idx = i; this.lv = i < 0 ? this.blank() : this.store.levels[i];
    if (i < 0) this.saveCurrent();
    this.tool = '#'; this.cupSel = 0;
    this.game.state = 'maker'; this.game.mode = null;
    this.game.show('screen-maker');
    this.drawTools(); this.draw(); this.drawStatus();
  };
  Maker.prototype.leaveEditor = function () {
    if (this.checking) { this.checking(); this.checking = null; }
    this.saveCurrent(); this.openHome();
  };

  Maker.prototype.drawTools = function () {
    var self = this;
    document.querySelectorAll('#ed-tools .tool').forEach(function (b) { b.classList.toggle('on', b.dataset.k === self.tool); });
    var cupTool = '123'.indexOf(this.tool) >= 0;
    $('ed-fluids').classList.toggle('show', cupTool);
    var fl = (this.lv.cups[this.cupSel] || {}).fluid; if (fl === undefined) fl = -1;
    if (typeof fl === 'string') fl = FLUID_KEY.indexOf(fl);
    document.querySelectorAll('#ed-fluids button').forEach(function (b) { b.classList.toggle('sel', +b.dataset.v === fl); });
    $('ed-fluid-label').textContent = cupTool ? 'Cup ' + (this.cupSel + 1) + ' takes' : '';
    $('btn-ed-look').textContent = 'Look: ' + LG.THEMES[this.lv.theme].name;
  };
  Maker.prototype.drawStatus = function () {
    if (!this.lv) return;
    $('ed-title').textContent = this.lv.name;
    $('btn-ed-check').textContent = this.lv.code ? 'Share code' : 'Check';
    $('ed-status').textContent = this.lv.code ? 'Proven in ' + this.lv.par + (this.lv.par === 1 ? ' tap' : ' taps') + '. Share the code with friends.' : 'Paint the room, then Check proves it can be solved.';
  };

  Maker.prototype.draw = function () {
    var cv = $('ed-canvas'), wrap = cv.parentNode, size = Math.floor(Math.min(wrap.clientWidth - 24, (wrap.clientHeight || wrap.clientWidth) - 8, 520));
    if (size < 50) size = Math.min(root.innerWidth - 24, 420);
    var dpr = root.devicePixelRatio || 1;
    cv.style.width = cv.style.height = size + 'px'; cv.width = cv.height = Math.round(size * dpr);
    var c = cv.getContext('2d'), t = cv.width / N, th = LG.THEMES[this.lv.theme], lv = this.lv;
    var css = function (a, al) { return 'rgba(' + Math.round(a[0] * 255) + ',' + Math.round(a[1] * 255) + ',' + Math.round(a[2] * 255) + ',' + (al === undefined ? 1 : al) + ')'; };
    c.fillStyle = css(th.bgA); c.fillRect(0, 0, cv.width, cv.height);
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      var k = lv.map[y][x], X = x * t, Y = y * t;
      if (k === '.') { c.strokeStyle = 'rgba(255,255,255,0.05)'; c.lineWidth = 1; c.strokeRect(X + 0.5, Y + 0.5, t - 1, t - 1); continue; }
      var col = null, inset = 0;
      if (k === '#') col = css(th.wall);
      else if (k === 'W') col = LG.FLUID_COLORS.water.ui;
      else if (k === 'O') col = LG.FLUID_COLORS.oil.ui;
      else if (k === 'L') col = LG.FLUID_COLORS.lava.ui;
      else if (k === 'D') col = '#2a1640';
      else if (k === 'w') col = '#7a5232';
      else if (k === 'I') col = '#cfefff';
      else if (k === 'X') col = '#f2d8e4';
      else if (k === 'g') col = 'rgba(170,220,255,0.35)';
      if (col) { c.fillStyle = col; c.fillRect(X + inset, Y + inset, t - inset * 2, t - inset * 2); }
      if (k === '#') { c.fillStyle = css(th.rim, 0.25); c.fillRect(X, Y, t, Math.max(1, t * 0.08)); }
      if (k === 'D') { c.strokeStyle = '#b06bff'; c.lineWidth = t * 0.1; c.beginPath(); c.arc(X + t / 2, Y + t / 2, t * 0.28, 0, Math.PI * 2); c.stroke(); }
      if ('123'.indexOf(k) >= 0) {
        var fl = (lv.cups[+k - 1] || {}).fluid; if (typeof fl === 'string') fl = FLUID_KEY.indexOf(fl);
        var cc = LG.cupCss(fl === undefined ? -1 : fl);
        c.fillStyle = cc + '33'; c.fillRect(X, Y, t, t);
        c.strokeStyle = cc; c.lineWidth = Math.max(1, t * 0.08); c.strokeRect(X + t * 0.06, Y + t * 0.06, t * 0.88, t * 0.88);
        c.fillStyle = cc; c.font = '700 ' + Math.round(t * 0.5) + 'px Outfit, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(k, X + t / 2, Y + t / 2 + t * 0.03);
      }
    }
  };

  // ---------- play, check, share ----------
  Maker.prototype.test = function () {
    var p = problems(this.lv); if (p) { this.game.toast(p, 2600); return; }
    this.saveCurrent();
    var def = toDef(this.lv, this.lv.name); def.testing = true;
    this.game.playCustom(def, this.lv.code ? null : 'Test run. Check it afterwards to get a share code.');
  };
  Maker.prototype.check = function () {
    var self = this, g = this.game;
    if (this.lv.code) { this.shareCode(this.lv); return; }
    if (this.checking) return;
    var p = problems(this.lv); if (p) { g.toast(p, 2600); return; }
    var lv = this.lv, def = toDef(lv, lv.name), btn = $('btn-ed-check');
    $('ed-status').textContent = 'Looking for a way through, up to 7 taps deep…';
    this.checking = runSolver(def, function (pr) { btn.textContent = 'Checking ' + Math.round(pr * 100) + '%'; }, function (res) {
      self.checking = null;
      if (res && res.par) {
        // the route must also hold up when played at the game's own speed, without a wrong dead-end card
        def.par = res.par; def.path = res.path;
        if (!LG.Solver.cardSafe(def, res.path)) lv.noCard = true;
        lv.par = res.par; lv.path = res.path; lv.code = encode(lv);
        self.saveCurrent(); g.audio.win();
        g.toast('Solved in ' + res.par + (res.par === 1 ? ' tap' : ' taps') + '. Your code is ready.', 2600);
      } else if (res && res.par === 0) {
        g.toast('It fills itself with no taps. Make the liquid work for it.', 3200);
      } else {
        g.toast(res && res.tooBig ? 'Too many ways to search. Try a simpler room.' : 'No way through in 7 taps. Change the room and check again.', 3400);
      }
      self.drawStatus();
    });
  };
  Maker.prototype.shareCode = function (lv) {
    var text = 'Can you pour my Liquid Gravity level "' + lv.name + '"? Par ' + lv.par + '.\nIn the game, open the level maker and play this code:\n' + lv.code;
    try {
      if (root.AndroidBridge && root.AndroidBridge.share) { root.AndroidBridge.share(text); return; }
      if (navigator.share) { navigator.share({ text: text }); return; }
      navigator.clipboard.writeText(text); this.game.toast('Code copied', 1500);
    } catch (e) { this.game.toast(lv.code, 4000); }
  };
  Maker.prototype.playCode = function (text) {
    var g = this.game, lv = decode(text);
    if (!lv) { g.toast('That code does not look right. Paste the whole thing, starting with LG-.', 3000); return; }
    var def = toDef(lv, 'Shared level');
    if (problems(lv)) { g.toast('That level does not work.', 2600); return; }
    g.toast('Checking the level…', 1200);
    setTimeout(function () {
      // a code carries its route: replay it, so a broken or edited code never reaches play
      if (!LG.Solver.replay(def, lv.path)) { g.toast('That level could not be proven. Ask for a fresh code.', 3200); return; }
      if (!LG.Solver.cardSafe(def, lv.path)) def.noCard = true;
      def.shared = true;
      g.playCustom(def, 'Shared level · par ' + def.par);
    }, 60);
  };
  // the game asks where "back" goes from a custom level
  Maker.prototype.back = function () {
    if (this.game.def && this.game.def.testing && this.lv) this.edit(this.idx); else this.openHome();
  };

  LG.Maker = Maker;
  LG.MakerCode = { encode: encode, decode: decode, toDef: toDef, problems: problems };
})(window);
