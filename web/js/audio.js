/* Liquid Gravity - procedural audio. Every sound is synthesised with Web Audio at runtime:
   no sample files, no network.

   Signal flow (all long-lived nodes are built once in init()):
     one-shot voices -> 7 fixed stereo slots -> sfxBus ---------------------------\
                    \-> reverb sends (lo / hi) -> convolver ----------------------+-> master
     flow bed (looping bubbly water texture + rush noise) -> panner -> sfxBus     |      |
     pad (detuned voices -> lowpass) -> padBus --\                                |  glue comp
     melody notes -> 5 music slots -> notesBus --+-> musicBus -> duck -----------/       |
                                   \-> ping-pong echo -/                             limiter
                                                                                         |
                                                                         soft clip -> speakers
   A one-shot costs 2-4 nodes, which disconnect themselves when they end. Live voices are
   counted and capped, and frequent sounds (drips, crackles) give way first. The generative
   score runs on a ~100 ms lookahead timer and only ever has a handful of notes alive. */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};

  var MASTER = 0.8;     // master level with sound on
  var MUSIC = 0.4;      // music bus level with music on
  var SFX_CAP = 56;     // hard cap on live sfx sources
  var SFX_SOFT = 30;    // above this, frequent low-priority sounds are skipped
  var MUS_CAP = 12;     // cap on live melody/pulse sources (pad voices excluded)
  var LOOK = 0.3;       // scheduler lookahead, seconds
  var TICK = 100;       // scheduler period, ms
  var SLOTS = [-0.85, -0.57, -0.28, 0, 0.28, 0.57, 0.85];
  var MSLOTS = [-0.7, -0.35, 0, 0.35, 0.7];
  var DEFAULT_CHORD = [146.83, 220.0, 277.18, 329.63];
  var warned = 0;

  function num(v, d) { v = +v; return isFinite(v) ? v : d; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function P(v) { return clamp(num(v, 0), -1, 1); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function mod(a, n) { return ((a % n) + n) % n; }
  function semis(f, r) { return 12 * Math.log(f / r) / Math.LN2; }
  function conn(node, dest) {
    if (!dest) return;
    if (dest.length !== undefined) { for (var i = 0; i < dest.length; i++) if (dest[i]) node.connect(dest[i]); }
    else node.connect(dest);
  }
  // Freeze a param at its current value so a new ramp starts from there without a click.
  function hold(p, t) {
    if (p.cancelAndHoldAtTime) { try { p.cancelAndHoldAtTime(t); return; } catch (e) { } }
    var v = p.value; p.cancelScheduledValues(t); p.setValueAtTime(v, t);
  }
  function nearest(arr, v) {
    var b = 0, bd = 1e9; for (var i = 0; i < arr.length; i++) { var d = Math.abs(arr[i] - v); if (d < bd) { bd = d; b = i; } } return b;
  }

  // ---------------------------------------------------------------- musical key per world
  // Each world's chord picks one of four musical characters (by the chord root's pitch class)
  // and a pentatonic/hexatonic scale built around the chord tones. Effects use the same key, so
  // drips, fill ticks and chimes always sit in harmony with the score.
  var STYLES = [
    { bpm: 60, dens: 0.38, voice: 'warm', oct: 0, pulse: 'beat', every: 1, cut: 650, echo: 0.26, spark: 0.12, pv: 1.0 },   // roots on A: dark, slow, heartbeat
    { bpm: 74, dens: 0.46, voice: 'pluck', oct: 1, pulse: null, every: 1, cut: 1150, echo: 0.34, spark: 0.28, pv: 0.85 },  // roots on D: flowing bright plucks
    { bpm: 56, dens: 0.45, voice: 'bell', oct: 1, pulse: 'deep', every: 2, cut: 780, echo: 0.4, spark: 0.32, pv: 0.9 },    // roots on B: sparse glassy bells
    { bpm: 68, dens: 0.48, voice: 'mallet', oct: 0, pulse: 'soft', every: 2, cut: 950, echo: 0.26, spark: 0.2, pv: 1.0 }    // roots on C: soft warm mallets
  ];

  function Key(chord) {
    var f = [], i, v;
    if (chord && chord.length) for (i = 0; i < chord.length && f.length < 6; i++) { v = +chord[i]; if (isFinite(v) && v > 30 && v < 4000) f.push(v); }
    if (!f.length) f = DEFAULT_CHORD.slice();
    f.sort(function (a, b) { return a - b; });
    var r = f[0], has = {}, scale = [];
    for (i = 0; i < f.length; i++) has[mod(Math.round(semis(f[i], r)), 12)] = 1;
    var minor = has[3] && !has[4];
    var cand = minor ? [0, 2, 3, 5, 7, 10] : [0, 2, 4, 7, 9, 11];
    for (i = 0; i < 12; i++) {
      if (has[i]) { scale.push(i); continue; }
      if (cand.indexOf(i) < 0 || has[mod(i - 1, 12)] || has[mod(i + 1, 12)]) continue; // no semitone rubs
      scale.push(i);
    }
    this.scale = scale; this.n = scale.length;
    this.t3 = scale.indexOf(minor ? 3 : 4); if (this.t3 < 0) this.t3 = Math.min(1, this.n - 1);
    this.t5 = scale.indexOf(7); if (this.t5 < 0) this.t5 = this.n >> 1;
    this.style = STYLES[mod(Math.round(semis(r, 55)), 12) % 4];
    var b = r; while (b < 220) b *= 2; while (b >= 440) b /= 2;
    this.base = b;                                     // tonal centre for effects (220-440 Hz)
    this.mel = b * Math.pow(2, this.style.oct);        // melody register
    this.bass = r; while (this.bass < 100) this.bass *= 2; while (this.bass >= 200) this.bass /= 2;
    this.root = r; this.pad = f;
    this.id = f.map(function (x) { return x.toFixed(2); }).join(',');
    this.drips = [this.range(760, 1500), this.range(270, 560), this.range(82, 170)];
  }
  Key.prototype.note = function (deg, ref) {
    var n = this.n, o = Math.floor(deg / n);
    return (ref || this.base) * Math.pow(2, (this.scale[deg - o * n] + 12 * o) / 12);
  };
  Key.prototype.range = function (lo, hi) {
    var out = [];
    for (var d = -5 * this.n; d < 6 * this.n; d++) { var f = this.note(d); if (f >= lo && f <= hi) out.push(f); }
    return out.length > 1 ? out : [lo, hi];
  };
  // 0 root, 1 third, 2 fifth, 3 octave, 4 octave+third ...
  Key.prototype.chordDeg = function (i) { var c = [0, this.t3, this.t5]; return c[mod(i, 3)] + this.n * Math.floor(i / 3); };

  // ---------------------------------------------------------------- generated buffers
  function softClipCurve() {
    var n = 2048, c = new Float32Array(n), k = 0.7;
    for (var i = 0; i < n; i++) {
      var x = i / (n - 1) * 2 - 1, a = Math.abs(x);
      c[i] = a <= k ? x : (x < 0 ? -1 : 1) * (k + (1 - k) * Math.tanh((a - k) / (1 - k)));
    }
    return c; // linear below 0.7, never above 0.93
  }

  function makeIR(ctx, secs) {
    var sr = ctx.sampleRate, len = Math.floor(sr * secs), ir = ctx.createBuffer(2, len, sr), pre = Math.floor(sr * 0.012);
    for (var ch = 0; ch < 2; ch++) {
      var d = ir.getChannelData(ch), y = 0;
      for (var i = pre; i < len; i++) {
        var p = (i - pre) / (len - pre), c = 0.85 - 0.7 * p;               // darker as it decays
        y += c * ((Math.random() * 2 - 1) - y);
        d[i] = y * Math.exp(-p * 6.5) * (p < 0.004 ? p / 0.004 : 1);
      }
    }
    return ir;
  }

  function makeNoise(ctx) {
    var len = ctx.sampleRate * 2, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  // A seamless 2 s loop of running water: soft brown noise with a slow slosh, plus ~110 tiny
  // bubble chirps (rising sine blips, the ring of a bubble forming). Baked once, so the
  // continuous pour costs one looping source at runtime.
  function makeWater(ctx) {
    var sr = 22050, b;
    try { b = ctx.createBuffer(1, sr * 2, sr); } catch (e) { sr = ctx.sampleRate; b = ctx.createBuffer(1, sr * 2, sr); }
    var len = b.length, d = b.getChannelData(0), fade = Math.floor(sr * 0.1), tmp = new Float32Array(len + fade), y = 0, i, j;
    for (i = 0; i < len + fade; i++) { y = 0.985 * y + 0.015 * (Math.random() * 2 - 1); tmp[i] = y * 4; }
    for (i = 0; i < fade; i++) { var w = i / fade; tmp[i] = tmp[i] * w + tmp[len + i] * (1 - w); }  // loop seam
    for (i = 0; i < len; i++) {
      var tt = i / sr;
      d[i] = tmp[i] * 0.35 * (0.7 + 0.3 * Math.sin(2 * Math.PI * 1.5 * tt) * Math.sin(2 * Math.PI * 0.5 * tt + 1));
    }
    for (var k = 0; k < 110; k++) {
      var f0 = 320 * Math.pow(5, Math.random()), dur = 0.012 + 22 / f0, n = Math.floor(dur * sr);
      var s0 = Math.floor(Math.random() * len), amp = rnd(0.12, 0.45) * Math.min(1.4, 600 / f0 + 0.5), ph = 0;
      for (j = 0; j < n; j++) {
        var u = j / n, f = f0 * (1 + 0.55 * u);
        ph += 2 * Math.PI * f / sr;
        d[(s0 + j) % len] += Math.sin(ph) * amp * Math.exp(-u * 5) * Math.min(1, j / (sr * 0.001));
      }
    }
    var pk = 0; for (i = 0; i < len; i++) pk = Math.max(pk, Math.abs(d[i]));
    var g = 0.8 / (pk || 1); for (i = 0; i < len; i++) d[i] *= g;
    return b;
  }

  // ---------------------------------------------------------------- engine
  function Audio() {
    this.ctx = null; this.enabled = true; this.music = true;
    this.key = new Key(null);
    this.padChord = null; this.pad = null; this.mus = null; this.fl = null;
    this.nv = 0; this.nm = 0; this.clock = null; this.dead = false; this.paused = false;
    this.lastDrip = 0; this.tokens = 4; this.tokT = 0; this.lastDripI = -1; this.last = {};
  }
  var A = Audio.prototype;

  A.init = function () {
    if (this.dead) return;
    if (this.ctx) { this.resume(); return; }
    var AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
    var ctx = null;
    try {
      try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { ctx = new AC(); }
      this._build(ctx);
      this.ctx = ctx;
      if (ctx.state === 'suspended' && ctx.resume) { var pr = ctx.resume(); if (pr && pr.catch) pr.catch(function () { }); }
    } catch (e) {
      this.dead = true; this.ctx = null;   // never retry on every tap (contexts are limited)
      try { if (ctx && ctx.close) ctx.close(); } catch (e2) { }
      throw e;                             // caught and logged by the guard below
    }
  };

  A._build = function (ctx) {
    function gain(v, to) { var n = ctx.createGain(); n.gain.value = v; if (to) n.connect(to); return n; }
    function comp(th, knee, ratio, att, rel) {
      var c = ctx.createDynamicsCompressor();
      c.threshold.value = th; c.knee.value = knee; c.ratio.value = ratio; c.attack.value = att; c.release.value = rel; return c;
    }
    function slots(list, to) {
      return list.map(function (p) {
        if (ctx.createStereoPanner) { var s = ctx.createStereoPanner(); s.pan.value = p; s.connect(to); return s; }
        return gain(1, to);
      });
    }
    // master: gentle glue compression -> fast limiter -> soft clipper (hard ceiling ~0.93)
    this.master = gain(this.enabled ? MASTER : 0);
    var glue = comp(-16, 10, 2.5, 0.006, 0.25), lim = comp(-4, 0, 20, 0.001, 0.12);
    var clip = ctx.createWaveShaper(); clip.curve = softClipCurve(); clip.oversample = 'none';
    this.master.connect(glue); glue.connect(lim); lim.connect(clip); clip.connect(ctx.destination);
    // reverb
    this.verbIn = gain(1);
    var vlp = ctx.createBiquadFilter(); vlp.type = 'lowpass'; vlp.frequency.value = 5200;
    var cv = ctx.createConvolver(); cv.buffer = makeIR(ctx, 2.1);
    this.verbIn.connect(vlp); vlp.connect(cv); cv.connect(gain(0.8, this.master));
    this.sendLo = gain(0.16, this.verbIn); this.sendHi = gain(0.42, this.verbIn);
    // effects bus + fixed stereo slots
    this.sfxBus = gain(1, this.master);
    this.slots = slots(SLOTS, this.sfxBus);
    // music: pad + notes -> musicBus -> duck -> master (+ reverb)
    this.musicBus = gain(this.music ? MUSIC : 0);
    this.duck = gain(1, this.master); this.musicBus.connect(this.duck);
    this.duck.connect(gain(0.55, this.verbIn));
    this.padBus = gain(0.5, this.musicBus);
    this.notesBus = gain(1, this.musicBus);
    this.mslots = slots(MSLOTS, this.notesBus);
    // ping-pong echo on the melody only
    this.echoIn = gain(0.3); this.notesBus.connect(this.echoIn);
    var dl = this.dl = ctx.createDelay(2), dr = this.dr = ctx.createDelay(2);
    dl.delayTime.value = 0.6; dr.delayTime.value = 0.6;
    var elp = ctx.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 2400;
    var fb = gain(0.36);
    this.echoIn.connect(dl); dl.connect(elp); elp.connect(dr); dr.connect(fb); fb.connect(dl);
    var lr = slots([-0.75, 0.75], this.musicBus); elp.connect(lr[0]); dr.connect(lr[1]);
    // buffers and wave shapes
    this.noise = makeNoise(ctx);
    this.water = makeWater(ctx);
    var real = new Float32Array(7), imag = new Float32Array([0, 1, 0.42, 0.2, 0.11, 0.06, 0.03]);
    this.padWave = ctx.createPeriodicWave(real, imag);
  };

  A.ok = function () { return !!(this.ctx && this.enabled && this.ctx.state === 'running'); };

  A.setEnabled = function (on) {
    this.enabled = !!on;
    if (this.master) this.master.gain.setTargetAtTime(this.enabled ? MASTER : 0, this.ctx.currentTime, 0.05);
    if (!this.enabled) this.flow(0);
    this._sync(2);
  };

  A.setMusic = function (on) {
    this.music = !!on;
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.music ? MUSIC : 0, this.ctx.currentTime, 0.3);
    this._sync(3);
  };

  A.suspend = function () {
    this.paused = true; this._clockSync();
    if (this.ctx && this.ctx.state === 'running') { var p = this.ctx.suspend(); if (p && p.catch) p.catch(function () { }); }
  };
  A.resume = function () {
    this.paused = false;
    if (this.ctx && this.ctx.state === 'suspended') { var p = this.ctx.resume(); if (p && p.catch) p.catch(function () { }); }
    this._clockSync();
  };

  // live counts, for debugging and tests
  A.stats = function () { return { sfx: this.nv, music: this.nm, pad: !!this.pad, flow: !!this.fl, clock: !!this.clock }; };

  // ---------------------------------------------------------------- voice helpers
  A._out = function (pan, wet) {
    var s = this.slots[nearest(SLOTS, P(pan))];
    return wet === 2 ? [s, this.sendHi] : wet ? [s, this.sendLo] : s;
  };

  A._count = function (node, m, extra) {
    var self = this;
    if (m) this.nm++; else this.nv++;
    node.onended = function () {
      if (m) self.nm--; else self.nv--;
      for (var i = 0; i < extra.length; i++) { try { extra[i].disconnect(); } catch (e) { } }
    };
  };

  // Oscillator voice: linear attack a, exponential decay d, optional pitch glide to f2 over gl.
  A._tone = function (dest, type, f, t, a, d, vol, f2, gl, m) {
    if (m ? this.nm >= MUS_CAP : this.nv >= SFX_CAP) return null;
    var ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    if (typeof type === 'string') o.type = type; else o.setPeriodicWave(type);
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + (gl || d));
    g.gain.value = 0;   // silent until the envelope starts (a source can start a sample early)
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(Math.max(vol, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    o.connect(g); conn(g, dest);
    o.start(t); o.stop(t + a + d + 0.02);
    this._count(o, m, [g]);
    return o;
  };

  // Two-operator FM bell: bright strike that mellows as the modulation index decays.
  A._fm = function (dest, f, t, a, d, vol, ratio, index, m) {
    if (m ? this.nm >= MUS_CAP : this.nv >= SFX_CAP) return null;
    var ctx = this.ctx, c = ctx.createOscillator(), mo = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
    c.frequency.setValueAtTime(f, t); mo.frequency.setValueAtTime(f * ratio, t);
    mg.gain.setValueAtTime(f * index, t); mg.gain.exponentialRampToValueAtTime(f * index * 0.04 + 0.5, t + a + d * 0.45);
    g.gain.value = 0; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(Math.max(vol, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    mo.connect(mg); mg.connect(c.frequency); c.connect(g); conn(g, dest);
    c.start(t); mo.start(t); c.stop(t + a + d + 0.02); mo.stop(t + a + d + 0.02);
    this._count(c, m, [g, mg]);
    return c;
  };

  // Filtered noise burst.
  A._noise = function (dest, t, a, d, vol, ftype, f0, f1, q, rate) {
    if (this.nv >= SFX_CAP) return null;
    var ctx = this.ctx, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate || 1;
    fl.type = ftype; fl.Q.value = q || 0.7;
    fl.frequency.setValueAtTime(f0, t); if (f1 && f1 !== f0) fl.frequency.exponentialRampToValueAtTime(f1, t + a + d);
    g.gain.value = 0; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(Math.max(vol, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    s.connect(fl); fl.connect(g); conn(g, dest);
    s.start(t, Math.random() * 1.5); s.stop(t + a + d + 0.02);
    this._count(s, false, [g, fl]);
    return s;
  };

  A._limit = function (name, gap) {
    var t = this.ctx.currentTime;
    if (t - (this.last[name] === undefined ? -1 : this.last[name]) < gap) return false;
    this.last[name] = t; return true;
  };

  A._duck = function (depth, holdFor) {
    if (!this.duck) return;
    var t = this.ctx.currentTime, p = this.duck.gain;
    hold(p, t); p.setTargetAtTime(depth, t, 0.04); p.setTargetAtTime(1, t + holdFor, 0.7);
  };

  // ---------------------------------------------------------------- effects
  A.whoosh = function (dir) {
    if (!this.ok()) return;
    dir = num(dir, 1) < 0 ? -1 : 1;
    var ctx = this.ctx, t = ctx.currentTime + 0.005, k = this.key;
    // airy sweep that travels across the stereo field in the turn direction
    var pn = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (pn.pan) { pn.pan.setValueAtTime(-0.6 * dir, t); pn.pan.linearRampToValueAtTime(0.6 * dir, t + 0.38); }
    pn.connect(this.sfxBus); pn.connect(this.sendHi);
    var s = this._noise(pn, t, 0.14, 0.3, 0.2, 'bandpass', dir > 0 ? 350 : 2400, dir > 0 ? 2400 : 350, 0.9);
    if (s) { var done = s.onended; s.onended = function () { done(); try { pn.disconnect(); } catch (e) { } }; }
    // a breathy tonal edge on a note of the world's key
    var f = k.note(k.t5, k.base * 2);
    this._noise(pn, t + 0.02, 0.12, 0.24, 0.09, 'bandpass', f * (dir > 0 ? 0.84 : 1.19), f, 14);
    // weight: a soft low thump
    var w = this._out(0, 0);
    this._tone(w, 'sine', 130, t, 0.012, 0.28, 0.2, 62, 0.22);
    this._tone(w, 'triangle', 196, t, 0.008, 0.12, 0.04, 98, 0.1);
  };

  A.drip = function (speed, pan, fluid) {
    if (!this.ok() || this.nv > SFX_SOFT) return;
    var t = this.ctx.currentTime;
    // leaky bucket: ~12 drips/s sustained, bursts of 4, never closer than 35 ms
    this.tokens = Math.min(4, this.tokens + Math.max(0, t - this.tokT) * 12); this.tokT = t;
    if (this.tokens < 1 || t - this.lastDrip < 0.035) return;
    this.tokens -= 1; this.lastDrip = t;
    fluid = fluid === 1 || fluid === 2 ? fluid : 0;
    var s = clamp(num(speed, 0) * 8, 0, 1), arr = this.key.drips[fluid], n = arr.length, i = (Math.random() * n) | 0;
    if (i === this.lastDripI) i = (i + 1 + ((Math.random() * (n - 1)) | 0)) % n;
    this.lastDripI = i;
    var f = arr[i] * rnd(0.993, 1.007), out = this._out(pan, 1), v;
    t += 0.004;
    if (fluid === 0) {        // water: quick downward "plip" + a tiny rising bubble ring
      v = 0.035 + 0.085 * s;
      this._tone(out, 'sine', f * 1.45, t, 0.002, 0.075, v, f * 0.78, 0.04);
      this._tone(out, 'sine', f * 2.2, t + 0.012, 0.001, 0.035, v * 0.3, f * 2.9, 0.035);
    } else if (fluid === 1) { // oil: rounder, lower, softer
      v = 0.03 + 0.055 * s;
      this._tone(out, 'sine', f * 1.3, t, 0.007, 0.14, v, f * 0.8, 0.08);
      this._tone(out, 'sine', f * 1.9, t + 0.025, 0.005, 0.05, v * 0.16, f * 2.2, 0.05);
    } else {                  // lava: deep gloop, a thick blub and a late bubble pop
      v = 0.07 + 0.08 * s;
      this._tone(out, 'sine', f * 1.35, t, 0.01, 0.26, v, f * 0.68, 0.17);
      this._noise(out, t, 0.008, 0.11, v * 0.55, 'lowpass', 420, 150, 1.5, 0.5);
      this._tone(out, 'sine', f * 3.1, t + 0.07, 0.003, 0.05, v * 0.22, f * 4.3, 0.05);
    }
  };

  A.fillTick = function (step, fluid, pan) {
    if (!this.ok()) return;
    var k = this.key, t = this.ctx.currentTime + 0.004, st = clamp(Math.round(num(step, 0)), 0, 12), out = this._out(pan, 1);
    fluid = fluid === 1 || fluid === 2 ? fluid : 0;
    var f = k.note(st, k.base * (fluid === 0 ? 2 : 1)), v = 0.055 + st * 0.004;
    if (fluid === 0) {
      this._tone(out, 'sine', f, t, 0.003, 0.32, v);
      this._tone(out, 'sine', f * 2, t, 0.002, 0.12, v * 0.3);
      this._tone(out, 'sine', f * 3, t, 0.001, 0.05, v * 0.12);
    } else if (fluid === 1) {
      this._tone(out, 'sine', f, t, 0.006, 0.4, v * 1.05);
      this._tone(out, 'triangle', f * 2, t, 0.005, 0.14, v * 0.18);
    } else {
      this._tone(out, 'sine', f, t, 0.006, 0.42, v * 1.1);
      this._tone(out, 'sine', f * 0.5, t, 0.01, 0.3, v * 0.6);
      this._tone(out, 'sine', f * 4, t, 0.001, 0.04, v * 0.1);
    }
  };

  A.seal = function (pan) {
    if (!this.ok()) return;
    var k = this.key, t = this.ctx.currentTime + 0.01, p = P(pan), i;
    this._duck(0.5, 1.0);
    for (i = 0; i < 4; i++) {
      var f = k.note(k.chordDeg(i), k.base * 2);
      this._fm(this._out(p + (i - 1.5) * 0.18, 2), f, t + i * 0.045, 0.003, 1.5 - i * 0.12, 0.1, 3.01, 0.9);
      this._tone(this._out(p, 1), 'sine', f, t + i * 0.045, 0.004, 0.9, 0.035);
    }
    // shimmer: an airy haze and two late sparkles
    this._noise(this._out(p, 2), t, 0.08, 0.8, 0.028, 'highpass', 5000, 9000, 0.7);
    this._tone(this._out(p - 0.5, 2), 'sine', k.note(k.n + k.t5, k.base * 2), t + 0.22, 0.002, 0.3, 0.025);
    this._tone(this._out(p + 0.5, 2), 'sine', k.note(k.n * 2, k.base * 2), t + 0.3, 0.002, 0.35, 0.022);
  };

  A.sizzle = function (pan) {
    if (!this.ok() || this.nv > SFX_SOFT || !this._limit('sizzle', 0.11)) return;
    var t = this.ctx.currentTime + 0.004, out = this._out(pan, 1);
    this._noise(out, t, 0.03, 0.4, 0.026, 'highpass', 3200, 6200, 0.6, rnd(0.9, 1.2));
    this._noise(out, t, 0.015, 0.22, 0.018, 'bandpass', 4800, 2600, 2);
    if (Math.random() < 0.6) this._tone(out, 'sine', rnd(2500, 4000), t + rnd(0.02, 0.12), 0.001, 0.02, 0.014, rnd(4000, 5200), 0.02);
  };

  A.crackle = function (pan) {
    if (!this.ok() || this.nv > SFX_SOFT || !this._limit('crackle', 0.07)) return;
    var t = this.ctx.currentTime + 0.004, out = this._out(pan, 1), n = 2 + ((Math.random() * 3) | 0);
    for (var i = 0; i < n; i++) this._noise(out, t + Math.random() * 0.11, 0.0008, rnd(0.006, 0.03), rnd(0.05, 0.12), 'bandpass', rnd(1200, 4200), 0, 1.6, rnd(0.8, 1.3));
    if (Math.random() < 0.3) this._tone(out, 'sine', rnd(260, 360), t + 0.02, 0.001, 0.025, 0.05, 110, 0.025);
  };

  A.thud = function (pan) {
    if (!this.ok() || !this._limit('thud', 0.05)) return;
    var t = this.ctx.currentTime + 0.004, out = this._out(pan, 1);
    this._tone(out, 'sine', 150, t, 0.002, 0.3, 0.24, 52, 0.2);
    this._tone(out, 'triangle', 220, t, 0.001, 0.07, 0.07, 150, 0.06);
    this._noise(out, t, 0.002, 0.12, 0.1, 'lowpass', 600, 180, 1);
  };

  A.click = function () {
    if (!this.ok() || !this._limit('click', 0.03)) return;
    var t = this.ctx.currentTime + 0.003, out = this._out(0, 0);
    this._tone(out, 'sine', 1700, t, 0.001, 0.045, 0.065, 1150, 0.03);
    this._tone(out, 'triangle', 3400, t, 0.0005, 0.012, 0.012);
  };

  A.win = function () {
    if (!this.ok()) return;
    var k = this.key, t = this.ctx.currentTime + 0.08, i, b = k.base * 2;
    this._duck(0.35, 2.4);
    // short-short-short-long rising phrase, then a ringing chord over a warm low note
    var times = [0, 0.1, 0.2, 0.36];
    for (i = 0; i < 4; i++) {
      var f = k.note(k.chordDeg(i + 1), b);
      this._fm(this._out(-0.45 + i * 0.3, 2), f, t + times[i], 0.003, 0.9, 0.1, 2.0, 0.7);
      this._tone(this._out(0, 0), 'triangle', f, t + times[i], 0.003, 0.3, 0.03);
    }
    for (i = 0; i < 3; i++) this._fm(this._out((i - 1) * 0.5, 2), k.note(k.chordDeg(i + 3), b), t + 0.55 + i * 0.02, 0.006, 2.2, 0.075, 3.01, 0.7);
    this._tone(this._out(0, 1), 'sine', k.note(k.n, k.bass), t + 0.55, 0.05, 1.6, 0.1);
    this._noise(this._out(0, 2), t + 0.5, 0.25, 1.2, 0.03, 'highpass', 6000, 10000, 0.7);
  };

  A.star = function (i) {
    if (!this.ok()) return;
    i = clamp(Math.round(num(i, 0)), 0, 2);
    var k = this.key, t = this.ctx.currentTime + 0.005, f = k.note(k.chordDeg(i + 3), k.base * 2), p = (i - 1) * 0.45;
    this._fm(this._out(p, 2), f, t, 0.002, 1.3 + i * 0.3, 0.12, 3.5, 1.0);
    this._tone(this._out(p, 1), 'sine', f * 2, t + 0.04, 0.002, 0.4, 0.03);
    if (i === 2) {
      this._noise(this._out(0, 2), t, 0.05, 0.9, 0.03, 'highpass', 6500, 11000, 0.7);
      for (var j = 0; j < 3; j++) this._tone(this._out(rnd(-0.8, 0.8), 2), 'sine', k.note(k.chordDeg(j + 6), k.base * 2), t + 0.12 + j * 0.06, 0.002, 0.3, 0.02);
    }
  };

  A.fail = function () {
    if (!this.ok()) return;
    var k = this.key, t = this.ctx.currentTime + 0.02, out = this._out(0, 2);
    this._duck(0.55, 1.4);
    // two soft falling tones with a little sigh of air: gentle, never harsh
    var f1 = k.note(k.t5, k.base), f2 = k.note(0, k.base);
    this._tone(out, 'sine', f1, t, 0.04, 0.55, 0.075, f1 * 0.95, 0.5);
    this._tone(out, 'triangle', f1 * 2, t, 0.04, 0.25, 0.012);
    this._tone(out, 'sine', f2, t + 0.3, 0.05, 1.0, 0.08, f2 * 0.97, 0.9);
    this._tone(out, 'sine', f2 * 0.5, t + 0.3, 0.08, 0.9, 0.05);
    this._noise(out, t, 0.15, 0.5, 0.025, 'lowpass', 1200, 400, 0.7);
  };

  // ---- new effects
  A.undo = function () {
    if (!this.ok() || !this._limit('undo', 0.05)) return;
    var k = this.key, t = this.ctx.currentTime + 0.004, out = this._out(0, 1), f = k.note(k.t5, k.base * 2);
    this._noise(out, t, 0.09, 0.05, 0.05, 'bandpass', 2200, 700, 1.2);   // reversed-feel swell
    this._tone(out, 'sine', f, t + 0.02, 0.008, 0.16, 0.06, k.note(0, k.base * 2), 0.11);
  };

  A.unlock = function () {
    if (!this.ok()) return;
    var k = this.key, t = this.ctx.currentTime + 0.02, i, steps = Math.min(10, k.n * 2);
    this._duck(0.35, 2.4);
    this._noise(this._out(0, 2), t, 0.5, 0.7, 0.035, 'highpass', 2500, 9000, 0.7);
    for (i = 0; i <= steps; i++) this._tone(this._out(-0.7 + 1.4 * i / steps, 2), 'sine', k.note(i, k.base * 2), t + i * 0.045, 0.002, 0.35, 0.03 + i * 0.002);
    var tc = t + steps * 0.045 + 0.06;
    for (i = 0; i < 3; i++) this._fm(this._out((i - 1) * 0.55, 2), k.note(k.chordDeg(i + 3), k.base * 2), tc + i * 0.03, 0.004, 2.0, 0.085, 3.01, 0.8);
    this._tone(this._out(0, 1), 'sine', k.bass, tc, 0.2, 1.6, 0.11);
  };

  A.streak = function () {
    if (!this.ok()) return;
    var k = this.key, t = this.ctx.currentTime + 0.01, b = k.base * 2;
    var degs = [k.t3, k.t5, k.n, k.n + k.t5];
    for (var i = 0; i < 4; i++) {
      var f = k.note(degs[i], b), out = this._out(-0.3 + i * 0.2, 2);
      if (i < 3) { this._tone(out, 'sine', f, t + i * 0.085, 0.002, 0.25, 0.07); this._tone(out, 'sine', f * 4, t + i * 0.085, 0.001, 0.05, 0.015); }
      else this._fm(out, f, t + 0.28, 0.003, 1.4, 0.1, 3.5, 1.1);
    }
  };

  A.gateOpen = function (pan) {
    if (!this.ok() || !this._limit('gate', 0.08)) return;
    var k = this.key, t = this.ctx.currentTime + 0.004, out = this._out(pan, 1);
    this._tone(out, 'triangle', 85, t, 0.02, 0.3, 0.1, 150, 0.26);
    this._noise(out, t, 0.06, 0.24, 0.05, 'lowpass', 300, 1400, 1.2);
    this._tone(out, 'sine', 2100, t + 0.27, 0.0008, 0.02, 0.03);
    this._fm(this._out(pan, 2), k.note(k.t5, k.base * 2), t + 0.28, 0.003, 0.8, 0.045, 3.01, 0.6);
  };

  A.iceMelt = function (pan) {
    if (!this.ok() || !this._limit('ice', 0.1)) return;
    var k = this.key, t = this.ctx.currentTime + 0.004, p = P(pan), out = this._out(p, 2), arr = k.range(1400, 3000);
    for (var i = 0; i < 4; i++) {
      var f = arr[Math.max(0, arr.length - 1 - i * 2 - ((Math.random() * 2) | 0))];
      this._tone(this._out(p + rnd(-0.3, 0.3), 2), 'sine', f, t + i * rnd(0.04, 0.08), 0.001, rnd(0.07, 0.14), rnd(0.025, 0.04), f * 0.94, 0.06);
    }
    this._noise(out, t, 0.12, 0.45, 0.025, 'lowpass', 900, 300, 0.7);
    this._fm(out, k.note(0, k.base * 4), t, 0.004, 0.9, 0.03, 2.76, 0.5);
  };

  // salt crumbling into water: a soft fizz with a few grainy ticks
  A.dissolve = function (pan) {
    if (!this.ok() || !this._limit('salt', 0.09)) return;
    var t = this.ctx.currentTime + 0.004, p = P(pan), out = this._out(p, 1);
    this._noise(out, t, 0.02, 0.5, 0.03, 'bandpass', 2400, 1200, 1.2, rnd(0.9, 1.1));
    for (var i = 0; i < 5; i++) this._noise(this._out(p + rnd(-0.3, 0.3), 1), t + rnd(0, 0.3), 0.002, 0.03, 0.02, 'highpass', 5000, 7000, 0.8);
    this._tone(out, 'triangle', rnd(700, 900), t, 0.005, 0.25, 0.018, rnd(420, 520), 0.15);
  };

  // ---------------------------------------------------------------- continuous pour / slosh
  // flow(amount 0..1, pan, [fluid]): call every frame. Cheap when nothing changes.
  A.flow = function (amount, pan, fluid) {
    if (!this.ctx) return;
    var a = clamp(num(amount, 0), 0, 1), F = this.fl, t = this.ctx.currentTime;
    if (!this.ok()) a = 0;
    if (!F) { if (a < 0.01) return; F = this._flowOn(t); }
    F.seen = t;
    if (a < 0.005) { if (!F.idle) F.idle = t; } else F.idle = 0;
    var p = P(pan), fl = fluid === 1 || fluid === 2 ? fluid : 0;
    if (Math.abs(a - F.amt) < 0.015 && Math.abs(p - F.pan) < 0.06 && fl === F.fluid && t - F.tu < 0.25) return;
    var up = a > F.amt;
    F.amt = a; F.pan = p; F.fluid = fl; F.tu = t;
    var tone = fl === 2 ? 0.35 : fl === 1 ? 0.6 : 1;
    F.g.gain.setTargetAtTime(a < 0.005 ? 0 : Math.pow(a, 0.7) * 0.2, t, up ? 0.06 : 0.2);
    F.lp.frequency.setTargetAtTime((380 + 3600 * a * a) * tone, t, 0.1);
    F.src.playbackRate.setTargetAtTime((0.8 + 0.4 * a) * (fl === 2 ? 0.55 : fl === 1 ? 0.75 : 1), t, 0.3);
    F.rg.gain.setTargetAtTime(a * a * 0.045 * tone, t, 0.12);
    if (F.pn.pan) F.pn.pan.setTargetAtTime(p * 0.8, t, 0.15);
  };

  A._flowOn = function (t) {
    var ctx = this.ctx, F = { amt: 0, pan: 0, fluid: 0, tu: -1, idle: 0, seen: t };
    F.pn = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    F.pn.connect(this.sfxBus); F.pn.connect(this.sendLo);
    F.g = ctx.createGain(); F.g.gain.value = 0;
    F.lp = ctx.createBiquadFilter(); F.lp.type = 'lowpass'; F.lp.frequency.value = 400; F.lp.Q.value = 0.8;
    F.src = ctx.createBufferSource(); F.src.buffer = this.water; F.src.loop = true;
    F.src.connect(F.lp); F.lp.connect(F.g); F.g.connect(F.pn);
    // broadband rush that only appears when a lot is moving
    F.rs = ctx.createBufferSource(); F.rs.buffer = this.noise; F.rs.loop = true;
    F.bp = ctx.createBiquadFilter(); F.bp.type = 'bandpass'; F.bp.frequency.value = 1300; F.bp.Q.value = 0.6;
    F.rg = ctx.createGain(); F.rg.gain.value = 0;
    F.rs.connect(F.bp); F.bp.connect(F.rg); F.rg.connect(F.pn);
    F.src.start(t, Math.random() * 1.9); F.rs.start(t, Math.random() * 1.9);
    this.fl = F; this._clockSync();
    return F;
  };

  A._flowOff = function () {
    var F = this.fl; if (!F) return; this.fl = null;
    var t = this.ctx.currentTime;
    F.src.onended = function () { [F.src, F.rs, F.lp, F.bp, F.g, F.rg, F.pn].forEach(function (n) { try { n.disconnect(); } catch (e) { } }); };
    try { F.g.gain.setTargetAtTime(0, t, 0.05); F.rg.gain.setTargetAtTime(0, t, 0.05); F.src.stop(t + 0.3); F.rs.stop(t + 0.3); } catch (e) { }
  };

  // Run by the clock: fades the bed if the game stops calling flow(), frees it when idle.
  A._flowWatch = function (t) {
    var F = this.fl; if (!F) return;
    if (t - F.seen > 0.4 && F.amt > 0) { this.flow(0, F.pan, F.fluid); F.seen = t - 0.41; }
    if ((F.idle && t - F.idle > 2) || t - F.seen > 2.5 || !this.ok()) this._flowOff();
  };

  // ---------------------------------------------------------------- generative score
  A.startPad = function (chord) {
    if (!chord || !chord.length) return;
    if (chord === this.padChord && (this.pad || !this.ctx || !this.music || !this.enabled)) return; // fast path: called on every tap
    var key = new Key(chord);
    if (this.padChord && key.id === this.key.id) { this.padChord = chord; this._sync(4); return; }
    this.padChord = chord; this.key = key;
    if (!this.ctx) return;
    if (this.pad) this._padOff(3.5);   // crossfade: the old pad fades out while the new one fades in
    this._sync(4, true);
  };

  A.stopPad = function () {
    this.padChord = null;
    if (this.ctx) { this._padOff(1.8); this.mus = null; this._clockSync(); }
  };

  // Bring the score in line with padChord / music / enabled.
  A._sync = function (fadeIn, change) {
    if (!this.ctx) return;
    var want = !!(this.padChord && this.music && this.enabled);
    if (want && !this.pad) this._padOn(fadeIn || 3, change);
    else if (!want && this.pad) { this._padOff(1.5); this.mus = null; }
    this._clockSync();
  };

  A._padOn = function (fade, change) {
    var ctx = this.ctx, k = this.key, s = k.style, t = ctx.currentTime + 0.02, self = this;
    var pad = { out: ctx.createGain(), lp: ctx.createBiquadFilter(), tones: [], oscs: [] };
    pad.out.gain.value = 0; pad.out.gain.setValueAtTime(0, t); pad.out.gain.linearRampToValueAtTime(1, t + fade);
    pad.lp.type = 'lowpass'; pad.lp.frequency.value = s.cut; pad.lp.Q.value = 0.6;
    pad.lp.connect(pad.out); pad.out.connect(this.padBus);
    k.pad.slice(0, 4).forEach(function (f, i) {
      var g = ctx.createGain(), lvl = (i === 0 ? 0.06 : 0.042) * s.pv, os = [];
      g.gain.value = lvl; g.connect(pad.lp);
      [-1, 1].forEach(function (sg) {
        var o = ctx.createOscillator();
        o.setPeriodicWave(self.padWave); o.frequency.value = f; o.detune.value = sg * (4 + i * 1.5) + rnd(-1, 1);
        o.connect(g); o.start(t); os.push(o); pad.oscs.push(o);
      });
      pad.tones.push({ g: g, lvl: lvl, base: f, os: os });
    });
    this.pad = pad;
    var dur = 60 / s.bpm / 2;   // eighth notes
    this.mus = { key: k, step: 0, next: t + (change ? 1.6 : 0.4), dur: dur, motif: null, phrase: [], deg: k.n, pan: 0, inten: 0.6, phase: rnd(0, 6) };
    this.dl.delayTime.setTargetAtTime(dur * 3, t, 0.3); this.dr.delayTime.setTargetAtTime(dur * 3, t, 0.3);
    this.echoIn.gain.setTargetAtTime(s.echo, t, 0.5);
  };

  A._padOff = function (fade) {
    var p = this.pad; if (!p) return; this.pad = null;
    var t = this.ctx.currentTime;
    hold(p.out.gain, t); p.out.gain.setTargetAtTime(0, t, fade / 4);
    p.oscs[0].onended = function () { try { p.out.disconnect(); p.lp.disconnect(); p.tones.forEach(function (x) { x.g.disconnect(); }); } catch (e) { } };
    p.oscs.forEach(function (o) { try { o.stop(t + fade + 0.3); } catch (e) { } });
  };

  A._clockSync = function () {
    var need = !!(this.ctx && !this.paused && (this.mus || this.fl));
    if (need && !this.clock) { var self = this; this.clock = root.setInterval(function () { self._tick(); }, TICK); }
    else if (!need && this.clock) { root.clearInterval(this.clock); this.clock = null; }
  };

  A._tick = function () {
    try {
      var ctx = this.ctx; if (!ctx) return;
      var now = ctx.currentTime, m = this.mus;
      if (this.fl) this._flowWatch(now);
      if (m && ctx.state === 'running') {
        if (m.next < now - 0.2) m.next = now + 0.05;   // timer fell behind (throttled): skip, don't burst
        var guard = 0;
        while (m.next < now + LOOK && guard++ < 16) { this._step(m, m.next); m.next += m.dur; }
      }
      if (!this.mus && !this.fl) this._clockSync();
    } catch (e) { if (warned++ < 5 && root.console) root.console.warn('audio tick: ' + e.message); }
  };

  A._step = function (m, t) {
    var k = m.key, s = k.style, pos = m.step % 8, bar = (m.step / 8) | 0;
    m.step++;
    if (!(this.music && this.enabled)) return;
    if (pos === 0) this._bar(m, bar, t);
    var d = m.phrase[pos];
    if (d !== null && d !== undefined) {
      var v = 0.05 * (pos % 2 ? 0.72 : 1) * rnd(0.8, 1.1) * (0.8 + 0.3 * m.inten);
      this._mnote(k.note(d, k.mel), t + rnd(0, 0.014), v, m.pan, s.voice);
      m.pan = clamp(m.pan + rnd(-0.35, 0.35), -0.75, 0.75);
      // now and then a soft lower answer a third below
      if (pos % 2 === 0 && Math.random() < 0.1) this._mnote(k.note(d - 2, k.mel), t + m.dur * 0.5, v * 0.6, -m.pan, s.voice);
    }
    if (pos === 5 && Math.random() < s.spark * m.inten) {
      this._mnote(k.note(k.n + ((Math.random() * k.n) | 0), k.mel), t + rnd(0, 0.05), 0.022, Math.random() < 0.5 ? -0.8 : 0.8, 'bell');
    }
  };

  A._bar = function (m, bar, t) {
    var k = m.key, s = k.style, r = Math.random();
    m.inten = 0.55 + 0.45 * Math.sin(t * 2 * Math.PI / 52 + m.phase);   // slow breathing over about a minute
    if (s.pulse && bar % s.every === 0) this._pulse(k, s.pulse, t);
    if (bar % 2 === 1) this._evolve(t);
    if (bar % 8 === 7 || r < 0.16 * (1.3 - m.inten)) { m.phrase = []; return; }   // rests let it breathe
    if (m.motif && r < 0.68) {
      m.phrase = this._vary(m.motif, k);
      if (Math.random() < 0.25) m.motif = m.phrase;       // the theme drifts slowly
    } else m.phrase = m.motif = this._motif(m, k, s);
  };

  A._motif = function (m, k, s) {
    var p = [], d = m.deg, dens = s.dens * (0.6 + 0.6 * m.inten), steps = [-2, -1, -1, 0, 1, 1, 2], top = k.n * 2;
    var anchors = [0, k.t3, k.t5, k.n, k.n + k.t3, k.n + k.t5, top];
    for (var i = 0; i < 8; i++) {
      var w = i === 0 ? 1.4 : i % 2 ? 0.5 : 1;
      if (Math.random() < dens * w) {
        d += steps[(Math.random() * steps.length) | 0];
        if (d > k.n * 1.6 && Math.random() < 0.5) d--;   // gravitate to the middle
        if (d < k.n * 0.4 && Math.random() < 0.5) d++;
        d = clamp(d, 0, top);
        if (i === 0) d = anchors[nearest(anchors, d)];   // phrases start on chord tones
        p.push(d);
      } else p.push(null);
    }
    m.deg = d;
    return p;
  };

  A._vary = function (motif, k) {
    var p = motif.slice(), idx = [], i, r = Math.random();
    for (i = 0; i < 8; i++) if (p[i] !== null && p[i] !== undefined) idx.push(i);
    if (!idx.length) return p;
    if (r < 0.2) { var sh = Math.random() < 0.5 ? -1 : 1; for (i = 0; i < idx.length; i++) p[idx[i]] = clamp(p[idx[i]] + sh, 0, k.n * 2); }
    else if (r < 0.75) { i = idx[(Math.random() * idx.length) | 0]; p[i] = clamp(p[i] + (Math.random() < 0.5 ? -1 : 1), 0, k.n * 2); }
    else if (r < 0.88 && idx.length > 1) p[idx[(Math.random() * idx.length) | 0]] = null;
    return p;
  };

  A._mnote = function (f, t, vol, pan, kind) {
    if (this.nm >= MUS_CAP - 1) return;
    var out = this.mslots[nearest(MSLOTS, pan)];
    switch (kind) {
      case 'bell': this._fm(out, f, t, 0.003, 2.6, vol * 0.9, 3.5, 1.0, true); break;
      case 'pluck': this._tone(out, 'triangle', f, t, 0.004, 1.3, vol, 0, 0, true); this._tone(out, 'sine', f * 2, t, 0.002, 0.3, vol * 0.3, 0, 0, true); break;
      case 'mallet': this._tone(out, 'sine', f, t, 0.002, 0.95, vol * 1.1, 0, 0, true); this._tone(out, 'sine', f * 4, t, 0.001, 0.1, vol * 0.22, 0, 0, true); break;
      default: this._tone(out, 'sine', f, t, 0.025, 1.9, vol * 1.1, 0, 0, true); this._tone(out, 'triangle', f * 2, t, 0.03, 0.7, vol * 0.16, 0, 0, true);
    }
  };

  A._pulse = function (k, type, t) {
    var f = k.bass, out = this.padBus;
    if (type === 'beat') {        // soft heartbeat
      this._tone(out, 'sine', f, t, 0.008, 0.32, 0.12, 0, 0, true);
      this._tone(out, 'sine', f * 2, t, 0.005, 0.1, 0.03, 0, 0, true);
      this._tone(out, 'sine', f, t + 0.28, 0.008, 0.3, 0.07, 0, 0, true);
    } else if (type === 'deep') { // slow swell
      this._tone(out, 'sine', f, t, 0.6, 2.2, 0.1, 0, 0, true);
      this._tone(out, 'triangle', f * 2, t, 0.6, 1.2, 0.02, 0, 0, true);
    } else {
      this._tone(out, 'sine', f, t, 0.012, 0.75, 0.09, 0, 0, true);
      this._tone(out, 'sine', f * 3, t, 0.004, 0.1, 0.014, 0, 0, true);
    }
  };

  // Every couple of bars one pad voice glides to a neighbouring scale tone (or home), its level
  // swells or sinks, and the filter wanders: the pad never sits still, at no extra node cost.
  A._evolve = function (t) {
    var p = this.pad; if (!p || p.tones.length < 2) return;
    var k = this.key, s = k.style, v = p.tones[1 + ((Math.random() * (p.tones.length - 1)) | 0)], target = v.base;
    if (Math.random() < 0.55) {
      var s0 = semis(v.base, k.root), c = [];
      for (var o = -1; o <= 3; o++) for (var i = 0; i < k.n; i++) { var x = k.scale[i] + 12 * o; if (Math.abs(x - s0) <= 3 && Math.abs(x - s0) > 0.5) c.push(x); }
      if (c.length) target = k.root * Math.pow(2, c[(Math.random() * c.length) | 0] / 12);
    }
    v.os.forEach(function (os) { os.frequency.setTargetAtTime(target, t, 1.6); });
    v.g.gain.setTargetAtTime(v.lvl * rnd(0.55, 1.2), t, 2.5);
    p.lp.frequency.setTargetAtTime(s.cut * rnd(0.65, 1.55), t, 3.5);
  };

  // Every public method is guarded: audio must never break the game loop.
  ['init', 'setEnabled', 'setMusic', 'whoosh', 'drip', 'fillTick', 'seal', 'sizzle', 'crackle', 'thud', 'click', 'win', 'star', 'fail',
    'undo', 'unlock', 'streak', 'gateOpen', 'iceMelt', 'flow', 'startPad', 'stopPad', 'suspend', 'resume'].forEach(function (name) {
      var fn = A[name];
      A[name] = function () {
        try { return fn.apply(this, arguments); }
        catch (e) { if (warned++ < 5 && root.console) root.console.warn('audio.' + name + ': ' + (e && e.message)); }
      };
    });

  LG.Audio = Audio;
})(window);
