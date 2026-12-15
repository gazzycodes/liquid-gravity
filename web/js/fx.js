/* Liquid Gravity - small CPU particle system for sparks, steam, embers and sparkles.
 * Kinds: 0 soft dot, 1 streak, 2 smoke, 3 ring, 4 star sparkle. Positions are world tiles.
 */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  var MAX = 1800;

  function FX() {
    this.n = 0;
    var f = function () { return new Float32Array(MAX); };
    this.x = f(); this.y = f(); this.vx = f(); this.vy = f(); this.life = f(); this.max = f();
    this.size = f(); this.grow = f(); this.r = f(); this.g = f(); this.b = f(); this.a = f();
    this.grav = f(); this.drag = f(); this.kind = new Uint8Array(MAX);
    this.buf = new Float32Array(MAX * 8);
    this.count = 0;
  }

  FX.prototype.spawn = function (o) {
    var i;
    if (this.n >= MAX) { i = (Math.random() * MAX) | 0; } else i = this.n++;
    this.x[i] = o.x; this.y[i] = o.y; this.vx[i] = o.vx || 0; this.vy[i] = o.vy || 0;
    this.life[i] = this.max[i] = o.life || 1; this.size[i] = o.size || 0.1; this.grow[i] = o.grow || 0;
    var c = o.color || [1, 1, 1];
    this.r[i] = c[0]; this.g[i] = c[1]; this.b[i] = c[2]; this.a[i] = o.alpha === undefined ? 1 : o.alpha;
    this.grav[i] = o.grav || 0; this.drag[i] = o.drag === undefined ? 1.5 : o.drag; this.kind[i] = o.kind || 0;
  };

  FX.prototype.clear = function () { this.n = 0; this.count = 0; };

  // gx, gy: world gravity direction (unit) for falling bits
  FX.prototype.update = function (dt, gx, gy) {
    for (var i = this.n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.kill(i); continue; }
      var g = this.grav[i];
      this.vx[i] += gx * g * dt; this.vy[i] += gy * g * dt;
      var dr = Math.exp(-this.drag[i] * dt);
      this.vx[i] *= dr; this.vy[i] *= dr;
      this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt;
      this.size[i] += this.grow[i] * dt;
    }
  };

  FX.prototype.kill = function (i) {
    var l = --this.n; if (i === l) return;
    var arrs = ['x', 'y', 'vx', 'vy', 'life', 'max', 'size', 'grow', 'r', 'g', 'b', 'a', 'grav', 'drag', 'kind'];
    for (var k = 0; k < arrs.length; k++) this[arrs[k]][i] = this[arrs[k]][l];
  };

  FX.prototype.fill = function (viewAngle) {
    var b = this.buf, n = this.n;
    for (var i = 0; i < n; i++) {
      var o = i * 8, t = this.life[i] / this.max[i];
      var fade = t < 0.3 ? t / 0.3 : (t > 0.9 ? (1 - t) / 0.1 : 1);
      var k = this.kind[i];
      var ang = k === 1 ? -(Math.atan2(this.vy[i], this.vx[i]) + viewAngle) : 0;
      b[o] = this.x[i]; b[o + 1] = this.y[i]; b[o + 2] = Math.max(0.001, this.size[i]); b[o + 3] = ang;
      b[o + 4] = this.r[i]; b[o + 5] = this.g[i]; b[o + 6] = this.b[i];
      b[o + 7] = k * 2 + Math.min(1.99, Math.max(0, this.a[i] * fade));
    }
    this.count = n;
    return n;
  };

  LG.FX = FX;
})(window);
