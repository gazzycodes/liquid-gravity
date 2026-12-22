/* Liquid Gravity - particle fluid simulation.
 * Double density relaxation (Clavet et al. 2005) with several fluids,
 * signed-distance-field walls on a fine grid, and fluid reactions.
 * Units: 1 = one level tile. y points down. One substep = 1 time unit.
 * Runs in the browser (window.LG.Sim) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  var FL = { WATER: 0, OIL: 1, LAVA: 2 };
  var FLUID_NAMES = ['water', 'oil', 'lava'];
  // Fine grid materials
  var M = { EMPTY: 0, WALL: 1, WOOD: 2, GLASS: 3, STONE: 4, DRAIN: 5, SALT: 6, ICE: 7, FILLED: 8, GATE: 12 }; // FILLED + fluid id, GATE + cup index
  var S = 4; // fine cells per tile

  var FP = [
    // gravity scale, mass, viscosity sigma, beta, wall friction, cohesion
    { g: 1.0, m: 1.0, sigma: 0.02, beta: 0.12, fr: 0.02 },   // water
    { g: 0.62, m: 0.75, sigma: 0.05, beta: 0.2, fr: 0.12 },  // oil
    { g: 1.0, m: 1.5, sigma: 0.55, beta: 0.6, fr: 0.35 }     // lava
  ];

  var CFG = {
    h: 0.34,           // interaction radius
    spacing: 0.135,    // spawn lattice spacing
    k: 0.012,          // stiffness
    kNear: 0.028,      // near stiffness
    gravity: 0.0026,   // per substep^2
    maxV: 0.11,        // per substep
    radius: 0.07,      // collision radius vs walls
    substeps: 2,
    interfacial: 0.0035, // extra push between different fluids
    reactQ: 0.62,
    tension: 0.3       // fraction of the stiffness used to pull particles together
  };

  function rng(seed) {
    var s = seed >>> 0 || 1;
    return function () {
      s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  // ---------- Euclidean distance transform (Felzenszwalb) ----------
  var INF = 1e20;
  function edt1d(f, n, d, v, z) {
    var k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (var q = 1; q < n; q++) {
      var s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      var dq = q - v[k];
      d[q] = dq * dq + f[v[k]];
    }
  }
  function edt2d(grid, w, h) { // grid: 0 = feature (distance 0), INF elsewhere. returns squared dist
    var n = Math.max(w, h);
    var f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    var x, y;
    for (x = 0; x < w; x++) {
      for (y = 0; y < h; y++) f[y] = grid[y * w + x];
      edt1d(f, h, d, v, z);
      for (y = 0; y < h; y++) grid[y * w + x] = d[y];
    }
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) f[x] = grid[y * w + x];
      edt1d(f, w, d, v, z);
      for (x = 0; x < w; x++) grid[y * w + x] = d[x];
    }
    return grid;
  }

  // ---------- Level parsing ----------
  // Map chars: '#' wall, '.' empty, 'w' wood, 'g' glass, 'D' drain,
  // 'W' water, 'O' oil, 'L' lava (sources, empty space with fluid),
  // '1'..'4' cup interior for cup index, 'S' stone, 'I' ice (lava melts it into water), 'X' salt (water dissolves it),
  // 'A'..'D' gate that opens when cup 1..4 is filled.
  function parseLevel(def) {
    var rows = def.map;
    var H = rows.length, W = rows[0].length;
    var tiles = [];
    for (var y = 0; y < H; y++) {
      if (rows[y].length !== W) throw new Error('Level ' + def.name + ' row ' + y + ' width ' + rows[y].length + ' != ' + W);
      for (var x = 0; x < W; x++) tiles.push(rows[y][x]);
    }
    return { W: W, H: H, tiles: tiles };
  }

  function Sim(def, opts) {
    opts = opts || {};
    this.def = def;
    this.cfg = Object.assign({}, CFG, opts.cfg || {});
    var L = parseLevel(def);
    this.W = L.W; this.H = L.H; this.tiles = L.tiles;
    this.FW = this.W * S; this.FH = this.H * S;
    this.mat = new Uint8Array(this.FW * this.FH);
    this.sdf = new Float32Array(this.FW * this.FH);
    this.heat = new Float32Array(this.W * this.H);
    this.burning = new Float32Array(this.W * this.H); // >0 while burning (countdown)
    this.cupOf = new Int8Array(this.W * this.H).fill(-1);
    this.rand = rng(opts.seed || 1234567);
    this.events = [];
    this.time = 0;
    this.angle = 0;          // current gravity angle (screen rotation)
    this.lost = 0;
    var cap = opts.capacity || 4000;
    this.cap = cap;
    this.x = new Float32Array(cap); this.y = new Float32Array(cap);
    this.px = new Float32Array(cap); this.py = new Float32Array(cap);
    this.vx = new Float32Array(cap); this.vy = new Float32Array(cap);
    this.t = new Uint8Array(cap);
    this.rho = new Float32Array(cap);
    this.react = new Uint8Array(cap);
    this.n = 0;
    this.maxNb = 48;
    this.nb = new Int32Array(cap * this.maxNb);
    this.nbc = new Uint8Array(cap);
    var h = this.cfg.h;
    this.gw = Math.ceil(this.W / h) + 2; this.gh = Math.ceil(this.H / h) + 2;
    this.cellStart = new Int32Array(this.gw * this.gh + 1);
    this.cellIdx = new Int32Array(cap);
    this.pcell = new Int32Array(cap);
    this.cups = [];
    this.buildFromTiles();
    this.computeRho0();
    this.spawnSources();
    this.rebuildSDF();
  }

  Sim.FL = FL; Sim.M = M; Sim.S = S; Sim.FP = FP; Sim.CFG = CFG; Sim.FLUID_NAMES = FLUID_NAMES;

  Sim.prototype.setFine = function (tx, ty, m) {
    for (var j = 0; j < S; j++) for (var i = 0; i < S; i++)
      this.mat[(ty * S + j) * this.FW + tx * S + i] = m;
  };

  Sim.prototype.buildFromTiles = function () {
    var cupsSeen = {};
    for (var ty = 0; ty < this.H; ty++) for (var tx = 0; tx < this.W; tx++) {
      var c = this.tiles[ty * this.W + tx];
      var m = M.EMPTY;
      if (c === '#') m = M.WALL; else if (c === 'w') m = M.WOOD; else if (c === 'g') m = M.GLASS;
      else if (c === 'S') m = M.STONE; else if (c === 'D') m = M.DRAIN; else if (c === 'I') m = M.ICE; else if (c === 'X') m = M.SALT;
      else if (c >= 'A' && c <= 'D') m = M.GATE + (c.charCodeAt(0) - 65);
      if (c >= '1' && c <= '4') {
        var ci = c.charCodeAt(0) - 49;
        this.cupOf[ty * this.W + tx] = ci;
        if (!cupsSeen[ci]) cupsSeen[ci] = { id: ci, tiles: [] };
        cupsSeen[ci].tiles.push([tx, ty]);
      }
      this.setFine(tx, ty, m);
    }
    var specs = this.def.cups || [];
    for (var k in cupsSeen) {
      var cup = cupsSeen[k];
      var spec = specs[cup.id] || {};
      var minx = 1e9, miny = 1e9, maxx = -1, maxy = -1;
      cup.tiles.forEach(function (p) { minx = Math.min(minx, p[0]); miny = Math.min(miny, p[1]); maxx = Math.max(maxx, p[0]); maxy = Math.max(maxy, p[1]); });
      this.cups[cup.id] = {
        id: cup.id, tiles: cup.tiles,
        fluid: spec.fluid === undefined ? -1 : (typeof spec.fluid === 'number' ? spec.fluid : FLUID_NAMES.indexOf(spec.fluid)),
        fill: spec.fill || 0.55,
        need: 0, count: 0, sealed: false, sealT: 0,
        cx: (minx + maxx + 1) / 2, cy: (miny + maxy + 1) / 2,
        rect: [minx, miny, maxx + 1, maxy + 1], progress: 0
      };
    }
    this.cups = this.cups.filter(function (c) { return !!c; });
  };

  Sim.prototype.computeRho0 = function () {
    // density of an interior particle of a hex lattice at spawn spacing
    var s = this.cfg.spacing, h = this.cfg.h, rho = 0, rn = 0;
    var rows = Math.ceil(h / (s * 0.866)) + 1, cols = Math.ceil(h / s) + 1;
    for (var j = -rows; j <= rows; j++) for (var i = -cols; i <= cols; i++) {
      if (i === 0 && j === 0) continue;
      var x = i * s + ((j & 1) ? s * 0.5 : 0), y = j * s * 0.866;
      var r = Math.sqrt(x * x + y * y);
      if (r < h) { var q = 1 - r / h; rho += q * q; rn += q * q * q; }
    }
    this.rho0 = rho;
    this.ppt = 1 / (s * s * 0.866); // particles per tile area
    var self = this;
    this.cups.forEach(function (c) { c.need = Math.round(c.tiles.length * self.ppt * c.fill); });
  };

  Sim.prototype.addParticle = function (x, y, type) {
    if (this.n >= this.cap) return -1;
    var i = this.n++;
    this.x[i] = this.px[i] = x; this.y[i] = this.py[i] = y;
    this.vx[i] = this.vy[i] = 0; this.t[i] = type;
    return i;
  };

  Sim.prototype.spawnSources = function () {
    var s = this.cfg.spacing;
    var map = { W: FL.WATER, O: FL.OIL, L: FL.LAVA };
    for (var ty = 0; ty < this.H; ty++) for (var tx = 0; tx < this.W; tx++) {
      var c = this.tiles[ty * this.W + tx];
      if (!(c in map)) continue;
      this.fillTile(tx, ty, map[c]);
    }
    this.initialCounts = this.countTypes();
  };

  // hex lattice clipped to the tile, global alignment so tiles join seamlessly
  Sim.prototype.fillTile = function (tx, ty, type) {
    var s = this.cfg.spacing;
    {
      var y0 = Math.ceil((ty) / (s * 0.866)), y1 = Math.floor((ty + 1 - 1e-4) / (s * 0.866));
      for (var j = y0; j <= y1; j++) {
        var yy = j * s * 0.866; var off = (j & 1) ? s * 0.5 : 0;
        var i0 = Math.ceil((tx - off) / s), i1 = Math.floor((tx + 1 - 1e-4 - off) / s);
        for (var i = i0; i <= i1; i++) {
          var xx = i * s + off;
          this.addParticle(xx + (this.rand() - 0.5) * 0.01, yy + (this.rand() - 0.5) * 0.01, type);
        }
      }
    }
  };

  Sim.prototype.countTypes = function () {
    var c = [0, 0, 0];
    for (var i = 0; i < this.n; i++) c[this.t[i]]++;
    return c;
  };

  Sim.prototype.removeParticle = function (i) {
    var l = --this.n;
    if (i !== l) {
      this.x[i] = this.x[l]; this.y[i] = this.y[l]; this.px[i] = this.px[l]; this.py[i] = this.py[l];
      this.vx[i] = this.vx[l]; this.vy[i] = this.vy[l]; this.t[i] = this.t[l];
    }
  };

  Sim.prototype.isSolidMat = function (m) { return m !== M.EMPTY && m !== M.DRAIN; };

  Sim.prototype.rebuildSDF = function () {
    var FW = this.FW, FH = this.FH, n = FW * FH;
    var out = new Float64Array(n), inn = new Float64Array(n);
    for (var i = 0; i < n; i++) {
      var solid = this.isSolidMat(this.mat[i]);
      out[i] = solid ? 0 : INF;
      inn[i] = solid ? INF : 0;
    }
    edt2d(out, FW, FH); edt2d(inn, FW, FH);
    // cell centers; distance in tiles. subtract half cell to approximate boundary
    for (i = 0; i < n; i++) {
      var d = Math.sqrt(out[i]) - Math.sqrt(inn[i]);
      d = d > 0 ? d - 0.5 : d + 0.5;
      this.sdf[i] = d / S;
    }
    this.sdfDirty = false;
    this.sdfVersion = (this.sdfVersion || 0) + 1;
  };

  // bilinear sample of the sdf at tile coords; outside the grid counts as solid
  Sim.prototype.sampleSDF = function (x, y) {
    var FW = this.FW, FH = this.FH;
    var fx = x * S - 0.5, fy = y * S - 0.5;
    var ix = Math.floor(fx), iy = Math.floor(fy);
    var ax = fx - ix, ay = fy - iy;
    var sdf = this.sdf;
    function at(i, j) {
      if (i < 0 || j < 0 || i >= FW || j >= FH) {
        var ci = i < 0 ? 0 : (i >= FW ? FW - 1 : i), cj = j < 0 ? 0 : (j >= FH ? FH - 1 : j);
        var b = sdf[cj * FW + ci];
        var ex = (i < 0 ? -i : (i >= FW ? i - FW + 1 : 0)), ey = (j < 0 ? -j : (j >= FH ? j - FH + 1 : 0));
        return Math.min(b, 0) - (ex + ey) / S;
      }
      return sdf[j * FW + i];
    }
    var a = at(ix, iy), b = at(ix + 1, iy), c = at(ix, iy + 1), d = at(ix + 1, iy + 1);
    return (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
  };

  Sim.prototype.matAt = function (x, y) {
    var i = Math.floor(x * S), j = Math.floor(y * S);
    if (i < 0 || j < 0 || i >= this.FW || j >= this.FH) return -1; // outside
    return this.mat[j * this.FW + i];
  };

  Sim.prototype.buildGrid = function () {
    var n = this.n, h = this.cfg.h, gw = this.gw, gh = this.gh;
    var cs = this.cellStart; cs.fill(0);
    for (var i = 0; i < n; i++) {
      var cx = Math.floor(this.x[i] / h) + 1, cy = Math.floor(this.y[i] / h) + 1;
      if (cx < 0) cx = 0; if (cy < 0) cy = 0; if (cx >= gw) cx = gw - 1; if (cy >= gh) cy = gh - 1;
      var c = cy * gw + cx; this.pcell[i] = c; cs[c + 1]++;
    }
    for (var k = 0; k < gw * gh; k++) cs[k + 1] += cs[k];
    var fill = this._fill || (this._fill = new Int32Array(this.cellStart.length));
    if (fill.length !== cs.length) fill = this._fill = new Int32Array(cs.length);
    fill.set(cs);
    for (i = 0; i < n; i++) { var c2 = this.pcell[i]; this.cellIdx[fill[c2]++] = i; }
  };

  Sim.prototype.buildNeighbors = function () {
    this.buildGrid();
    var n = this.n, h = this.cfg.h, h2 = h * h, gw = this.gw, gh = this.gh, cs = this.cellStart, idx = this.cellIdx;
    var nb = this.nb, nbc = this.nbc, maxNb = this.maxNb, X = this.x, Y = this.y;
    for (var i = 0; i < n; i++) {
      var c = this.pcell[i], cx = c % gw, cy = (c / gw) | 0, cnt = 0, base = i * maxNb;
      var xi = X[i], yi = Y[i];
      for (var dy = -1; dy <= 1; dy++) {
        var yy = cy + dy; if (yy < 0 || yy >= gh) continue;
        for (var dx = -1; dx <= 1; dx++) {
          var xx = cx + dx; if (xx < 0 || xx >= gw) continue;
          var cc = yy * gw + xx;
          for (var k = cs[cc], e = cs[cc + 1]; k < e; k++) {
            var j = idx[k]; if (j === i) continue;
            var rx = X[j] - xi, ry = Y[j] - yi;
            if (rx * rx + ry * ry < h2 && cnt < maxNb) nb[base + cnt++] = j;
          }
        }
      }
      nbc[i] = cnt;
    }
  };

  Sim.prototype.setAngle = function (a) { this.angle = a; };

  Sim.prototype.step = function () {
    var subs = this.cfg.substeps;
    for (var s = 0; s < subs; s++) this.substep();
    this.time++;
    this.updateCups();
    this.updateBurning();
    if (this.sdfDirty && (this.time - (this._lastSDF || 0) >= 2)) { this.rebuildSDF(); this._lastSDF = this.time; }
  };

  Sim.prototype.substep = function () {
    var cfg = this.cfg, n = this.n, h = cfg.h;
    var X = this.x, Y = this.y, PX = this.px, PY = this.py, VX = this.vx, VY = this.vy, T = this.t;
    var nb = this.nb, nbc = this.nbc, maxNb = this.maxNb;
    // gravity in world frame: screen-down rotated by -angle
    var ca = Math.cos(this.angle), sa = Math.sin(this.angle);
    var gx = sa * cfg.gravity, gy = ca * cfg.gravity;
    var i, j, k, base, cnt;

    this.buildNeighbors();

    // 1. gravity
    for (i = 0; i < n; i++) { var g = FP[T[i]].g; VX[i] += gx * g; VY[i] += gy * g; }

    // 2. viscosity impulses
    for (i = 0; i < n; i++) {
      base = i * maxNb; cnt = nbc[i]; var fi = FP[T[i]];
      for (k = 0; k < cnt; k++) {
        j = nb[base + k]; if (j < i) continue;
        var rx = X[j] - X[i], ry = Y[j] - Y[i];
        var r = Math.sqrt(rx * rx + ry * ry); if (r < 1e-6) continue;
        var q = r / h; if (q >= 1) continue;
        rx /= r; ry /= r;
        var u = (VX[i] - VX[j]) * rx + (VY[i] - VY[j]) * ry;
        if (u > 0) {
          var fj = FP[T[j]];
          var sig = (fi.sigma + fj.sigma) * 0.5, bet = (fi.beta + fj.beta) * 0.5;
          if (T[i] !== T[j]) { sig *= 0.5; bet *= 0.5; }
          var I = (1 - q) * (sig * u + bet * u * u) * 0.5;
          VX[i] -= I * rx; VY[i] -= I * ry; VX[j] += I * rx; VY[j] += I * ry;
        }
      }
    }

    // 3. predict positions
    var maxV = cfg.maxV;
    for (i = 0; i < n; i++) {
      var vx = VX[i], vy = VY[i], sp = vx * vx + vy * vy;
      if (sp > maxV * maxV) { var f = maxV / Math.sqrt(sp); vx *= f; vy *= f; }
      PX[i] = X[i]; PY[i] = Y[i];
      X[i] += vx; Y[i] += vy;
    }

    // 4. double density relaxation
    var k0 = cfg.k, kn = cfg.kNear, rho0 = this.rho0, inter = cfg.interfacial, rq = cfg.reactQ;
    var react = this.react; react.fill(0, 0, n);
    for (i = 0; i < n; i++) {
      base = i * maxNb; cnt = nbc[i];
      var rho = 0, rhon = 0, xi = X[i], yi = Y[i];
      for (k = 0; k < cnt; k++) {
        j = nb[base + k];
        var dx = X[j] - xi, dy = Y[j] - yi, rr = dx * dx + dy * dy;
        if (rr >= h * h) continue;
        var qq = 1 - Math.sqrt(rr) / h;
        rho += qq * qq; rhon += qq * qq * qq;
      }
      this.rho[i] = rho;
      var P = rho > rho0 ? k0 * (rho - rho0) : k0 * cfg.tension * (rho - rho0), Pn = kn * rhon;
      var ti = T[i], mi = FP[ti].m;
      var ddx = 0, ddy = 0;
      for (k = 0; k < cnt; k++) {
        j = nb[base + k];
        var ex = X[j] - xi, ey = Y[j] - yi, r2 = ex * ex + ey * ey;
        if (r2 >= h * h || r2 < 1e-12) continue;
        var rl = Math.sqrt(r2), q1 = 1 - rl / h;
        var D = P * q1 + Pn * q1 * q1;
        var tj = T[j];
        if (tj !== ti) {
          D += inter * q1;
          if (q1 > 1 - rq) {
            if ((ti === FL.WATER && tj === FL.LAVA) || (ti === FL.LAVA && tj === FL.WATER)) { react[i] = 1; react[j] = 1; }
            else if ((ti === FL.OIL && tj === FL.LAVA)) { react[i] = 2; }
            else if (ti === FL.LAVA && tj === FL.OIL) { react[j] = 2; }
          }
        }
        var mj = FP[tj].m, wi = mj / (mi + mj), wj = mi / (mi + mj);
        var px = D * ex / rl, py = D * ey / rl;
        X[j] += px * wj; Y[j] += py * wj;
        ddx -= px * wi; ddy -= py * wi;
      }
      X[i] += ddx; Y[i] += ddy;
    }

    // 5. collisions with sdf walls + drains
    var rad = cfg.radius;
    for (i = 0; i < n; i++) {
      var x = X[i], y = Y[i];
      var d = this.sampleSDF(x, y);
      if (d < rad) {
        var e = 0.04;
        var nx = this.sampleSDF(x + e, y) - this.sampleSDF(x - e, y);
        var ny = this.sampleSDF(x, y + e) - this.sampleSDF(x, y - e);
        var nl = Math.sqrt(nx * nx + ny * ny);
        if (nl > 1e-6) {
          nx /= nl; ny /= nl;
          var push = rad - d;
          X[i] = x + nx * push; Y[i] = y + ny * push;
          // friction on implicit velocity
          var ivx = X[i] - PX[i], ivy = Y[i] - PY[i];
          var vn = ivx * nx + ivy * ny;
          var tvx = ivx - vn * nx, tvy = ivy - vn * ny;
          var fr = FP[T[i]].fr;
          X[i] -= tvx * fr; Y[i] -= tvy * fr;
          // impact event for sound/fx
          var impact = -( (VX[i]) * nx + (VY[i]) * ny);
          if (impact > 0.045 && this.rand() < 0.08) this.events.push({ type: 'splash', x: X[i], y: Y[i], nx: nx, ny: ny, v: impact, fluid: T[i] });
          // lava heats wood and ice; water wears salt away
          if (T[i] === FL.LAVA || T[i] === FL.WATER) {
            var mx = X[i] - nx * (Math.max(d, 0) + rad + 0.12), my = Y[i] - ny * (Math.max(d, 0) + rad + 0.12);
            var hm = this.matAt(mx, my);
            if (T[i] === FL.LAVA ? (hm === M.WOOD || hm === M.ICE) : hm === M.SALT) {
              var tx = Math.floor(mx), ty = Math.floor(my);
              this.heat[ty * this.W + tx] += 1;
            }
          }
        }
      }
    }

    // 6. velocities
    for (i = 0; i < n; i++) { VX[i] = X[i] - PX[i]; VY[i] = Y[i] - PY[i]; }

    // 7. reactions, drains, out of bounds (iterate backwards for swap-remove)
    for (i = n - 1; i >= 0; i--) {
      var m = this.matAt(X[i], Y[i]);
      if (m === -1 || m === M.DRAIN) {
        this.events.push({ type: 'drain', x: X[i], y: Y[i], fluid: T[i] });
        this.removeParticle(i); this.lost++; continue;
      }
      if (react[i] === 1 && T[i] === FL.LAVA) {
        // lava cools into stone where it touched water
        var fx = Math.floor(X[i] * S), fy = Math.floor(Y[i] * S);
        if (fx >= 0 && fy >= 0 && fx < this.FW && fy < this.FH && this.mat[fy * this.FW + fx] === M.EMPTY) {
          this.mat[fy * this.FW + fx] = M.STONE; this.sdfDirty = true;
        }
        this.events.push({ type: 'stone', x: X[i], y: Y[i] });
        this.removeParticle(i); continue;
      }
      if (react[i] === 1 && T[i] === FL.WATER) {
        if (this.rand() < 0.5) { this.events.push({ type: 'steam', x: X[i], y: Y[i] }); this.removeParticle(i); continue; }
      }
      if (react[i] === 2 && T[i] === FL.OIL) {
        if (this.rand() < 0.25) { this.events.push({ type: 'flame', x: X[i], y: Y[i] }); this.removeParticle(i); continue; }
      }
    }
  };

  Sim.prototype.updateBurning = function () {
    var W = this.W, H = this.H, i;
    for (i = 0; i < W * H; i++) {
      if (this.burning[i] > 0) {
        this.burning[i] -= 1;
        var tx = i % W, ty = (i / W) | 0;
        if (this.time % 6 === 0) this.events.push({ type: 'fire', x: tx + 0.5 + (this.rand() - 0.5) * 0.8, y: ty + 0.5 + (this.rand() - 0.5) * 0.8 });
        if (this.burning[i] <= 0) {
          this.setFine(tx, ty, M.EMPTY); this.sdfDirty = true;
          this.tiles[i] = '.';
          this.events.push({ type: 'burnt', x: tx + 0.5, y: ty + 0.5 });
        } else if (this.burning[i] === 30) {
          // spread to neighbouring wood
          var nbs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          for (var q = 0; q < 4; q++) {
            var ax = tx + nbs[q][0], ay = ty + nbs[q][1];
            if (ax < 0 || ay < 0 || ax >= W || ay >= H) continue;
            var a = ay * W + ax;
            if (this.tiles[a] === 'w' && this.burning[a] <= 0) this.heat[a] = 1e9;
          }
        }
      } else if (this.heat[i] > 30 && this.tiles[i] === 'I') {
        var ix = i % W, iy = (i / W) | 0;
        this.setFine(ix, iy, M.EMPTY); this.sdfDirty = true; this.tiles[i] = '.'; this.heat[i] = 0;
        this.fillTile(ix, iy, FL.WATER);
        this.events.push({ type: 'melt', x: ix + 0.5, y: iy + 0.5 });
      } else if (this.heat[i] > 45 && this.tiles[i] === 'X') {
        var sx = i % W, sy = (i / W) | 0;
        this.setFine(sx, sy, M.EMPTY); this.sdfDirty = true; this.tiles[i] = '.'; this.heat[i] = 0;
        this.events.push({ type: 'dissolve', x: sx + 0.5, y: sy + 0.5 });
      } else if (this.heat[i] > 40 && this.tiles[i] === 'w') {
        this.burning[i] = 55; this.heat[i] = 0;
        this.events.push({ type: 'ignite', x: (i % W) + 0.5, y: ((i / W) | 0) + 0.5 });
      }
    }
  };

  Sim.prototype.updateCups = function () {
    var cups = this.cups; if (!cups.length) return;
    var W = this.W, X = this.x, Y = this.y, T = this.t, n = this.n, c, i;
    for (c = 0; c < cups.length; c++) { cups[c].count = 0; cups[c].any = 0; }
    for (i = 0; i < n; i++) {
      var tx = Math.floor(X[i]), ty = Math.floor(Y[i]);
      if (tx < 0 || ty < 0 || tx >= W || ty >= this.H) continue;
      var ci = this.cupOf[ty * W + tx]; if (ci < 0) continue;
      var cup = this.cupsById ? this.cupsById[ci] : this.findCup(ci);
      if (!cup || cup.sealed) continue;
      cup.any++;
      if (cup.fluid < 0 || cup.fluid === T[i]) cup.count++;
    }
    for (c = 0; c < cups.length; c++) {
      cup = cups[c];
      if (cup.sealed) { cup.sealT++; continue; }
      cup.progress = Math.min(1, cup.count / cup.need);
      if (cup.count >= cup.need) this.sealCup(cup);
    }
  };

  Sim.prototype.findCup = function (id) {
    if (!this.cupsById) { this.cupsById = {}; for (var k = 0; k < this.cups.length; k++) this.cupsById[this.cups[k].id] = this.cups[k]; }
    return this.cupsById[id];
  };

  Sim.prototype.sealCup = function (cup) {
    cup.sealed = true; cup.sealT = 0; cup.progress = 1;
    var fluid = cup.fluid;
    if (fluid < 0) { // pick majority fluid inside for colour
      var cnt = [0, 0, 0];
      for (var i = 0; i < this.n; i++) {
        var tx = Math.floor(this.x[i]), ty = Math.floor(this.y[i]);
        if (tx >= 0 && ty >= 0 && tx < this.W && ty < this.H && this.cupOf[ty * this.W + tx] === cup.id) cnt[this.t[i]]++;
      }
      fluid = cnt[0] >= cnt[1] && cnt[0] >= cnt[2] ? 0 : (cnt[1] >= cnt[2] ? 1 : 2);
    }
    cup.sealedFluid = fluid;
    var self = this;
    cup.tiles.forEach(function (p) { self.setFine(p[0], p[1], M.FILLED + fluid); });
    for (i = this.n - 1; i >= 0; i--) {
      tx = Math.floor(this.x[i]); ty = Math.floor(this.y[i]);
      if (tx >= 0 && ty >= 0 && tx < this.W && ty < this.H && this.cupOf[ty * this.W + tx] === cup.id) {
        if (this.rand() < 0.3) this.events.push({ type: 'absorb', x: this.x[i], y: this.y[i], fluid: this.t[i] });
        this.removeParticle(i);
      }
    }
    this.sdfDirty = true;
    this.events.push({ type: 'seal', cup: cup.id, x: cup.cx, y: cup.cy, fluid: fluid });
    var gch = String.fromCharCode(65 + cup.id), opened = 0, gx = 0, gy = 0;
    for (var t = 0; t < this.W * this.H; t++) if (this.tiles[t] === gch) {
      var ax = t % this.W, ay = (t / this.W) | 0;
      this.setFine(ax, ay, M.EMPTY); this.tiles[t] = '.'; opened++; gx += ax + 0.5; gy += ay + 0.5;
      this.events.push({ type: 'gatebit', x: ax + 0.5, y: ay + 0.5, cup: cup.id });
    }
    if (opened) this.events.push({ type: 'gate', cup: cup.id, x: gx / opened, y: gy / opened });
  };

  Sim.prototype.allSealed = function () {
    if (!this.cups.length) return false;
    for (var c = 0; c < this.cups.length; c++) if (!this.cups[c].sealed) return false;
    return true;
  };

  // true when the remaining liquid can no longer fill the open cups
  Sim.prototype.impossible = function () {
    var counts = this.countTypes();
    // ice only turns into water while there is lava left to melt it
    var ice = 0, hot = false;
    for (var q = 0; q < this.W * this.H; q++) if (this.tiles[q] === 'I') { ice++; if (this.heat[q] > 30) hot = true; }
    if (counts[2] > 0 || hot) counts[0] += Math.round(ice * this.ppt);
    var total = counts[0] + counts[1] + counts[2];
    var needT = [0, 0, 0], needAny = 0;
    for (var c = 0; c < this.cups.length; c++) {
      var cup = this.cups[c]; if (cup.sealed) continue;
      if (cup.fluid < 0) needAny += cup.need; else needT[cup.fluid] += cup.need;
    }
    for (var t = 0; t < 3; t++) if (counts[t] < needT[t]) return true;
    return total < needT[0] + needT[1] + needT[2] + needAny;
  };

  // true when some open cup can never get enough of its liquid. Open space is split into areas
  // by walls, glass, stone and sealed cups. Wood, ice and salt start closed and open up when an
  // area touching them holds what can break them (lava for wood and ice, water for salt), or when
  // they are already burning, melting or next to burning wood; opened ice adds its water. Gates and
  // drains count as open. Liquid is assumed able to reach anything in its area, so a "true" here
  // means no run of taps can finish the level from this point.
  Sim.prototype.stranded = function () {
    var FW = this.FW, FH = this.FH, N = FW * FH, mat = this.mat, W = this.W, H = this.H;
    var reg = this._reg && this._reg.length === N ? this._reg : (this._reg = new Int32Array(N));
    var stack = this._regStack && this._regStack.length === N ? this._regStack : (this._regStack = new Int32Array(N));
    reg.fill(-1);
    function open(m) { return !(m === M.WALL || m === M.GLASS || m === M.STONE || m === M.WOOD || m === M.ICE || m === M.SALT || (m >= M.FILLED && m < M.GATE)); }
    var nr = 0, i0, k;
    for (i0 = 0; i0 < N; i0++) {
      if (reg[i0] >= 0 || !open(mat[i0])) continue;
      var sp = 0; stack[sp++] = i0; reg[i0] = nr;
      while (sp) {
        var c = stack[--sp], cx = c % FW, cy = (c / FW) | 0;
        if (cx > 0 && reg[c - 1] < 0 && open(mat[c - 1])) { reg[c - 1] = nr; stack[sp++] = c - 1; }
        if (cx < FW - 1 && reg[c + 1] < 0 && open(mat[c + 1])) { reg[c + 1] = nr; stack[sp++] = c + 1; }
        if (cy > 0 && reg[c - FW] < 0 && open(mat[c - FW])) { reg[c - FW] = nr; stack[sp++] = c - FW; }
        if (cy < FH - 1 && reg[c + FW] < 0 && open(mat[c + FW])) { reg[c + FW] = nr; stack[sp++] = c + FW; }
        // liquid squeezes through a corner gap in freshly made stone, so a diagonal step past stone links areas too
        for (var dg = 0; dg < 4; dg++) {
          var sx = dg & 1 ? 1 : -1, sy = dg & 2 ? 1 : -1, nx = cx + sx, ny = cy + sy;
          if (nx < 0 || ny < 0 || nx >= FW || ny >= FH) continue;
          var dc = ny * FW + nx; if (reg[dc] >= 0 || !open(mat[dc])) continue;
          var ma = mat[cy * FW + nx], mb = mat[ny * FW + cx];
          if (open(ma) || open(mb) || (ma !== M.STONE && mb !== M.STONE)) continue;
          reg[dc] = nr; stack[sp++] = dc;
        }
      }
      nr++;
    }
    // breakable tiles still standing
    var rt = [], rk = [];
    for (var t = 0; t < W * H; t++) {
      var ch = this.tiles[t];
      if (ch === 'w' || ch === 'I' || ch === 'X') { var tm = mat[(((t / W) | 0) * S + 1) * FW + (t % W) * S + 1]; if (tm === M.WOOD || tm === M.ICE || tm === M.SALT) { rt.push(t); rk.push(ch); } }
    }
    var nn = nr + rt.length;
    var par = new Int32Array(nn), have = new Float64Array(nn * 3);
    for (k = 0; k < nn; k++) par[k] = k;
    function find(x) { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; }
    function join(a, b) {
      a = find(a); b = find(b); if (a === b) return;
      par[b] = a; have[a * 3] += have[b * 3]; have[a * 3 + 1] += have[b * 3 + 1]; have[a * 3 + 2] += have[b * 3 + 2];
    }
    // liquid, by the open area it sits in (a particle pushed into a wall counts for a neighbour)
    for (var p = 0; p < this.n; p++) {
      var fx = Math.floor(this.x[p] * S), fy = Math.floor(this.y[p] * S), r = -1;
      for (var d = 0; d < 9 && r < 0; d++) {
        var ax = fx + (d % 3) - 1, ay = fy + ((d / 3) | 0) - 1;
        if (d === 0) { ax = fx; ay = fy; } else if (d === 4) { ax = fx - 1; ay = fy - 1; }
        if (ax >= 0 && ay >= 0 && ax < FW && ay < FH) r = reg[ay * FW + ax];
      }
      if (r >= 0) have[r * 3 + this.t[p]]++;
    }
    // what touches each breakable tile: areas along its edges, and breakable tiles next to it
    var tileNode = {};
    for (k = 0; k < rt.length; k++) tileNode[rt[k]] = nr + k;
    var adjR = [], adjT = [];
    for (k = 0; k < rt.length; k++) {
      var tx = rt[k] % W, ty = (rt[k] / W) | 0, seen = {}, list = [];
      for (var e = 0; e < S; e++) {
        var cells = [[tx * S + e, ty * S - 1], [tx * S + e, ty * S + S], [tx * S - 1, ty * S + e], [tx * S + S, ty * S + e]];
        for (var q = 0; q < 4; q++) {
          var qx = cells[q][0], qy = cells[q][1];
          if (qx < 0 || qy < 0 || qx >= FW || qy >= FH) continue;
          var rr = reg[qy * FW + qx]; if (rr >= 0 && !seen[rr]) { seen[rr] = 1; list.push(rr); }
        }
      }
      adjR.push(list);
      var nb = [], dd = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (q = 0; q < 4; q++) { var bx = tx + dd[q][0], by = ty + dd[q][1]; if (bx < 0 || by < 0 || bx >= W || by >= H) continue; var tn = tileNode[by * W + bx]; if (tn !== undefined) nb.push(tn - nr); }
      adjT.push(nb);
    }
    var opened = new Uint8Array(rt.length), changed = true;
    while (changed) {
      changed = false;
      for (k = 0; k < rt.length; k++) {
        if (opened[k]) continue;
        var kind = rk[k], ti = rt[k], go = false, lava = 0, water = 0, j;
        for (j = 0; j < adjR[k].length; j++) { var root = find(adjR[k][j]); lava += have[root * 3 + 2]; water += have[root * 3]; }
        for (j = 0; j < adjT[k].length; j++) if (opened[adjT[k][j]]) { var r2 = find(nr + adjT[k][j]); lava += have[r2 * 3 + 2]; water += have[r2 * 3]; if (kind === 'w' && rk[adjT[k][j]] === 'w') go = true; }
        if (kind === 'w') go = go || lava > 0 || this.burning[ti] > 0;
        else if (kind === 'I') go = lava > 0 || this.heat[ti] > 30;
        else go = water > 0 || this.heat[ti] > 45;
        if (!go) continue;
        opened[k] = 1; changed = true;
        var me = nr + k;
        if (kind === 'I') have[find(me) * 3] += this.ppt;
        for (j = 0; j < adjR[k].length; j++) join(me, adjR[k][j]);
        for (j = 0; j < adjT[k].length; j++) if (opened[adjT[k][j]]) join(me, nr + adjT[k][j]);
      }
    }
    var need = new Float64Array(nn * 3), needAny = new Float64Array(nn), roots = [], c2, cup, cupRoot = [];
    // a cup counts liquid anywhere inside its tiles, so every area that reaches into a cup
    // (stone can split a cup's inside) feeds it: join them all first
    for (c2 = 0; c2 < this.cups.length; c2++) {
      cup = this.cups[c2]; cupRoot.push(-1); if (cup.sealed) continue;
      for (k = 0; k < cup.tiles.length; k++) {
        for (var cf = 0; cf < S * S; cf++) {
          var rc = reg[(cup.tiles[k][1] * S + ((cf / S) | 0)) * FW + cup.tiles[k][0] * S + (cf % S)];
          if (rc < 0) continue;
          if (cupRoot[c2] < 0) cupRoot[c2] = rc; else join(cupRoot[c2], rc);
        }
      }
    }
    for (c2 = 0; c2 < this.cups.length; c2++) {
      cup = this.cups[c2]; if (cup.sealed) continue;
      if (cupRoot[c2] < 0) return true;
      var best = find(cupRoot[c2]);
      if (cup.fluid < 0) needAny[best] += cup.need; else need[best * 3 + cup.fluid] += cup.need;
      roots.push(best);
    }
    for (k = 0; k < roots.length; k++) {
      var q2 = roots[k], tot = 0, ntot = needAny[q2];
      for (var f = 0; f < 3; f++) { if (have[q2 * 3 + f] < need[q2 * 3 + f]) return true; tot += have[q2 * 3 + f]; ntot += need[q2 * 3 + f]; }
      if (tot < ntot) return true;
    }
    return false;
  };

  // deep copy for the level solver
  Sim.prototype.clone = function () {
    var c = Object.create(Sim.prototype), k;
    for (k in this) {
      if (!Object.prototype.hasOwnProperty.call(this, k)) continue;
      var v = this[k];
      if (ArrayBuffer.isView(v)) c[k] = v.slice();
      else if (k === 'cups') c[k] = v.map(function (cup) { return Object.assign({}, cup); });
      else if (k === 'tiles') c[k] = v.slice();
      else if (k === 'events') c[k] = [];
      else if (k === 'cupsById') c[k] = null;
      else c[k] = v;
    }
    c.cupsById = null;
    var st = this._rs; c.rand = rng((this.rand() * 4294967296) >>> 0);
    return c;
  };

  // A plain copy of the whole state that can cross to a Web Worker, and back into a Sim there.
  Sim.prototype.snapshot = function () {
    var o = {}, k;
    for (k in this) {
      if (!Object.prototype.hasOwnProperty.call(this, k)) continue;
      var v = this[k];
      if (typeof v === 'function' || k === 'events' || k === 'cupsById') continue;
      if (ArrayBuffer.isView(v)) o[k] = v.slice();
      else if (k === 'cups') o[k] = v.map(function (cup) { return Object.assign({}, cup); });
      else if (k === 'tiles') o[k] = v.slice();
      else o[k] = v;
    }
    o.seed = (this.rand() * 4294967296) >>> 0;
    return o;
  };
  Sim.fromSnapshot = function (o) {
    var c = Object.create(Sim.prototype), k;
    for (k in o) if (k !== 'seed') c[k] = o[k];
    c.events = []; c.cupsById = null; c.rand = rng(o.seed || 1);
    return c;
  };

  Sim.prototype.kineticEnergy = function () {
    var e = 0;
    for (var i = 0; i < this.n; i++) e += this.vx[i] * this.vx[i] + this.vy[i] * this.vy[i];
    return this.n ? e / this.n : 0;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Sim;
  else { root.LG = root.LG || {}; root.LG.Sim = Sim; }
})(typeof window !== 'undefined' ? window : this);
