/* Liquid Gravity - procedural sound. Every sound is synthesised, no sample files. */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  var PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

  function Audio() {
    this.ctx = null; this.enabled = true; this.music = true;
    this.lastDrip = 0; this.dripBudget = 0;
  }

  Audio.prototype.init = function () {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    var AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
    var ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = ctx.createGain(); this.master.gain.value = this.enabled ? 0.8 : 0;
    var comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(ctx.destination);
    // reverb from a generated impulse
    var len = ctx.sampleRate * 2.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var c = 0; c < 2; c++) { var d = ir.getChannelData(c); for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir;
    this.verbIn = ctx.createGain(); this.verbIn.gain.value = 0.35;
    this.verbIn.connect(this.verb); this.verb.connect(this.master);
    // noise buffer
    var nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), nd = nb.getChannelData(0);
    for (i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noise = nb;
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = this.music ? 0.22 : 0;
    this.musicBus.connect(this.master); this.musicBus.connect(this.verbIn);
  };

  Audio.prototype.setEnabled = function (on) {
    this.enabled = on; if (this.master) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05);
  };
  Audio.prototype.setMusic = function (on) {
    this.music = on; if (this.musicBus) this.musicBus.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.3);
  };

  Audio.prototype.out = function (pan, wet) {
    var ctx = this.ctx, g = ctx.createGain();
    var p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan || 0)); g.connect(p); p.connect(this.master); if (wet) p.connect(this.verbIn); }
    else { g.connect(this.master); if (wet) g.connect(this.verbIn); }
    return g;
  };

  Audio.prototype.tone = function (freq, t0, dur, type, vol, pan, wet, glideTo) {
    var ctx = this.ctx, o = ctx.createOscillator(), g = this.out(pan, wet);
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur * 0.6);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); o.start(t0); o.stop(t0 + dur + 0.05);
  };

  Audio.prototype.bell = function (freq, t0, vol, pan) {
    this.tone(freq, t0, 1.4, 'sine', vol, pan, true);
    this.tone(freq * 2.01, t0, 0.6, 'sine', vol * 0.35, pan, true);
    this.tone(freq * 3.98, t0, 0.25, 'triangle', vol * 0.12, pan, true);
  };

  Audio.prototype.noiseBurst = function (t0, dur, f0, f1, q, vol, pan, type) {
    var ctx = this.ctx, s = ctx.createBufferSource(); s.buffer = this.noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    var f = ctx.createBiquadFilter(); f.type = type || 'bandpass'; f.Q.value = q || 1;
    f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    var g = this.out(pan, true);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.05);
  };

  Audio.prototype.ok = function () { return this.ctx && this.enabled && this.ctx.state === 'running'; };

  Audio.prototype.whoosh = function (dir) {
    if (!this.ok()) return; var t = this.ctx.currentTime;
    this.noiseBurst(t, 0.42, dir > 0 ? 260 : 1400, dir > 0 ? 1600 : 240, 1.4, 0.32, dir * 0.6);
    this.tone(dir > 0 ? 70 : 90, t, 0.35, 'sine', 0.25, 0, false, dir > 0 ? 50 : 60);
  };

  Audio.prototype.drip = function (speed, pan, fluid) {
    if (!this.ok()) return; var t = this.ctx.currentTime;
    if (t - this.lastDrip < 0.045) return; this.lastDrip = t;
    var note = PENTA[(Math.random() * 7) | 0] + (fluid === 2 ? -12 : fluid === 1 ? -5 : 0);
    var f = 620 * Math.pow(2, note / 12);
    var v = Math.min(0.16, 0.05 + speed * 0.9);
    this.tone(f * 1.6, t, 0.12, 'sine', v, pan, true, f * 0.7);
  };

  Audio.prototype.fillTick = function (step, fluid, pan) {
    if (!this.ok()) return; var t = this.ctx.currentTime;
    var f = 392 * Math.pow(2, PENTA[Math.min(PENTA.length - 1, step)] / 12);
    this.tone(f, t, 0.35, 'triangle', 0.09, pan, true);
    this.tone(f * 2, t, 0.2, 'sine', 0.05, pan, true);
  };

  Audio.prototype.seal = function (pan) {
    if (!this.ok()) return; var t = this.ctx.currentTime, base = 523.25;
    [0, 4, 7, 12].forEach(function (n, i) { this.bell(base * Math.pow(2, n / 12), t + i * 0.07, 0.14, pan); }, this);
    this.noiseBurst(t, 0.6, 3000, 9000, 0.7, 0.05, pan, 'highpass');
  };

  Audio.prototype.sizzle = function (pan) {
    if (!this.ok()) return; var t = this.ctx.currentTime;
    if (t - (this.lastSizzle || 0) < 0.08) return; this.lastSizzle = t;
    this.noiseBurst(t, 0.35, 5000, 2500, 0.6, 0.12, pan, 'highpass');
  };

  Audio.prototype.crackle = function (pan) {
    if (!this.ok()) return; var t = this.ctx.currentTime;
    if (t - (this.lastCrackle || 0) < 0.06) return; this.lastCrackle = t;
    for (var i = 0; i < 3; i++) this.noiseBurst(t + Math.random() * 0.08, 0.04, 1800, 900, 2, 0.1, pan, 'bandpass');
  };

  Audio.prototype.thud = function (pan) {
    if (!this.ok()) return; var t = this.ctx.currentTime;
    this.tone(110, t, 0.25, 'sine', 0.22, pan, false, 55);
    this.noiseBurst(t, 0.15, 400, 150, 1, 0.12, pan, 'lowpass');
  };

  Audio.prototype.click = function () {
    if (!this.ok()) return; var t = this.ctx.currentTime;
    this.tone(1200, t, 0.05, 'sine', 0.06, 0, false, 800);
  };

  Audio.prototype.win = function () {
    if (!this.ok()) return; var t = this.ctx.currentTime, base = 392;
    [0, 4, 7, 11, 14, 19].forEach(function (n, i) { this.bell(base * Math.pow(2, n / 12), t + 0.1 + i * 0.09, 0.12, (i - 2.5) * 0.25); }, this);
  };

  Audio.prototype.star = function (i) {
    if (!this.ok()) return; var t = this.ctx.currentTime;
    this.bell(659.25 * Math.pow(2, [0, 4, 7][i] / 12), t, 0.16, (i - 1) * 0.4);
  };

  Audio.prototype.fail = function () {
    if (!this.ok()) return; var t = this.ctx.currentTime;
    this.tone(220, t, 0.5, 'triangle', 0.12, 0, true, 160);
    this.tone(165, t + 0.18, 0.7, 'triangle', 0.1, 0, true, 110);
  };

  // Soft evolving pad, one chord per chapter theme
  Audio.prototype.startPad = function (chord) {
    if (!this.ctx) return;
    if (this.padChord === chord) return;
    this.stopPad();
    this.padChord = chord;
    var ctx = this.ctx, t = ctx.currentTime, voices = [];
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.7;
    var lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; var lg = ctx.createGain(); lg.gain.value = 500;
    lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    var g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 3);
    lp.connect(g); g.connect(this.musicBus);
    chord.forEach(function (f, i) {
      [-6, 6].forEach(function (cents) {
        var o = ctx.createOscillator(); o.type = i === 0 ? 'sine' : 'triangle';
        o.frequency.value = f; o.detune.value = cents + (Math.random() - 0.5) * 4;
        var vg = ctx.createGain(); vg.gain.value = 0.12 / chord.length;
        o.connect(vg); vg.connect(lp); o.start(); voices.push(o);
      });
    });
    this.pad = { voices: voices, gain: g, lfo: lfo };
  };

  Audio.prototype.stopPad = function () {
    if (!this.pad) return; var p = this.pad, t = this.ctx.currentTime;
    p.gain.gain.cancelScheduledValues(t); p.gain.gain.setTargetAtTime(0.0001, t, 0.6);
    setTimeout(function () { p.voices.forEach(function (o) { try { o.stop(); } catch (e) { } }); try { p.lfo.stop(); } catch (e) { } }, 3000);
    this.pad = null; this.padChord = null;
  };

  Audio.prototype.suspend = function () { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); };
  Audio.prototype.resume = function () { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); };

  LG.Audio = Audio;
})(window);
