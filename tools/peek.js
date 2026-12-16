// Print a level as text after a tap sequence. Usage: node tools/peek.js <levelIndex> [taps e.g. RRL]
'use strict';
const path = require('path');
const Sim = require(path.join(__dirname, '../web/js/sim.js'));
const LEVELS = require(process.env.LEVELS_FILE ? path.resolve(process.env.LEVELS_FILE) : path.join(__dirname, '../web/js/levels.js'));
const { settle } = require('./solve.js');
const i = +process.argv[2], taps = (process.argv[3] || '').split('');
const sim = new Sim(LEVELS[i], { seed: 1337 });
const view = { angle: 0, target: 0, vel: 0 };
function dump(label, r) {
  const W = sim.W, H = sim.H, cnt = [];
  for (let k = 0; k < W * H; k++) cnt.push([0, 0, 0]);
  for (let p = 0; p < sim.n; p++) { const x = Math.floor(sim.x[p]), y = Math.floor(sim.y[p]); if (x >= 0 && y >= 0 && x < W && y < H) cnt[y * W + x][sim.t[p]]++; }
  console.log('--', label, r, 'n=' + sim.n, 'cups', sim.cups.map(c => c.count + '/' + c.need + (c.sealed ? 'S' : '')).join(' '));
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) {
      const c = cnt[y * W + x], tot = c[0] + c[1] + c[2];
      const ch = sim.tiles[y * W + x];
      const m = sim.mat[(y * 4 + 2) * sim.FW + x * 4 + 2];
      if (tot > 8) row += c[0] >= c[1] && c[0] >= c[2] ? 'w' : (c[1] >= c[2] ? 'o' : 'l');
      else if (m === 1) row += '#'; else if (m === 2) row += '='; else if (m === 3) row += 'g'; else if (m === 4) row += 's'; else if (m === 7) row += 'I'; else if (m >= 12) row += String.fromCharCode(65 + m - 12); else if (m >= 8) row += '*';
      else if (m === 5) row += 'D'; else if (ch >= '1' && ch <= '4') row += ch; else row += '.';
    }
    console.log(row);
  }
}
let r = settle(sim, view, 240); dump('start', r);
for (const t of taps) { view.target += t === 'L' ? -Math.PI / 2 : Math.PI / 2; view.vel += t === 'L' ? -1.5 : 1.5; r = settle(sim, view, 260); dump('after ' + t, r); }
