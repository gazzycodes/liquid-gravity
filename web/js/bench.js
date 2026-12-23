/* Liquid Gravity - smoothness test. TEMPORARY: remove before launch (this file, its <script> tag,
 * the Settings button set-bench, the hooks marked "smoothness test" in game.js and render.js, and
 * deviceInfo/shareReport in GameBridge.kt).
 *
 * Settings > Smoothness test plays fixed scenes by itself, with the same taps every time: the menu,
 * a light level, a heavy pouring level and a lava and fire level. Each scene runs normally, then
 * with one effect or part off at a time, then normally again (to show heat or drift). Every frame's
 * time is kept, with the time spent on physics, drawing and the buttons. Nothing it does touches
 * progress, stars, drops, scores or the league: the boards are only watched, never won or lost.
 * At the end it shows a short result and offers the full report through Android's share sheet.
 */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  var HALF = Math.PI / 2;
  var K = LG.benchSpeed || 1; // test harness only: shorter phases
  var WARM = 1.0 * K, RUN = 3.5 * K, PROBE = 0.7 * K; // seconds per phase: settle, record, time the graphics chip
  var TAPS = [0.5, 2.0, 3.5];             // scripted taps (seconds into each level phase)
  var DIRS = [1, 1, -1];
  var MAXF = 1200;

  function $(id) { return document.getElementById(id); }
  // script errors since the app started, for the report (messages and places in the game's own files only)
  var ERRORS = LG.benchErrors = [];
  root.addEventListener('error', function (e) { if (ERRORS.length < 20) ERRORS.push(((e.message || 'error') + ' at ' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || '?')).slice(0, 200)); });
  // Taps since the app started (last 60), for the report: what each tap landed on, the game's own work
  // for it, and when the next two frames came (the second is the first picture that shows the change).
  // Also app switches and ads. Costs a few microseconds a tap; nothing is recorded between taps.
  var TAPS_LOG = LG.benchTaps = [], EVENTS = LG.benchEvents = [], t0App = performance.now();
  function nameOf(el) {
    var b = el && el.closest ? el.closest('button, .btn, .node, .icon-btn, a') : null;
    var e = b || el;
    if (!e) return 'nothing';
    var txt = b ? (b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 18) : '';
    return (e.id ? '#' + e.id : (e.className && e.className.baseVal === undefined ? '.' + String(e.className).split(' ')[0] : e.tagName.toLowerCase())) + (txt ? ' "' + txt + '"' : '') + (b ? '' : ' (not a button)');
  }
  var cur = null;
  document.addEventListener('pointerdown', function (e) {
    cur = { at: performance.now(), on: nameOf(e.target), state: LG.game ? LG.game.state : '' };
    TAPS_LOG.push(cur); if (TAPS_LOG.length > 60) TAPS_LOG.shift();
  }, true);
  root.addEventListener('click', function () {
    var t = cur; if (!t || t.work !== undefined) return;
    t.work = performance.now() - t.at;
    requestAnimationFrame(function () { t.f1 = performance.now() - t.at; requestAnimationFrame(function () { t.f2 = performance.now() - t.at; t.after = LG.game ? LG.game.state : ''; }); });
  });
  LG.benchEvent = function (what) { EVENTS.push(((performance.now() - t0App) / 1000).toFixed(1) + ' s ' + what); if (EVENTS.length > 60) EVENTS.shift(); };
  function seeded(seed) { var s = seed >>> 0 || 1; return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  function bridge() { return root.AndroidBridge || null; }
  function call(fn) { try { var b = bridge(); return b && b[fn] ? b[fn]() : null; } catch (e) { return null; } }

  function findLevel(names, test) {
    var L = LG.LEVELS || [];
    for (var n = 0; n < names.length; n++) for (var i = 0; i < L.length; i++) if (L[i].name === names[n]) return i;
    for (i = 0; i < L.length; i++) if (test(L[i].map.join(''))) return i;
    return 0;
  }

  var EFFECTS = {
    normal: { label: 'normal' },
    glow: { label: 'glow off', off: 'bloom' },
    frost: { label: 'frosted glass off', frost: true },
    sky: { label: 'sky redraw off', off: 'sky' },
    fringe: { label: 'colour fringe off', off: 'fringe' },
    anim: { label: 'title animations off', anim: true },
    sharp1: { label: 'sharpness 1.00x', sharp1: true },
    again: { label: 'normal again' }
  };

  function Bench(game) {
    this.g = game;
    var heavy = findLevel(['Saltpan', 'White Gold'], function (m) { return /W/.test(m); });
    var lava = findLevel([], function (m) { return /L/.test(m) && /w/.test(m); });
    this.scenes = [
      { name: 'Menu', title: true, phases: ['normal', 'glow', 'frost', 'sky', 'fringe', 'anim', 'sharp1', 'again'] },
      { name: 'Light level (' + LG.LEVELS[0].name + ')', level: 0, phases: ['normal', 'glow', 'frost', 'sky', 'fringe', 'sharp1', 'again'] },
      { name: 'Heavy pour (' + LG.LEVELS[heavy].name + ')', level: heavy, phases: ['normal', 'glow', 'frost', 'sky', 'fringe', 'sharp1', 'again'] },
      { name: 'Lava and fire (' + LG.LEVELS[lava].name + ')', level: lava, phases: ['normal', 'glow', 'frost', 'sky', 'fringe', 'sharp1', 'again'] }
    ];
    this.total = this.scenes.reduce(function (a, s) { return a + s.phases.length; }, 0);
    this.results = [];
    this.costMs = 0; this.costN = 0;
  }

  Bench.prototype.start = function () {
    var g = this.g;
    this.saved = JSON.stringify(g.save);
    this.rand = Math.random;
    this.keep = { scale: g.renderScale, ctxScale: JSON.stringify(g.ctxScale), timeGpu: g.renderer.timeGpu, noAnim: document.body.classList.contains('no-anim'), glass: document.body.classList.contains('gl-glass') };
    document.body.classList.add('gl-glass'); document.body.classList.remove('no-anim');
    this.device = {};
    try { this.device = JSON.parse(call('deviceInfo') || '{}'); } catch (e) { this.device = {}; }
    this.version = call('version') || 'web';
    this.startedAt = new Date(); this.t0perf = performance.now();
    this.si = 0; this.pi = -1; this.done = 0;
    g.renderer.timeGpu = true; // the chip timer where there is one; else a few timed frames after each phase
    this.bar();
    this.nextPhase(performance.now());
  };

  // a small bar at the top while the test runs, with a Stop button
  Bench.prototype.bar = function () {
    var b = $('bench-bar');
    if (!b) {
      b = document.createElement('div'); b.id = 'bench-bar';
      b.innerHTML = '<div class="bb-text"><b>Smoothness test</b><span id="bench-what"></span></div><div class="bb-prog"><i id="bench-prog"></i></div><button id="bench-stop" class="btn glass">Stop</button>';
      document.body.appendChild(b);
      // a clear layer under the bar keeps stray taps away from the game's own buttons
      var blk = document.createElement('div'); blk.id = 'bench-block'; document.body.appendChild(blk);
      var self = this;
      $('bench-stop').onclick = function () { self.finish(true); };
    }
    b.style.display = 'flex'; $('bench-block').style.display = 'block';
  };

  Bench.prototype.nextPhase = function (ts) {
    var g = this.g, sc = this.scenes[this.si];
    this.pi++;
    if (this.pi >= sc.phases.length) { this.si++; this.pi = 0; sc = this.scenes[this.si]; }
    if (!sc) { this.finish(false); return; }
    var key = sc.phases[this.pi], ef = EFFECTS[key];
    // the same random numbers every phase, so the same splashes and title turns happen each time
    Math.random = seeded(1234 + this.si * 101);
    g.renderer.off = {}; if (ef.off) g.renderer.off[ef.off] = true;
    this.noFrost = !!ef.frost;
    document.body.classList.toggle('no-anim', !!ef.anim);
    var sc1 = ef.sharp1 ? 1 : g.maxScale;
    if (Math.abs(g.renderScale - sc1) > 0.001) { g.renderScale = sc1; g.resize(); }
    if (sc.title) { g.startTitle(); g.titleT = 0; }
    else {
      g.mode = 'bench'; g.levelIndex = sc.level;
      g.loadSim(LG.LEVELS[sc.level]); g.state = 'bench'; g.show('hud'); g.updateHud();
      $('btn-undo').classList.remove('hide'); $('btn-hint').classList.remove('hide'); // shown as in play, so their glass is drawn too
    }
    this.cur = { scene: sc.name, key: key, label: ef.label, t0: ts, taps: 0,
      dt: new Float32Array(MAXF), phys: new Float32Array(MAXF), draw: new Float32Array(MAXF), hud: new Float32Array(MAXF), js: new Float32Array(MAXF), at: new Float32Array(MAXF), n: 0,
      gpu: [], sharp: g.renderScale };
    $('bench-what').textContent = ' \u00b7 ' + sc.name + ' \u00b7 ' + ef.label;
    $('bench-prog').style.width = Math.round(100 * this.done / this.total) + '%';
  };

  // called by the game at the start of each drawn frame; scripted taps and phase changes
  Bench.prototype.tick = function (ts) {
    var g = this.g, c = this.cur; if (!c) return;
    g.lastInput = ts; g.idleT = 0;
    var t = (ts - c.t0) / 1000;
    if (!this.scenes[this.si].title) {
      while (c.taps < TAPS.length && t >= TAPS[c.taps]) { var d = DIRS[c.taps]; g.view.target += d * HALF; g.view.vel += d * 1.5; g.view.pulse = 1; c.taps++; }
    }
    c.rec = t >= WARM && t < WARM + RUN;
    // after recording: a few frames timed start to finish on the graphics chip (phones without a chip timer)
    g.renderer.syncProbe = t >= WARM + RUN && !g.renderer.gpuT && (Math.floor((t - WARM - RUN) * 60) % 10 === 0);
    if (t >= WARM + RUN + PROBE) this.endPhase(ts);
  };

  Bench.prototype.after = function (dtMs, phys, draw, hud, js) {
    var c = this.cur; if (!c) return;
    var q0 = performance.now();
    var r = this.g.renderer;
    if (c.rec && c.n < MAXF) {
      var i = c.n++;
      c.dt[i] = dtMs; c.phys[i] = phys; c.draw[i] = draw; c.hud[i] = hud; c.js[i] = js; c.at[i] = (performance.now() - this.t0perf) / 1000;
      if (r.gpuT && r.gpuMs != null) c.gpu.push(r.gpuMs);
    } else if (!c.rec && r.gpuLast != null && r.gpuLastAt !== c.lastProbe) { c.lastProbe = r.gpuLastAt; if ((performance.now() - c.t0) / 1000 > WARM + RUN) c.gpu.push(r.gpuLast); }
    this.costMs += performance.now() - q0; this.costN++;
  };

  Bench.prototype.endPhase = function (ts) {
    var c = this.cur; this.cur = null;
    var dev = {}; try { dev = JSON.parse(call('deviceInfo') || '{}'); } catch (e) { }
    c.heat = dev.heat || 'not available'; c.screenHz = dev.screen || 'not available'; c.saver = dev.batterySaver;
    this.results.push(c); this.done++;
    this.nextPhase(ts);
  };

  function pct(a, p) { if (!a.length) return 0; var s = Array.prototype.slice.call(a).sort(function (x, y) { return x - y; }); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]; }
  function avg(a, n) { var t = 0; for (var i = 0; i < n; i++) t += a[i]; return n ? t / n : 0; }
  function f1(x) { return (Math.round(x * 10) / 10).toFixed(1); }

  Bench.prototype.stats = function (c) {
    var n = c.n, dt = c.dt.subarray(0, n);
    var med = pct(dt, 0.5), late = 0, worst = [];
    for (var i = 0; i < n; i++) { if (dt[i] > 25) late++; worst.push([dt[i], c.at[i]]); }
    worst.sort(function (a, b) { return b[0] - a[0]; });
    var js = avg(c.js, n), gpu = c.gpu.length ? pct(c.gpu, 0.5) : null;
    return { n: n, fps: med ? 1000 / med : 0, med: med, p95: pct(dt, 0.95), p99: pct(dt, 0.99), late: n ? 100 * late / n : 0,
      worst: worst.slice(0, 3), phys: avg(c.phys, n), draw: avg(c.draw, n), hud: avg(c.hud, n), js: js, wait: Math.max(0, avg(dt, n) - js), gpu: gpu };
  };

  Bench.prototype.finish = function (stopped) {
    var g = this.g;
    if (this.finished) return; this.finished = true;
    this.cur = null;
    Math.random = this.rand;
    g.renderer.off = {}; g.renderer.timeGpu = this.keep.timeGpu; g.renderer.syncProbe = false;
    document.body.classList.toggle('no-anim', this.keep.noAnim); document.body.classList.toggle('gl-glass', this.keep.glass);
    try { g.ctxScale = JSON.parse(this.keep.ctxScale); } catch (e) { }
    if (Math.abs(g.renderScale - this.keep.scale) > 0.001) { g.renderScale = this.keep.scale; g.resize(); }
    // progress exactly as it was before the test
    if (JSON.stringify(g.save) !== this.saved) { g.save = JSON.parse(this.saved); g.saveNow(); }
    g.bench = null; g.frameTimes.length = 0;
    var bar = $('bench-bar'); if (bar) bar.style.display = 'none';
    var blk = $('bench-block'); if (blk) blk.style.display = 'none';
    g.startTitle(); g.applyLook();
    if (stopped) { g.toast('Smoothness test stopped. Nothing was changed.', 2600); return; }
    this.report = this.text();
    this.showResult();
  };

  Bench.prototype.summaryLines = function () {
    var self = this, out = [];
    this.scenes.forEach(function (sc) {
      var rs = self.results.filter(function (r) { return r.scene === sc.name; });
      var norm = rs.filter(function (r) { return r.key === 'normal'; })[0]; if (!norm) return;
      var s = self.stats(norm);
      var line = sc.name + ': ' + Math.round(s.fps) + ' fps, slowest 1% ' + f1(s.p99) + ' ms, late ' + Math.round(s.late) + '%';
      var costs = rs.filter(function (r) { return r.key !== 'normal' && r.key !== 'again'; }).map(function (r) { return { label: r.label, save: avg(norm.dt, norm.n) - avg(r.dt, r.n) }; })
        .sort(function (a, b) { return b.save - a.save; });
      if (costs.length && costs[0].save > 0.5) line += '; most gained with ' + costs[0].label + ' (' + f1(costs[0].save) + ' ms a frame)';
      out.push(line);
    });
    return out;
  };

  Bench.prototype.text = function () {
    var self = this, d = this.device, L = [];
    var gl = this.g.renderer;
    L.push('Liquid Gravity smoothness report');
    L.push('Build: ' + this.version + '   Date: ' + this.startedAt.toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
    L.push('Phone: ' + (d.maker ? d.maker + ' ' + d.model : 'not available') + '   Android: ' + (d.android ? d.android + ' (SDK ' + d.sdk + ')' : 'not available') + '   WebView: ' + (d.webview || 'not available'));
    L.push('Graphics chip: ' + (gl.info || 'not available') + '   Chip timer: ' + (gl.gpuT ? 'yes' : 'no, sampled by waiting for the chip after each phase'));
    L.push('Screen: ' + root.innerWidth + 'x' + root.innerHeight + ' at ' + (root.devicePixelRatio || 1) + 'x, drawn at up to ' + this.g.maxScale.toFixed(2) + 'x   Refresh now,max: ' + (d.screen || 'not available'));
    L.push('Start: heat ' + (d.heat || 'not available') + ', heat headroom ' + (d.heatHeadroom || 'not available') + ', battery saver ' + (d.batterySaver === undefined ? 'not available' : (d.batterySaver ? 'on' : 'off')) + ', battery ' + (d.battery === undefined ? 'not available' : d.battery + '%' + (d.charging ? ' charging' : '')));
    L.push('Look: ' + (this.g.save.look || 'dark') + '   Browser: ' + navigator.userAgent.replace(/\s*\(.*?\)\s*/, ' '));
    L.push('Script errors since the app started: ' + (ERRORS.length ? ERRORS.length + '\n  ' + ERRORS.join('\n  ') : 'none'));
    var g0 = this.g;
    L.push('Extra game loops caught and stopped: ' + (g0.dupFrames || 0) + ' frames');
    L.push('');
    L.push('Taps since the app started (last ' + TAPS_LOG.length + '): seconds since start, what it landed on, screen, game work ms, first frame ms, picture shown ms');
    TAPS_LOG.forEach(function (t) { L.push('  ' + ((t.at - t0App) / 1000).toFixed(1) + ' s  ' + t.on + '  [' + t.state + (t.after && t.after !== t.state ? ' to ' + t.after : '') + ']  ' + (t.work === undefined ? 'no click' : Math.round(t.work) + ' / ' + (t.f1 === undefined ? '-' : Math.round(t.f1)) + ' / ' + (t.f2 === undefined ? '-' : Math.round(t.f2)))); });
    L.push('App switches and ads (last ' + EVENTS.length + '):' + (EVENTS.length ? '' : ' none'));
    EVENTS.forEach(function (x) { L.push('  ' + x); });
    L.push('');
    L.push('Recording cost: ' + (this.costN ? (1000 * this.costMs / this.costN).toFixed(1) : '0') + ' microseconds a frame');
    L.push('');
    L.push('Times in ms per frame. med: middle frame; p95, p99: the slowest 5% and 1% start here; late: frames over 25 ms;');
    L.push('physics, drawing (the game sending the picture), buttons (2D canvas), js (all game work); wait: frame time');
    L.push('left after game work (graphics chip, browser and screen); chip: graphics chip time for one frame.');
    L.push('');
    L.push('Summary');
    this.summaryLines().forEach(function (l) { L.push('- ' + l); });
    L.push('');
    var head = pad('phase', 22) /* n/a: the phone can't give this value */ + pad('fps', 5) + pad('med', 6) + pad('p95', 6) + pad('p99', 6) + pad('late%', 6) + pad('phys', 6) + pad('draw', 6) + pad('btns', 6) + pad('js', 6) + pad('wait', 6) + pad('chip', 6) + pad('sharp', 6) + pad('Hz', 8) + pad('heat', 9) + 'longest (ms at s)';
    var lastScene = '';
    this.results.forEach(function (r) {
      if (r.scene !== lastScene) { L.push(''); L.push(r.scene); L.push(head); lastScene = r.scene; }
      var s = self.stats(r);
      L.push(pad(r.label, 22) + pad(String(Math.round(s.fps)), 5) + pad(f1(s.med), 6) + pad(f1(s.p95), 6) + pad(f1(s.p99), 6) + pad(String(Math.round(s.late)), 6) +
        pad(f1(s.phys), 6) + pad(f1(s.draw), 6) + pad(f1(s.hud), 6) + pad(f1(s.js), 6) + pad(f1(s.wait), 6) + pad(s.gpu == null ? 'n/a' : f1(s.gpu), 6) + pad(r.sharp.toFixed(2), 6) +
        pad(r.screenHz === 'not available' ? 'n/a' : String(r.screenHz).replace(',', '/'), 8) + pad(r.heat === 'not available' ? 'n/a' : String(r.heat), 9) + s.worst.map(function (w) { return f1(w[0]) + '@' + f1(w[1]); }).join(' '));
    });
    L.push('');
    L.push('Every frame (ms), per phase');
    this.results.forEach(function (r) {
      var a = []; for (var i = 0; i < r.n; i++) a.push(f1(r.dt[i]));
      L.push(r.scene + ' / ' + r.label + ': ' + a.join(' '));
    });
    return L.join('\n');
    function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
  };

  Bench.prototype.showResult = function () {
    var self = this, ov = $('overlay-bench');
    if (!ov) {
      ov = document.createElement('section'); ov.id = 'overlay-bench'; ov.className = 'screen';
      ov.innerHTML = '<div class="card scroll-card"><h2>Smoothness test</h2><div class="scroll"><p class="dim" id="bench-sum"></p></div>' +
        '<div class="row2"><button id="bench-close" class="btn glass">Close</button><button id="bench-share" class="btn primary">Share report</button></div></div>';
      document.body.appendChild(ov);
    }
    $('bench-sum').innerHTML = this.summaryLines().map(function (l) { return '<span style="display:block;margin:0 0 10px">' + l.replace(/[<&]/g, '') + '</span>'; }).join('') +
      '<span style="display:block;opacity:.75">Nothing was uploaded. Share report makes one text file you can send.</span>';
    $('bench-close').onclick = function () { ov.classList.remove('show'); };
    $('bench-share').onclick = function () {
      var b = bridge();
      if (b && b.shareReport) b.shareReport(self.report);
      else { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([self.report], { type: 'text/plain' })); a.download = 'liquid-gravity-smoothness.txt'; a.click(); }
    };
    ov.classList.add('show');
    LG.lastBenchReport = this.report;
  };

  LG.Bench = Bench;
})(window);
