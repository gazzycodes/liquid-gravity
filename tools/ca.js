// Fast tile-level stand-in for the particle sim, used to screen generated levels before
// the real solver runs. Each liquid tile is one cell; cells fall with gravity and spread.
'use strict';
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]]; // gravity for orientation 0..3 (each R tap adds 1)
const FLU = { W: 0, O: 1, L: 2 };

function parse(def) {
  const H = def.map.length, W = def.map[0].length;
  const solid = new Uint8Array(W * H), liq = new Int8Array(W * H).fill(-1), drain = new Uint8Array(W * H), cupOf = new Int8Array(W * H).fill(-1);
  const kind = []; // '#','w','I','A'.. etc for solids
  const cups = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = def.map[y][x], i = y * W + x; kind[i] = c;
    if ('#gSwIXABCD'.includes(c)) solid[i] = 1;
    if (c === 'D') drain[i] = 1;
    if (c in FLU) liq[i] = FLU[c];
    if (c >= '1' && c <= '4') {
      const k = c.charCodeAt(0) - 49; cupOf[i] = k;
      if (!cups[k]) cups[k] = { id: k, cells: [], sealed: false };
      cups[k].cells.push(i);
    }
  }
  const specs = def.cups || [];
  cups.forEach(c => { const f = (specs[c.id] || {}).fluid; c.fluid = f === undefined ? -1 : ['water', 'oil', 'lava'].indexOf(f); c.need = Math.max(1, Math.round(c.cells.length * (specs[c.id] && specs[c.id].fill || 0.55))); });
  return { W, H, solid, liq, drain, cupOf, kind, cups: cups.filter(Boolean), o: 0 };
}
function clone(s) { return { W: s.W, H: s.H, solid: s.solid.slice(), liq: s.liq.slice(), drain: s.drain, cupOf: s.cupOf, kind: s.kind.slice(), cups: s.cups.map(c => Object.assign({}, c)), o: s.o }; }

function react(s) {
  const { W, H, liq, solid, kind } = s; let ch = false;
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = (i / W) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (liq[i] === 0 && kind[j] === 'X') { solid[j] = 0; kind[j] = '.'; ch = true; }
      if (liq[i] === 2) {
        if (liq[j] === 0) { liq[j] = -1; liq[i] = -1; solid[i] = 1; kind[i] = 'S'; ch = true; break; }
        if (liq[j] === 1) { liq[j] = -1; ch = true; }
        if (kind[j] === 'w' || kind[j] === 'I') { const ice = kind[j] === 'I'; solid[j] = 0; kind[j] = '.'; if (ice) liq[j] = 0; ch = true; }
      }
    }
  }
  return ch;
}

function seal(s) {
  let ch = false;
  for (const c of s.cups) {
    if (c.sealed) continue;
    let n = 0, any = 0; for (const i of c.cells) if (s.liq[i] >= 0) { any++; if (c.fluid < 0 || s.liq[i] === c.fluid) n++; }
    if (n >= c.need) {
      c.sealed = true; ch = true;
      for (const i of c.cells) { s.liq[i] = -1; s.solid[i] = 1; }
      const g = String.fromCharCode(65 + c.id);
      for (let i = 0; i < s.W * s.H; i++) if (s.kind[i] === g) { s.solid[i] = 0; s.kind[i] = '.'; }
    }
  }
  return ch;
}

function settle(s) {
  const { W, H } = s; const [gx, gy] = DIRS[s.o]; const sx = -gy, sy = gx; // side axis
  for (let iter = 0; iter < 300; iter++) {
    let moved = false;
    const { liq, solid, drain } = s;
    const free = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !solid[y * W + x] && liq[y * W + x] < 0;
    // order cells from the gravity side
    const order = [];
    for (let i = 0; i < W * H; i++) if (liq[i] >= 0) order.push(i);
    order.sort((a, b) => ((b % W) * gx + ((b / W) | 0) * gy) - ((a % W) * gx + ((a / W) | 0) * gy));
    for (const i of order) {
      if (liq[i] < 0) continue;
      const x = i % W, y = (i / W) | 0, f = liq[i];
      let tx = -1, ty = -1;
      if (free(x + gx, y + gy)) { tx = x + gx; ty = y + gy; }
      else {
        const below = (y + gy) * W + (x + gx);
        // oil floats up through water
        if (f === 1 && x + gx >= 0 && y + gy >= 0 && x + gx < W && y + gy < H && liq[below] === 0) { liq[below] = 1; liq[i] = 0; moved = true; continue; }
        // look sideways for a place to drop, up to 8 cells, nearer first, alternate sides
        const sides = (iter + i) & 1 ? [1, -1] : [-1, 1];
        let found = false;
        for (let d = 1; d <= 8 && !found; d++) for (const sg of sides) {
          let ok = true;
          for (let k = 1; k <= d; k++) if (!free(x + sx * sg * k, y + sy * sg * k)) { ok = false; break; }
          if (!ok) continue;
          const px = x + sx * sg * d, py = y + sy * sg * d;
          if (free(px + gx, py + gy)) { tx = x + sx * sg; ty = y + sy * sg; found = true; break; }
        }
      }
      if (tx >= 0) {
        const j = ty * W + tx; liq[i] = -1; moved = true;
        if (drain[j]) continue; // swallowed
        liq[j] = f;
      }
    }
    let r = react(s); let c = seal(s);
    if (!moved && !r && !c) break;
  }
  // liquid resting on a drain-adjacent... drains are cells; liquid can't enter if not falling into them
  return s;
}

function won(s) { return s.cups.length > 0 && s.cups.every(c => c.sealed); }
function dead(s) {
  const cnt = [0, 0, 0]; for (const v of s.liq) if (v >= 0) cnt[v]++;
  for (let i = 0; i < s.W * s.H; i++) if (s.kind[i] === 'I') cnt[0]++;
  const need = [0, 0, 0]; let any = 0;
  for (const c of s.cups) if (!c.sealed) { if (c.fluid < 0) any += c.need; else need[c.fluid] += c.need; }
  for (let t = 0; t < 3; t++) if (cnt[t] < need[t]) return true;
  return cnt[0] + cnt[1] + cnt[2] < need[0] + need[1] + need[2] + any;
}
function key(s) { return s.o + '|' + s.liq.join(',') + '|' + s.solid.join(''); }

function solveCA(def, maxDepth) {
  let s = settle(parse(def));
  if (won(s)) return { par: 0, paths: [''], calmStart: false };
  let frontier = [{ s, p: '' }]; const seen = new Set([key(s)]);
  for (let d = 1; d <= maxDepth; d++) {
    const next = [], wins = [];
    for (const nd of frontier) for (const t of 'LR') {
      const s2 = clone(nd.s); s2.o = (s2.o + (t === 'R' ? 1 : 3)) % 4; settle(s2);
      const p = nd.p + t;
      if (won(s2)) { wins.push(p); continue; }
      if (dead(s2)) continue;
      const k = key(s2); if (seen.has(k)) continue; seen.add(k); next.push({ s: s2, p });
    }
    if (wins.length) return { par: d, paths: wins };
    frontier = next; if (!frontier.length) break;
  }
  return { par: null };
}
module.exports = { solveCA, parse, settle };
if (require.main === module) {
  const L = require(require('path').join(__dirname, '../web/js/levels.js'));
  L.forEach((l, i) => { const t = Date.now(); const r = solveCA(l, 7); console.log(i + 1, l.name, 'par', l.par, 'ca', r.par, (r.paths || []).slice(0, 4).join(' '), Date.now() - t + 'ms'); });
}
