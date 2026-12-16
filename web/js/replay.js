/* Liquid Gravity - the last few seconds of a level, kept as small frames.
 * A 3-star win offers a slow-motion replay of the final pour, and the replay can be shared
 * as an animated GIF (made here, with a palette picked from the clip itself).
 */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  var FPS = 15, KEEP = 60, W = 240;

  function Recorder() { this.frames = []; this.spare = []; this.t = 0; this.on = false; this.w = 0; this.h = 0; }
  Recorder.prototype.reset = function (on) {
    this.spare = this.spare.concat(this.frames); this.frames = []; this.t = 0; this.on = !!on;
  };
  // called right after the frame is drawn, while the WebGL picture can still be read
  // box: the square around the board, in the GL canvas's pixels ({x, y, s})
  Recorder.prototype.capture = function (dt, gl, hud, box) {
    if (!this.on) return;
    this.t += dt; if (this.t < 1 / FPS) return; this.t = 0;
    var w = W, h = W;
    if (w !== this.w || h !== this.h) { this.w = w; this.h = h; this.frames = []; this.spare = []; }
    var c = this.frames.length >= KEEP ? this.frames.shift() : this.spare.pop();
    if (!c) { c = document.createElement('canvas'); c.width = w; c.height = h; }
    var x = c.getContext('2d'), kx = hud.width / gl.width, ky = hud.height / gl.height;
    try {
      x.drawImage(gl, box.x, box.y, box.s, box.s, 0, 0, w, h);
      x.drawImage(hud, box.x * kx, box.y * ky, box.s * kx, box.s * ky, 0, 0, w, h);
      this.frames.push(c);
    } catch (e) { this.on = false; }
  };
  Recorder.prototype.take = function () { var f = this.frames; this.frames = []; this.on = false; return f; };

  // ---------- GIF ----------
  function Bytes() { this.a = new Uint8Array(1 << 16); this.n = 0; }
  Bytes.prototype.grow = function (k) { if (this.n + k <= this.a.length) return; var b = new Uint8Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; };
  Bytes.prototype.byte = function (v) { this.grow(1); this.a[this.n++] = v & 255; };
  Bytes.prototype.u16 = function (v) { this.byte(v); this.byte(v >> 8); };
  Bytes.prototype.str = function (s) { for (var i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); };

  function palette(datas) {
    var hist = new Uint32Array(32768), i, d;
    for (d = 0; d < datas.length; d += 2) {
      var px = datas[d];
      for (i = 0; i < px.length; i += 12) hist[((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3)]++;
    }
    var keys = []; for (i = 0; i < 32768; i++) if (hist[i]) keys.push(i);
    keys.sort(function (a, b) { return hist[b] - hist[a]; });
    var pal = [], min = 3;
    while (pal.length < 256 && min >= 0) {
      for (i = 0; i < keys.length && pal.length < 256; i++) {
        var k = keys[i]; if (k < 0) continue;
        var r = k >> 10, g = (k >> 5) & 31, b = k & 31, ok = true;
        for (var j = 0; j < pal.length && ok; j++) { var p = pal[j], dr = p[0] - r, dg = p[1] - g, db = p[2] - b; if (dr * dr + dg * dg + db * db < min * min) ok = false; }
        if (ok) { pal.push([r, g, b]); keys[i] = -1; }
      }
      min--;
    }
    while (pal.length < 256) pal.push([0, 0, 0]);
    var lut = new Uint8Array(32768);
    for (i = 0; i < 32768; i++) {
      var R = i >> 10, G = (i >> 5) & 31, B = i & 31, best = 0, bd = 1e9;
      for (j = 0; j < 256; j++) { var q = pal[j], e = (q[0] - R) * (q[0] - R) * 3 + (q[1] - G) * (q[1] - G) * 4 + (q[2] - B) * (q[2] - B) * 2; if (e < bd) { bd = e; best = j; } }
      lut[i] = best;
    }
    return { pal: pal, lut: lut };
  }

  var tabCode = new Int32Array(1 << 20), tabGen = new Int32Array(1 << 20), gen = 1;
  function lzw(out, idx) {
    var MIN = 8, clear = 256, eoi = 257, size = 9, next = 258, buf = 0, bits = 0, sub = new Uint8Array(255), sn = 0;
    function flushSub() { if (sn) { out.byte(sn); out.grow(sn); out.a.set(sub.subarray(0, sn), out.n); out.n += sn; sn = 0; } }
    function emit(code) {
      buf |= code << bits; bits += size;
      while (bits >= 8) { sub[sn++] = buf & 255; buf >>>= 8; bits -= 8; if (sn === 255) flushSub(); }
    }
    out.byte(MIN);
    gen++; emit(clear);
    var prefix = idx[0];
    for (var i = 1; i < idx.length; i++) {
      var k = idx[i], key = (prefix << 8) | k;
      if (tabGen[key] === gen) { prefix = tabCode[key]; continue; }
      emit(prefix);
      if (next === 4096) { emit(clear); gen++; next = 258; size = 9; }
      else { if (next >= (1 << size)) size++; tabGen[key] = gen; tabCode[key] = next++; }
      prefix = k;
    }
    emit(prefix); emit(eoi);
    if (bits > 0) { sub[sn++] = buf & 255; if (sn === 255) flushSub(); }
    flushSub(); out.byte(0);
  }

  // frames: canvases of one size. delay: hundredths of a second per frame. Calls done(Uint8Array).
  function makeGif(frames, delay, done, progress) {
    var w = frames[0].width, h = frames[0].height, datas = frames.map(function (c) { return c.getContext('2d').getImageData(0, 0, w, h).data; });
    var P = palette(datas), out = new Bytes(), idx = new Uint8Array(w * h), f = 0;
    out.str('GIF89a'); out.u16(w); out.u16(h); out.byte(0xF7); out.byte(0); out.byte(0);
    P.pal.forEach(function (p) { out.byte(p[0] << 3 | 4); out.byte(p[1] << 3 | 4); out.byte(p[2] << 3 | 4); });
    out.byte(0x21); out.byte(0xFF); out.byte(11); out.str('NETSCAPE2.0'); out.byte(3); out.byte(1); out.u16(0); out.byte(0);
    (function chunk() {
      var t0 = Date.now();
      while (f < datas.length && Date.now() - t0 < 30) {
        var px = datas[f];
        for (var i = 0, j = 0; j < idx.length; i += 4, j++) idx[j] = P.lut[((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3)];
        var d = f === datas.length - 1 ? 120 : delay;
        out.byte(0x21); out.byte(0xF9); out.byte(4); out.byte(4); out.u16(d); out.byte(0); out.byte(0);
        out.byte(0x2C); out.u16(0); out.u16(0); out.u16(w); out.u16(h); out.byte(0);
        lzw(out, idx); f++;
      }
      if (progress) progress(f / datas.length);
      if (f < datas.length) { setTimeout(chunk, 0); return; }
      out.byte(0x3B); done(out.a.slice(0, out.n));
    })();
  }

  function toBase64(bytes) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }

  // ---------- the replay card ----------
  function Replay(game) {
    this.game = game; this.frames = null; this.timer = null; this.gif = null;
    var self = this;
    document.getElementById('btn-replay-close').onclick = function () { game.audio.click(); self.close(); };
    document.getElementById('btn-replay-share').onclick = function () { game.audio.click(); self.share(); };
    document.getElementById('btn-res-replayclip').onclick = function () { game.audio.click(); self.open(); };
  }
  Replay.prototype.offer = function (frames, caption) {
    this.frames = frames && frames.length >= 12 ? frames : null; this.gif = null; this.caption = caption;
    document.getElementById('btn-res-replayclip').classList.toggle('show', !!this.frames);
  };
  Replay.prototype.open = function () {
    if (!this.frames) return;
    var cv = document.getElementById('replay-canvas'), fr = this.frames, k = 0, hold = 0, self = this;
    cv.width = fr[0].width; cv.height = fr[0].height;
    var ctx = cv.getContext('2d');
    document.getElementById('replay-caption').textContent = this.caption || '';
    document.getElementById('overlay-replay').classList.add('show');
    clearInterval(this.timer);
    // half speed: each captured frame shows twice as long as it was recorded
    this.timer = setInterval(function () {
      if (hold > 0) { hold--; return; }
      ctx.drawImage(fr[k], 0, 0);
      k++; if (k >= fr.length) { k = 0; hold = 8; }
    }, 2000 / FPS);
    document.getElementById('btn-replay-share').textContent = 'Share clip';
  };
  Replay.prototype.close = function () {
    clearInterval(this.timer); this.timer = null;
    var o = document.getElementById('overlay-replay'); if (!o.classList.contains('show')) return false;
    o.classList.remove('show'); return true;
  };
  Replay.prototype.share = function () {
    var self = this, btn = document.getElementById('btn-replay-share'), g = this.game;
    if (!this.frames || this.busy) return;
    var send = function (bytes) {
      var text = self.caption + '\nLiquid Gravity';
      try {
        if (root.AndroidBridge && root.AndroidBridge.shareFile) { root.AndroidBridge.shareFile(toBase64(bytes), 'image/gif', 'liquid-gravity.gif', text); return; }
        var file = typeof File === 'function' ? new File([bytes], 'liquid-gravity.gif', { type: 'image/gif' }) : null;
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], text: text }); return; }
        var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' })); a.download = 'liquid-gravity.gif';
        document.body.appendChild(a); a.click(); a.remove(); g.toast('Clip saved', 1600);
      } catch (e) { g.toast('Could not share the clip', 2000); }
    };
    if (this.gif) { send(this.gif); return; }
    this.busy = true; btn.textContent = 'Making clip…';
    makeGif(this.frames, Math.round(200 / FPS), function (bytes) {
      self.busy = false; self.gif = bytes; btn.textContent = 'Share clip'; send(bytes);
    }, function (p) { btn.textContent = 'Making clip ' + Math.round(p * 100) + '%'; });
  };

  LG.Recorder = Recorder; LG.Replay = Replay; LG.makeGif = makeGif;
})(window);
