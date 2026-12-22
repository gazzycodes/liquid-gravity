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
    { k: '#', name: 'Wall' }, { k: '.', name: 'Erase' }, { k: 'C', name: 'Cup' },
    { k: 'W', name: 'Water' }, { k: 'O', name: 'Oil' }, { k: 'L', name: 'Lava' },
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

  // ---------- cups ----------
  // The Cup tool places a whole cup: 3 x 2 cells inside, glass on three sides, one side open.
  // Offsets are for a cup that opens upward, around the tapped cell; r turns it a quarter at a time
  // clockwise, so r = 0, 1, 2, 3 opens up, right, down, left.
  var CUP_IN = [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0]];
  var CUP_WALL = [[-2, -1], [-2, 0], [-2, 1], [2, -1], [2, 0], [2, 1], [-1, 1], [0, 1], [1, 1]];
  var DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  var SIDE = ['top', 'right side', 'bottom', 'left side'];
  function rot(p, r) { var x = p[0], y = p[1]; for (var i = 0; i < r; i++) { var t = x; x = -y; y = t; } return [x, y]; }
  function setCell(lv, x, y, k) { var row = lv.map[y]; lv.map[y] = row.substr(0, x) + k + row.substr(x + 1); }
  function footprint(ax, ay, r) {
    var ins = CUP_IN.map(function (p) { return rot(p, r); }), walls = CUP_WALL.map(function (p) { return rot(p, r); });
    var mnx = 9, mxx = -9, mny = 9, mxy = -9;
    ins.concat(walls).forEach(function (p) { mnx = Math.min(mnx, p[0]); mxx = Math.max(mxx, p[0]); mny = Math.min(mny, p[1]); mxy = Math.max(mxy, p[1]); });
    ax = Math.max(1 - mnx, Math.min(N - 2 - mxx, ax)); ay = Math.max(1 - mny, Math.min(N - 2 - mxy, ay));
    var at = function (p) { return [ax + p[0], ay + p[1]]; };
    return { ax: ax, ay: ay, r: r, ins: ins.map(at), walls: walls.map(at) };
  }
  function cupDigits(lv) { var s = lv.map.join(''), out = []; for (var d = 1; d <= 3; d++) if (s.indexOf(String(d)) >= 0) out.push(d); return out; }
  // places cup number d; false if it would cover another cup
  function stamp(lv, ax, ay, r, d) {
    var fp = footprint(ax, ay, r), all = fp.ins.concat(fp.walls), ds = String(d);
    for (var i = 0; i < all.length; i++) { var k = lv.map[all[i][1]][all[i][0]]; if ('123'.indexOf(k) >= 0 && k !== ds) return false; }
    fp.walls.forEach(function (p) { setCell(lv, p[0], p[1], 'g'); });
    fp.ins.forEach(function (p) { setCell(lv, p[0], p[1], ds); });
    var c = lv.cups[d - 1] || (lv.cups[d - 1] = {}); c.at = [fp.ax, fp.ay, r];
    return true;
  }
  // takes cup i (0-based) off the map, with the glass the Cup tool put around it
  function unstamp(lv, i) {
    var ds = String(i + 1), c = lv.cups[i] || {};
    for (var y = 1; y < N - 1; y++) for (var x = 1; x < N - 1; x++) if (lv.map[y][x] === ds) setCell(lv, x, y, '.');
    if (c.at) footprint(c.at[0], c.at[1], c.at[2]).walls.forEach(function (p) { if (lv.map[p[1]][p[0]] === 'g') setCell(lv, p[0], p[1], '.'); });
  }
  // removes cup i and renumbers the cups after it, so the numbers stay 1, 2, 3 with no gap
  function removeCup(lv, i) {
    unstamp(lv, i);
    for (var y = 1; y < N - 1; y++) for (var x = 1; x < N - 1; x++) {
      var k = lv.map[y][x]; if ('123'.indexOf(k) >= 0 && +k > i + 1) setCell(lv, x, y, String(+k - 1));
    }
    lv.cups.splice(i, 1); while (lv.cups.length < 3) lv.cups.push({});
  }
  // the cells of cup d and which of its sides let liquid in: open[k] counts open cells on side k
  // (strict: only empty cells, liquid and drains; loose: anything but wall and glass)
  function cupInfo(lv, d) {
    var ds = String(d), cells = [], set = {};
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) if (lv.map[y][x] === ds) { cells.push([x, y]); set[x + ',' + y] = 1; }
    if (!cells.length) return null;
    var open = [0, 0, 0, 0], loose = [0, 0, 0, 0], mnx = 99, mny = 99, mxx = -1, mxy = -1;
    cells.forEach(function (c) {
      mnx = Math.min(mnx, c[0]); mxx = Math.max(mxx, c[0]); mny = Math.min(mny, c[1]); mxy = Math.max(mxy, c[1]);
      DIRS.forEach(function (v, k) {
        var nx = c[0] + v[0], ny = c[1] + v[1]; if (set[nx + ',' + ny]) return;
        var ch = (lv.map[ny] || '')[nx] || '#';
        if ('.WOLD'.indexOf(ch) >= 0) open[k]++;
        if (ch !== '#' && ch !== 'g') loose[k]++;
      });
    });
    var sides = []; open.forEach(function (n, k) { if (n) sides.push(k); });
    return { d: d, cells: cells, open: open, loose: loose, sides: sides, box: [mnx, mny, mxx, mxy] };
  }
  // tiles any liquid could ever reach (wood, ice and salt count as open, since they can give way)
  function reach(lv) {
    var seen = {}, q = [];
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) if ('WOL'.indexOf(lv.map[y][x]) >= 0) { seen[x + ',' + y] = 1; q.push([x, y]); }
    while (q.length) {
      var c = q.pop();
      DIRS.forEach(function (v) {
        var nx = c[0] + v[0], ny = c[1] + v[1], kk = nx + ',' + ny; if (seen[kk]) return;
        var ch = (lv.map[ny] || '')[nx]; if (!ch || ch === '#' || ch === 'g') return;
        seen[kk] = 1; q.push([nx, ny]);
      });
    }
    return seen;
  }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : b); }

  function toDef(lv, name) {
    var used = {};
    lv.map.join('').replace(/[123]/g, function (c) { used[c] = 1; return c; });
    var n = used['3'] ? 3 : used['2'] ? 2 : 1, cups = [];
    for (var i = 0; i < n; i++) cups.push(lv.cups[i] && lv.cups[i].fluid !== undefined ? { fluid: typeof lv.cups[i].fluid === 'number' ? FLUID_KEY[lv.cups[i].fluid] : lv.cups[i].fluid } : {});
    return { name: name || 'My level', chapter: lv.theme || 0, par: lv.par || 0, path: lv.path || '', cups: cups, map: lv.map.slice(), custom: true };
  }

  // quick checks before the solver runs, in words a player can act on. Only things that are sure
  // to stop the level: a missing cup or liquid, a cup no liquid can get to, too little liquid.
  function problems(lv) {
    var s = lv.map.join(''), has = function (c) { return s.indexOf(c) >= 0; };
    var ds = cupDigits(lv);
    if (!ds.length) return 'Add a cup. Pick Cup, then tap an empty spot.';
    if (ds[ds.length - 1] !== ds.length) return 'Cup numbers have a gap. Erase a cup and place it again.';
    if (!has('W') && !has('O') && !has('L')) return 'Add some liquid. Pick Water, Oil or Lava and paint it in.';
    var names = ['water', 'oil', 'lava'];
    for (var i = 0; i < ds.length; i++) {
      var fl = lv.cups[i] && lv.cups[i].fluid; if (typeof fl === 'string') fl = FLUID_KEY.indexOf(fl);
      if (fl === 0 && !has('W') && !(has('I') && has('L'))) return 'Cup ' + (i + 1) + ' takes water, and there is no water.';
      if (fl === 1 && !has('O')) return 'Cup ' + (i + 1) + ' takes oil, and there is no oil.';
      if (fl === 2 && !has('L')) return 'Cup ' + (i + 1) + ' takes lava, and there is no lava.';
    }
    var seen = reach(lv);
    for (i = 0; i < ds.length; i++) {
      var info = cupInfo(lv, ds[i]);
      if (!info.cells.some(function (c) { return seen[c[0] + ',' + c[1]]; })) return 'Cup ' + ds[i] + ' is closed in, so no liquid can get to it. Open one side.';
    }
    try {
      var sim = new LG.Sim(toDef(lv), { seed: 1337 });
      if (sim.n >= sim.cap - 1) return 'Too much liquid. Remove a few liquid tiles.';
      var have = sim.countTypes(), needT = [0, 0, 0], needAll = 0;
      if (has('I') && has('L')) have[0] += Math.round(s.split('I').length - 1) * sim.ppt;
      sim.cups.forEach(function (c) { needAll += c.need; if (c.fluid >= 0) needT[c.fluid] += c.need; });
      for (var t = 0; t < 3; t++) if (have[t] < needT[t]) {
        var short = Math.ceil((needT[t] - have[t]) / sim.ppt);
        return 'Not enough ' + names[t] + ' for the cups that take it. Add about ' + plural(short, names[t] + ' tile', names[t] + ' tiles') + '.';
      }
      if (have[0] + have[1] + have[2] < needAll) return 'Not enough liquid to fill every cup. Add about ' + plural(Math.ceil((needAll - have[0] - have[1] - have[2]) / sim.ppt), 'more liquid tile', 'more liquid tiles') + '.';
    } catch (e) { return 'Something on this board does not work.'; }
    return null;
  }
  // after Check finds no route: the likely reason, from the room and from the solver's best try
  function explain(lv, res) {
    var ds = cupDigits(lv), out = [];
    ds.forEach(function (d) {
      var info = cupInfo(lv, d);
      if (info.sides.length >= 2) {
        var names = info.sides.map(function (k) { return SIDE[k]; });
        var where = names.length === 4 ? 'every side' : names.length === 3 ? 'its ' + names[0] + ', ' + names[1] + ' and ' + names[2] : 'its ' + names[0] + ' and ' + names[1];
        out.push('Cup ' + d + ' is open on ' + where + ', so liquid runs back out. A cup needs walls or glass on three sides. The Cup tool makes one for you.');
      }
    });
    var b = res && res.best;
    if (b && b.prog && b.prog.length) {
      var full = b.prog.filter(function (p) { return p >= 1; }).length, worst = -1;
      b.prog.forEach(function (p, i) { if (p < 1 && (worst < 0 || p < b.prog[worst])) worst = i; });
      if (worst >= 0) {
        var pct = Math.round(b.prog[worst] * 100);
        var lead = b.prog.length > 1 ? 'The best try filled ' + full + ' of ' + b.prog.length + ' cups. ' : '';
        out.push(lead + (pct < 3 ? 'No liquid ever reached cup ' + (worst + 1) + '.' : 'Cup ' + (worst + 1) + ' got about ' + pct + '% full.'));
      }
      if (b.lost > 40) out.push('Some of the liquid drained away.');
    }
    return out.join(' ');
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
  var EXAMPLES = [
    { name: 'First Pour', about: 'One cup, one turn' },
    { name: 'Two Cups', about: 'Two cups to fill' },
    { name: 'Oil Floats', about: 'Oil sits on water' },
    { name: 'Firebreak', about: 'Lava burns through wood' }
  ];
  function Maker(game) {
    this.game = game; this.tool = '#'; this.cupSel = 0; this.openDir = 0;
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
    $('btn-mk-examples').onclick = function () { g.audio.click(); self.openExamples(); };
    $('btn-mk-surprise').onclick = function () { g.audio.click(); self.surprise(); };
    $('btn-ed-surprise').onclick = function () { g.audio.click(); self.surprise(); };
    $('btn-ed-back').onclick = function () { g.audio.click(); self.leaveEditor(); };
    $('btn-ed-test').onclick = function () { g.audio.click(); self.test(); };
    $('btn-ed-help').onclick = function () { g.audio.click(); self.openHelp(); };
    $('btn-mkhelp-ok').onclick = function () { g.audio.click(); self.closeHelp(); };
    $('btn-mkhelp-example').onclick = function () { g.audio.click(); self.closeHelp(); self.openExamples(); };
    $('btn-mkex-close').onclick = function () { g.audio.click(); self.closeExamples(); };
    $('btn-ed-check').onclick = function () { g.audio.click(); self.check(); };
    $('btn-ed-look').onclick = function () { g.audio.click(); self.lv.theme = (self.lv.theme + 1) % LG.THEMES.length; self.saveCurrent(); self.drawTools(); self.draw(); };
    $('btn-ed-clear').onclick = function () {
      g.audio.click();
      if (self.armClear) { var nb = self.blank(); self.store.made--; self.lv.map = nb.map; self.lv.cups = [{}, {}, {}]; self.armClear = false; self.dirty(); self.draw(); $('btn-ed-clear').textContent = 'Clear'; }
      else { self.armClear = true; $('btn-ed-clear').textContent = 'Tap to clear'; setTimeout(function () { self.armClear = false; $('btn-ed-clear').textContent = 'Clear'; }, 2500); }
    };
    // palette
    var pal = $('ed-tools');
    TOOLS.forEach(function (t) {
      var b = document.createElement('button'); b.className = 'tool'; b.dataset.k = t.k;
      b.innerHTML = '<i class="sw" data-k="' + t.k + '"></i><span>' + t.name + '</span>';
      b.onclick = function () { g.audio.click(); self.tool = t.k; self.drawTools(); self.drawStatus(); };
      pal.appendChild(b);
    });
    var fr = $('ed-fluids');
    FLUIDS.forEach(function (f) {
      var b = document.createElement('button'); b.dataset.v = f.v; b.textContent = f.name;
      b.onclick = function () {
        g.audio.click();
        if (cupDigits(self.lv).indexOf(self.cupSel + 1) < 0) { g.toast('Place a cup first, then pick what it takes.', 2200); return; }
        var c = self.lv.cups[self.cupSel] || (self.lv.cups[self.cupSel] = {});
        if (f.v < 0) delete c.fluid; else c.fluid = f.v;
        self.dirty(); self.drawTools(); self.draw();
      };
      fr.appendChild(b);
    });
    var op = $('ed-open');
    ['↑', '→', '↓', '←'].forEach(function (arrow, r) {
      var b = document.createElement('button'); b.dataset.r = r; b.textContent = arrow;
      b.setAttribute('aria-label', 'Opens ' + ['up', 'right', 'down', 'left'][r]);
      b.onclick = function () { g.audio.click(); self.turnCup(r); };
      op.appendChild(b);
    });
    // painting
    var cv = $('ed-canvas'), painting = false;
    function cell(e, first) {
      var r = cv.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * N), y = Math.floor((e.clientY - r.top) / r.height * N);
      if (x < 1 || y < 1 || x > N - 2 || y > N - 2) return;
      var k = self.lv.map[y][x], onCup = '123'.indexOf(k) >= 0;
      if (self.tool === 'C') { if (first) self.placeCup(x, y, k); return; }
      if (onCup) {
        if (self.tool === '.' && first) { removeCup(self.lv, +k - 1); self.cupSel = 0; self.dirty(); self.drawTools(); self.draw(); g.toast('Cup ' + k + ' removed', 1400); }
        else if (first) g.toast('That is cup ' + k + '. Pick Erase to remove it, or Cup to change it.', 2400);
        return;
      }
      if (k === self.tool) return;
      setCell(self.lv, x, y, self.tool);
      self.dirty(); self.draw();
    }
    cv.addEventListener('pointerdown', function (e) { painting = true; try { cv.setPointerCapture(e.pointerId); } catch (er) { } cell(e, true); e.preventDefault(); });
    cv.addEventListener('pointermove', function (e) { if (painting) cell(e, false); });
    cv.addEventListener('pointerup', function () { painting = false; });
    cv.addEventListener('pointercancel', function () { painting = false; });
    window.addEventListener('resize', function () { if (self.lv && self.game.state === 'maker') self.draw(); });
  };

  // Cup tool: tap a cup to pick it, tap empty space to place the next cup
  Maker.prototype.placeCup = function (x, y, k) {
    var g = this.game, lv = this.lv;
    if ('123'.indexOf(k) >= 0) { this.cupSel = +k - 1; var c = lv.cups[this.cupSel]; if (c && c.at) this.openDir = c.at[2]; this.drawTools(); this.draw(); this.drawStatus(); return; }
    var ds = cupDigits(lv);
    if (ds.length >= 3) { g.toast('Three cups at most. Erase one to place another.', 2400); return; }
    var d = ds.length + 1;
    lv.cups[d - 1] = {};
    if (!stamp(lv, x, y, this.openDir, d)) { g.toast('Too close to another cup. Try a little further away.', 2400); return; }
    // if the chosen side would face a wall here, turn the new cup to a side that is open
    var info = cupInfo(lv, d);
    if (info && !info.loose[this.openDir]) {
      var keep = lv.map.slice(), at = lv.cups[d - 1].at.slice(), order = [0, 1, 3, 2], self = this, ok = false;
      for (var t = 0; t < order.length && !ok; t++) {
        var r = order[t]; if (r === at[2]) continue;
        unstamp(lv, d - 1);
        if (stamp(lv, at[0], at[1], r, d) && cupInfo(lv, d).loose[r]) { ok = true; self.openDir = r; }
        else { lv.map = keep.slice(); lv.cups[d - 1].at = at.slice(); }
      }
    }
    this.cupSel = d - 1; g.audio.click();
    this.dirty(); this.drawTools(); this.draw(); this.warnBlocked(d, this.openDir);
  };
  // a cup whose open side faces a wall can never be filled, so say so as soon as it happens
  Maker.prototype.warnBlocked = function (d, r) {
    var info = cupInfo(this.lv, d);
    if (info && !info.loose[r]) this.game.toast('Cup ' + d + ' opens into a wall here. Move it, or pick another side.', 2800);
  };
  // the open-side buttons turn the picked cup, and set the way the next cup opens
  Maker.prototype.turnCup = function (r) {
    this.openDir = r;
    var lv = this.lv, i = this.cupSel, c = lv.cups[i];
    if (this.tool === 'C' && c && c.at && cupDigits(lv).indexOf(i + 1) >= 0 && c.at[2] !== r) {
      var keep = lv.map.slice(), at = c.at.slice();
      unstamp(lv, i);
      if (!stamp(lv, at[0], at[1], r, i + 1)) { lv.map = keep; c.at = at; this.game.toast('No room to turn cup ' + (i + 1) + ' that way here.', 2400); this.openDir = at[2]; }
      else { this.dirty(); this.warnBlocked(i + 1, r); }
      this.draw();
    }
    this.drawTools();
  };

  // any change means the level must be checked again before it can be shared
  Maker.prototype.dirty = function () {
    if (!this.lv) return;
    this.lv.par = 0; this.lv.path = ''; this.lv.code = ''; delete this.lv.report; delete this.lv.noCard;
    this.saveCurrent(); this.quick = true; this.drawStatus(); this.quick = false; this.schedulePreview();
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
    this.tool = cupDigits(this.lv).length ? '#' : 'C'; this.cupSel = 0; this.openDir = 0; this.pv = null;
    this.game.state = 'maker'; this.game.mode = null;
    this.game.show('screen-maker');
    this.drawTools(); this.draw(); this.drawStatus(); this.schedulePreview();
    if (!this.store.seenHelp) this.openHelp();
  };
  Maker.prototype.openHelp = function () { $('overlay-mkhelp').classList.add('show'); };
  Maker.prototype.closeHelp = function () {
    var o = $('overlay-mkhelp'); if (!o.classList.contains('show')) return false;
    o.classList.remove('show'); this.store.seenHelp = 1; this.persist(); return true;
  };
  // examples: a few early levels as starting points
  Maker.prototype.openExamples = function () {
    var self = this, g = this.game, list = $('mkex-list'); list.innerHTML = '';
    EXAMPLES.forEach(function (ex) {
      var def = null; LG.LEVELS.forEach(function (l) { if (l.name === ex.name) def = l; });
      if (!def) return;
      var row = document.createElement('button'); row.className = 'mk-row ex';
      row.innerHTML = '<span><b></b><br><small></small></span><i>Use</i>';
      row.querySelector('b').textContent = def.name; row.querySelector('small').textContent = ex.about;
      row.onclick = function () { g.audio.click(); self.closeExamples(); self.fromExample(def); };
      list.appendChild(row);
    });
    $('overlay-mkex').classList.add('show');
  };
  Maker.prototype.closeExamples = function () {
    var o = $('overlay-mkex'); if (!o.classList.contains('show')) return false;
    o.classList.remove('show'); return true;
  };
  // Surprise me: a board from a pool the solver has already proven (tools/build_surprise.js),
  // so it passes Check as it is. It opens playing its own solution, then it is the player's to change.
  Maker.prototype.surprise = function () {
    var pool = LG.SURPRISE || [], g = this.game;
    if (!pool.length) { g.toast('No surprise boards in this build.', 2000); return; }
    var k; do { k = Math.floor(Math.random() * pool.length); } while (pool.length > 1 && k === this.lastSurprise);
    this.lastSurprise = k;
    var def = pool[k], lv = this.blank();
    this.store.surprises = (this.store.surprises || 0) + 1;
    lv.name = 'Surprise ' + this.store.surprises; lv.map = def.map.slice(); lv.theme = (def.world || 0) % LG.THEMES.length;
    lv.cups = [0, 1, 2].map(function (i) { var c = def.cups[i]; return c && c.fluid !== undefined ? { fluid: FLUID_KEY.indexOf(c.fluid) } : {}; });
    lv.par = def.par; lv.path = def.path; lv.code = encode(lv);
    this.store.levels.unshift(lv); if (this.store.levels.length > MAX_SAVED) this.store.levels.length = MAX_SAVED;
    this.persist(); this.edit(0);
    lv.report = '';
    this.surprised = lv;
    var play = toDef(lv, lv.name); play.par = lv.par; play.path = lv.path; play.code = lv.code;
    g.playCustom(play, 'Surprise! Watch how this one is won in ' + lv.par + ' taps. Then change one thing at a time and Check it.', lv.path);
  };
  Maker.prototype.fromExample = function (def) {
    var lv = this.blank();
    lv.name = def.name + ' (my copy)'; lv.map = def.map.slice(); lv.theme = (def.chapter || 0) % LG.THEMES.length;
    lv.cups = [0, 1, 2].map(function (i) { var c = def.cups[i]; return c && c.fluid !== undefined ? { fluid: FLUID_KEY.indexOf(c.fluid) } : {}; });
    this.store.levels.unshift(lv); if (this.store.levels.length > MAX_SAVED) this.store.levels.length = MAX_SAVED;
    this.persist(); this.edit(0);
    this.game.toast('A copy of ' + def.name + '. Change anything, then Check.', 2800);
  };
  Maker.prototype.leaveEditor = function () {
    if (this.checking) { this.checking(); this.checking = null; }
    this.saveCurrent(); this.openHome();
  };

  Maker.prototype.drawTools = function () {
    var self = this, lv = this.lv;
    document.querySelectorAll('#ed-tools .tool').forEach(function (b) { b.classList.toggle('on', b.dataset.k === self.tool); });
    var cupTool = this.tool === 'C', have = cupDigits(lv).indexOf(this.cupSel + 1) >= 0;
    $('ed-cup-rows').classList.toggle('show', cupTool);
    var fl = (lv.cups[this.cupSel] || {}).fluid; if (fl === undefined) fl = -1;
    if (typeof fl === 'string') fl = FLUID_KEY.indexOf(fl);
    document.querySelectorAll('#ed-fluids button').forEach(function (b) { b.classList.toggle('sel', have && +b.dataset.v === fl); });
    document.querySelectorAll('#ed-open button').forEach(function (b) { b.classList.toggle('sel', +b.dataset.r === self.openDir); });
    $('ed-fluid-label').textContent = have ? 'Cup ' + (this.cupSel + 1) + ' takes' : 'Cup takes';
    $('ed-open-label').textContent = have && lv.cups[this.cupSel] && lv.cups[this.cupSel].at ? 'Cup ' + (this.cupSel + 1) + ' opens' : 'Opens';
    $('btn-ed-look').textContent = 'Look: ' + LG.THEMES[lv.theme].name;
  };
  Maker.prototype.drawStatus = function () {
    if (!this.lv) return;
    var st = $('ed-status'), lv = this.lv, text, warn = false;
    $('ed-title').textContent = lv.name;
    $('btn-ed-check').textContent = lv.code ? 'Share code' : 'Check';
    if (lv.code) text = 'Proven in ' + lv.par + (lv.par === 1 ? ' tap' : ' taps') + '. Share the code with friends.';
    else if (lv.report) { text = lv.report; warn = true; }
    else if (this.tool === 'C') text = cupDigits(lv).length ? 'Tap a cup to pick it, or an empty spot for another. Numbers only name the cups. Fill them all, in any order.' : 'Tap an empty spot to place a cup. The arrow buttons pick its open side, where liquid pours in.';
    else {
      var key = lv.map.join('') + JSON.stringify(lv.cups), p;
      if (this.pkey === key) p = this.pval; else if (this.quick) p = this.pval; else { p = problems(lv); this.pkey = key; this.pval = p; }
      text = p ? 'Next: ' + p : 'Faint drops show where the liquid settles before any tap. Test it, then Check.';
    }
    st.textContent = text; st.classList.toggle('warn', warn);
  };

  // the liquid preview runs off the main thread a moment after the last change
  Maker.prototype.schedulePreview = function () {
    var self = this;
    clearTimeout(this.pvTimer); this.pv = null;
    if (!this.lv) return;
    var lv = this.lv;
    this.pvTimer = setTimeout(function () {
      if (self.lv !== lv) return;
      self.drawStatus();
      if (problemsQuick(lv)) { self.draw(); return; }
      var def = toDef(lv), id = (self.pvId = (self.pvId || 0) + 1);
      var done = function (r) { if (self.pvId === id && self.lv === lv) { self.pv = r; self.draw(); } };
      try {
        if (self.pvWorker) self.pvWorker.terminate();
        var w = self.pvWorker = new Worker('js/solveworker.js');
        w.onmessage = function (e) { if (e.data.preview) { done(e.data.preview); w.terminate(); if (self.pvWorker === w) self.pvWorker = null; } };
        w.onerror = function () { w.terminate(); self.pvWorker = null; try { done(LG.Solver.preview(def, 150)); } catch (er) { } };
        w.postMessage({ preview: def, frames: 240, id: id });
      } catch (e) { try { done(LG.Solver.preview(def, 150)); } catch (er) { } }
    }, 450);
  };
  function problemsQuick(lv) { var s = lv.map.join(''); return !/[123]/.test(s) || !/[WOL]/.test(s); }

  Maker.prototype.draw = function () {
    var cv = $('ed-canvas'), wrap = cv.parentNode, size = Math.floor(Math.min(wrap.clientWidth - 24, (wrap.clientHeight || wrap.clientWidth) - 8, 520));
    if (size < 50) size = Math.min(root.innerWidth - 24, 420);
    var dpr = root.devicePixelRatio || 1;
    cv.style.width = cv.style.height = size + 'px'; cv.width = cv.height = Math.round(size * dpr);
    var c = cv.getContext('2d'), t = cv.width / N, th = LG.THEMES[this.lv.theme], lv = this.lv, self = this;
    var css = function (a, al) { return 'rgba(' + Math.round(a[0] * 255) + ',' + Math.round(a[1] * 255) + ',' + Math.round(a[2] * 255) + ',' + (al === undefined ? 1 : al) + ')'; };
    c.fillStyle = css(th.bgA); c.fillRect(0, 0, cv.width, cv.height);
    var fcol = [LG.FLUID_COLORS.water.ui, LG.FLUID_COLORS.oil.ui, LG.FLUID_COLORS.lava.ui];
    // where the liquid went in the preview, under everything else
    if (this.pv && this.pv.W === N) {
      for (var q = 0; q < this.pv.visit.length; q++) {
        var v = this.pv.visit[q]; if (v < 0.02) continue;
        c.fillStyle = 'rgba(140,200,255,' + (0.05 + v * 0.16).toFixed(3) + ')'; c.fillRect((q % N) * t, Math.floor(q / N) * t, t, t);
      }
    }
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      var k = lv.map[y][x], X = x * t, Y = y * t;
      if (k === '.') { c.strokeStyle = 'rgba(255,255,255,0.05)'; c.lineWidth = 1; c.strokeRect(X + 0.5, Y + 0.5, t - 1, t - 1); continue; }
      var col = null;
      if (k === '#') col = css(th.wall);
      else if (k === 'W') col = fcol[0];
      else if (k === 'O') col = fcol[1];
      else if (k === 'L') col = fcol[2];
      else if (k === 'D') col = '#2a1640';
      else if (k === 'w') col = '#7a5232';
      else if (k === 'I') col = '#cfefff';
      else if (k === 'X') col = '#f2d8e4';
      else if (k === 'g') col = 'rgba(170,220,255,0.45)';
      if (col) { c.fillStyle = col; c.fillRect(X, Y, t, t); }
      if (k === 'g') { c.strokeStyle = 'rgba(220,240,255,0.7)'; c.lineWidth = Math.max(1, t * 0.05); c.strokeRect(X + t * 0.1, Y + t * 0.1, t * 0.8, t * 0.8); }
      if (k === '#') { c.fillStyle = css(th.rim, 0.25); c.fillRect(X, Y, t, Math.max(1, t * 0.08)); }
      if (k === 'D') { c.strokeStyle = '#b06bff'; c.lineWidth = t * 0.1; c.beginPath(); c.arc(X + t / 2, Y + t / 2, t * 0.28, 0, Math.PI * 2); c.stroke(); }
      if ('123'.indexOf(k) >= 0) {
        var fl = (lv.cups[+k - 1] || {}).fluid; if (typeof fl === 'string') fl = FLUID_KEY.indexOf(fl);
        c.fillStyle = LG.cupCss(fl === undefined ? -1 : fl) + '38'; c.fillRect(X, Y, t, t);
      }
    }
    // each cup: an outline, its number once, and arrows into each open side
    cupDigits(lv).forEach(function (d) {
      var info = cupInfo(lv, d), b = info.box, fl = (lv.cups[d - 1] || {}).fluid; if (typeof fl === 'string') fl = FLUID_KEY.indexOf(fl);
      var cc = LG.cupCss(fl === undefined ? -1 : fl), x0 = b[0] * t, y0 = b[1] * t, w = (b[2] - b[0] + 1) * t, h = (b[3] - b[1] + 1) * t;
      var picked = self.tool === 'C' && self.cupSel === d - 1;
      c.strokeStyle = cc; c.lineWidth = Math.max(1.5, t * (picked ? 0.14 : 0.08)); c.setLineDash(picked ? [] : [t * 0.25, t * 0.15]);
      c.strokeRect(x0 + t * 0.08, y0 + t * 0.08, w - t * 0.16, h - t * 0.16); c.setLineDash([]);
      c.fillStyle = cc; c.font = '800 ' + Math.round(t * 0.9) + 'px Outfit, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(d), x0 + w / 2, y0 + h / 2 + t * 0.05);
      info.sides.forEach(function (k) {
        var v = DIRS[k], mx = x0 + w / 2 + v[0] * (w / 2 + t * 0.55), my = y0 + h / 2 + v[1] * (h / 2 + t * 0.55);
        c.save(); c.translate(mx, my); c.rotate(Math.atan2(-v[1], -v[0])); // point into the cup
        c.fillStyle = cc; c.globalAlpha = 0.9; c.beginPath();
        c.moveTo(t * 0.32, 0); c.lineTo(-t * 0.22, -t * 0.3); c.lineTo(-t * 0.22, t * 0.3); c.closePath(); c.fill(); c.restore();
      });
    });
    // where each drop settles with no taps
    if (this.pv && this.pv.W === N) {
      var pts = this.pv.pts, rr = Math.max(1, t * 0.09);
      c.globalAlpha = 0.55;
      for (var i = 0; i < pts.length; i += 3) { c.fillStyle = fcol[pts[i + 2]]; c.fillRect(pts[i] * t - rr, pts[i + 1] * t - rr, rr * 2, rr * 2); }
      c.globalAlpha = 1;
    }
  };

  // ---------- play, check, share ----------
  Maker.prototype.test = function () {
    var p = problems(this.lv); if (p) { this.lv.report = p; this.drawStatus(); this.game.toast('Not ready yet', 1600); return; }
    this.saveCurrent();
    var def = toDef(this.lv, this.lv.name); def.testing = true;
    this.game.playCustom(def, this.lv.code ? null : 'Test run. Check it afterwards to get a share code.');
  };
  Maker.prototype.check = function () {
    var self = this, g = this.game;
    if (this.lv.code) { this.shareCode(this.lv); return; }
    if (this.checking) return;
    var p = problems(this.lv); if (p) { this.lv.report = p; this.drawStatus(); g.toast('Not ready yet', 1600); return; }
    var lv = this.lv, def = toDef(lv, lv.name), btn = $('btn-ed-check');
    delete lv.report;
    $('ed-status').textContent = 'Looking for a way through, up to 7 taps deep…'; $('ed-status').classList.remove('warn');
    this.checking = runSolver(def, function (pr) { btn.innerHTML = '<i class="spin"></i>Checking ' + Math.round(pr * 100) + '%'; }, function (res) {
      self.checking = null;
      if (res && res.par) {
        // the route must also hold up when played at the game's own speed, without a wrong dead-end card
        def.par = res.par; def.path = res.path;
        if (!LG.Solver.cardSafe(def, res.path)) lv.noCard = true;
        lv.par = res.par; lv.path = res.path; lv.code = encode(lv);
        self.saveCurrent(); g.audio.win();
        g.toast('Solved in ' + res.par + (res.par === 1 ? ' tap' : ' taps') + '. Your code is ready.', 2600);
      } else if (res && res.par === 0) {
        lv.report = 'It fills itself with no taps. Move the liquid away from the cup so it takes a turn or two.';
        g.toast('It fills itself with no taps', 2000);
      } else {
        var why = explain(lv, res);
        lv.report = (res && res.tooBig ? 'Too many different ways to try, so Check gave up. Make the room smaller or simpler. ' : 'No way through in 7 taps. ') + why;
        g.toast(res && res.tooBig ? 'Check gave up' : 'No way through in 7 taps', 2000);
        self.saveCurrent();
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
  LG.MakerCode = { encode: encode, decode: decode, toDef: toDef, problems: problems, explain: explain, cupInfo: cupInfo, stamp: stamp, removeCup: removeCup, footprint: footprint };
})(window);
