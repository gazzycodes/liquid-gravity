// Level generator. Builds random levels from parts (liquid tanks, cups, bars, drains,
// wood, ice, gates), keeps only those that start calm, that the solver can finish,
// and whose solution still works when the taps are timed differently.
// Usage: node tools/gen.js <world 0-4> <seconds> <seed> >> out.jsonl
'use strict';
const path = require('path');
const Sim = require(path.join(__dirname, '../web/js/sim.js'));
const { solve, settle } = require('./solve.js');
const { solveCA } = require('./ca.js');
const HALF = Math.PI / 2;

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// world recipes
const WORLDS = [
  { fluids: ['W'], cups: [1, 2], drains: [0, 3], bars: [2, 5], wood: 0, ice: 0, gates: 0, glass: 0.3 },
  { fluids: ['W', 'O'], cups: [1, 3], drains: [0, 2], bars: [2, 4], wood: 0, ice: 0, gates: 0, glass: 0.3 },
  { fluids: ['W', 'L', 'O'], cups: [1, 2], drains: [0, 2], bars: [1, 4], wood: [1, 3], ice: 0, gates: 0, glass: 0.2, needLava: true },
  { fluids: ['L', 'W'], cups: [1, 2], drains: [0, 2], bars: [1, 4], wood: 0, ice: [1, 3], gates: 0, glass: 0.2, needIce: true },
  { fluids: ['W', 'O', 'L'], cups: [2, 3], drains: [0, 2], bars: [1, 4], wood: [0, 2], ice: [0, 1], gates: 1, glass: 0.2, needGate: true },
  // Salt: water wears salt away, oil and lava do not
  { fluids: ['W', 'O'], cups: [1, 3], drains: [0, 2], bars: [1, 4], wood: 0, ice: 0, salt: [1, 3], gates: 0, glass: 0.25, needSalt: true },
  // Crucible: everything at once
  { fluids: ['W', 'O', 'L'], cups: [1, 3], drains: [0, 1], bars: [1, 3], wood: [0, 2], ice: [0, 1], salt: [0, 2], gates: 0, glass: 0.2, needLava: true }
];

function gen(world, R) {
  const N = 16, g = [];
  for (let y = 0; y < N; y++) { g.push([]); for (let x = 0; x < N; x++) g[y].push(x === 0 || y === 0 || x === N - 1 || y === N - 1 ? '#' : '.'); }
  const occ = []; for (let y = 0; y < N; y++) occ.push(new Array(N).fill(0));
  const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
  const pick = a => a[Math.floor(R() * a.length)];
  const range = v => Array.isArray(v) ? ri(v[0], v[1]) : v;
  const W = WORLDS[world];
  function free(x0, y0, x1, y1, pad) { // inclusive rect, must be inside interior and unoccupied with padding
    for (let y = y0 - pad; y <= y1 + pad; y++) for (let x = x0 - pad; x <= x1 + pad; x++) {
      if (y < 0 || x < 0 || y >= N || x >= N) return false;
      if ((x >= x0 && x <= x1 && y >= y0 && y <= y1) && (x < 1 || y < 1 || x > N - 2 || y > N - 2)) return false;
      if (occ[y][x]) return false;
    }
    return true;
  }
  function mark(x0, y0, x1, y1, v) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (y >= 0 && x >= 0 && y < N && x < N) occ[y][x] = v || 1; }
  // U-shaped box: interior rect, walls on 3 sides, open side 'up'|'down'|'left'|'right'.
  // Walls that fall on the border are just the border.
  function box(ix, iy, iw, ih, open, fillCh, wallCh, plugCh) {
    const x0 = ix - 1, y0 = iy - 1, x1 = ix + iw, y1 = iy + ih;
    if (!free(Math.max(x0, 1), Math.max(y0, 1), Math.min(x1, N - 2), Math.min(y1, N - 2), 1)) return false;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (x < 0 || y < 0 || x >= N || y >= N) return false;
      const inside = x >= ix && x < ix + iw && y >= iy && y < iy + ih;
      if (inside) { g[y][x] = fillCh; continue; }
      const side = y === y0 && x > x0 && x < x1 ? 'up' : y === y1 && x > x0 && x < x1 ? 'down' : x === x0 && y > y0 && y < y1 ? 'left' : x === x1 && y > y0 && y < y1 ? 'right' : 'corner';
      if (side === open) { if (plugCh && g[y][x] !== '#') g[y][x] = plugCh; continue; }
      if (side === 'corner' && !plugCh) { // corners on the open side stay open to make lips
        if ((open === 'up' && y === y0) || (open === 'down' && y === y1) || (open === 'left' && x === x0) || (open === 'right' && x === x1)) continue;
      }
      if (g[y][x] !== '#') g[y][x] = wallCh;
    }
    mark(x0, y0, x1, y1);
    return true;
  }
  // Frost has two flavours: ice plugs a cup, or melted ice is the only water
  const mode = world === 3 ? (R() < 0.5 ? 'plug' : 'iceOnly') : '';
  const saltPlug = world === 5 && R() < 0.5;
  // cups
  const cupFluids = [];
  const nc = range(W.cups);
  let placed = 0;
  for (let c = 0; c < nc; c++) {
    for (let t = 0; t < 60; t++) {
      const iw = world === 4 ? ri(2, 3) : ri(2, 4), ih = world === 4 ? 2 : ri(2, 3), open = pick(['up', 'down', 'left', 'right']);
      const [w2, h2] = open === 'left' || open === 'right' ? [ih, iw] : [iw, ih];
      const ix = ri(1, N - 1 - w2), iy = ri(1, N - 1 - h2);
      // Frost: some cups are sealed with ice; Obsidian: cup 2 sits behind gate A
      let plug = null;
      if (world === 3 && mode === 'plug' && placed === 0) plug = 'I';
      if (world === 4 && placed === 1) plug = 'A';
      if (world === 5 && saltPlug && placed === 0) plug = 'X';
      if (world === 6 && placed === 0 && R() < 0.35) plug = pick(['X', 'I', 'w']);
      if (box(ix, iy, w2, h2, open, String(placed + 1), R() < W.glass ? 'g' : '#', plug)) { placed++; break; }
    }
  }
  if (placed < Math.max(1, Array.isArray(W.cups) ? W.cups[0] : W.cups)) return null;
  // liquid tanks, open upward so they rest calmly at the start
  let fluids = W.fluids.slice(0, world === 1 ? 2 : (world >= 2 ? ri(1, W.fluids.length) : 1));
  if (world === 6) fluids = R() < 0.7 ? ['L', 'W'] : ['L', 'W', 'O'];
  if (mode === 'iceOnly') fluids = ['L'];
  if (world === 3 && !fluids.includes('L')) fluids.unshift('L');
  if (W.needLava && !fluids.includes('L')) fluids[0] = 'L';
  const tanks = [];
  for (const f of fluids) {
    let ok = false;
    for (let t = 0; t < 80 && !ok; t++) {
      const iw = world === 6 ? ri(3, 4) : ri(3, 5), ih = world === 6 ? 2 : ri(2, 3);
      const ix = ri(1, N - 1 - iw), iy = ri(2, N - 1 - ih);
      // bottom row must rest on the border or on a wall we add (box adds it)
      ok = box(ix, iy, iw, ih, 'up', f, R() < 0.25 ? 'g' : '#');
      if (ok) tanks.push(f);
    }
    if (!ok) return null;
  }
  // oil needs water below? no: tanks are separate. Assign cup fluids
  const cups = [];
  for (let c = 0; c < placed; c++) {
    const fl = mode === 'iceOnly' ? 'W' : tanks[Math.floor(R() * tanks.length)];
    const name = { W: 'water', O: 'oil', L: 'lava' }[fl];
    cups.push(R() < 0.15 && world > 0 ? {} : { fluid: name });
  }
  // obstacles
  function bar(ch, minL, maxL) {
    for (let t = 0; t < 40; t++) {
      const L = ri(minL, maxL), hor = R() < 0.5;
      const x0 = ri(1, hor ? N - 1 - L : N - 2), y0 = ri(1, hor ? N - 2 : N - 1 - L);
      const x1 = hor ? x0 + L - 1 : x0, y1 = hor ? y0 : y0 + L - 1;
      if (!free(x0, y0, x1, y1, ch === 'D' ? 0 : 1)) continue;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y][x] = ch;
      mark(x0, y0, x1, y1); return true;
    }
    return false;
  }
  for (let i = range(W.bars); i > 0; i--) bar('#', 2, 6);
  for (let i = range(W.drains); i > 0; i--) bar('D', 1, 3);
  for (let i = range(W.wood || 0); i > 0; i--) bar('w', 2, 5);
  let iceN = mode === 'plug' ? 1 : 0;
  for (let i = mode === 'plug' ? ri(0, 1) : range(W.ice || 0) + (mode === 'iceOnly' ? 2 : 0); i > 0; i--) if (bar('I', mode === 'iceOnly' ? 3 : 2, 5)) iceN++;
  if (W.needIce && !iceN) return null;
  let saltN = saltPlug ? 1 : 0;
  for (let i = range(W.salt || 0); i > 0; i--) if (bar('X', 2, 5)) saltN++;
  if (W.needSalt && !saltN) return null;
  return { map: g.map(r => r.join('')), cups };
}

// Variation of a level that is already known to work: add one to three small pieces
// (bars, drains, the world's special tile) in empty space away from liquid and cups.
function mutate(base, world, R) {
  const g = base.map.map(r => r.split('')), N = g.length;
  const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
  const special = { 2: 'w', 3: 'I', 4: 'I', 5: 'X', 6: 'X' }[world];
  const kinds = ['#', '#', 'D'].concat(special ? [special] : []);
  const clear = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const c = (g[y + dy] || [])[x + dx]; if (c === undefined || !'.#'.includes(c)) return false; } return g[y][x] === '.'; };
  let done = 0;
  for (let k = ri(1, 3), t = 0; k > 0 && t < 60; t++) {
    const ch = kinds[Math.floor(R() * kinds.length)], L = ch === 'D' ? ri(1, 2) : ri(2, 4), hor = R() < 0.5;
    const x0 = ri(1, N - 2), y0 = ri(1, N - 2), cells = [];
    for (let i = 0; i < L; i++) { const x = hor ? x0 + i : x0, y = hor ? y0 : y0 + i; if (x > N - 2 || y > N - 2 || !clear(x, y)) { cells.length = 0; break; } cells.push([x, y]); }
    if (!cells.length) continue;
    for (const [x, y] of cells) g[y][x] = ch;
    k--; done++;
  }
  if (!done) return null;
  return { map: g.map(r => r.join('')), cups: base.cups };
}

function startCalm(def) {
  const sim = new Sim(def, { seed: 1337 });
  const n0 = sim.n, view = { angle: 0, target: 0, vel: 0 };
  let events = 0;
  for (let f = 0; f < 200; f++) { sim.step(); for (const e of sim.events) if (e.type !== 'splash') events++; sim.events.length = 0; }
  if (sim.n !== n0 || events > 0) return false;
  if (sim.cups.some(c => c.count > 0)) return false;
  return true;
}

// replay a solution with taps timed like an impatient or patient player
function robust(def, pathStr) {
  const variants = [[0, 0], [25, 1], [70, 2], [8, 3]]; // [extra frames between taps, seed offset]
  let wins = 0;
  for (const [extra, so] of variants) {
    const sim = new Sim(def, { seed: 1337 }); const view = { angle: 0, target: 0, vel: 0 };
    const k = 150, c = 2 * Math.sqrt(k) * 0.68, DT = 1 / 60;
    const run = (frames) => { for (let f = 0; f < frames; f++) { view.vel += ((view.target - view.angle) * k - view.vel * c) * DT; view.angle += view.vel * DT; sim.setAngle(view.angle); sim.step(); sim.events.length = 0; if (sim.allSealed()) return true; } return false; };
    run(120);
    let won = false;
    for (const t of pathStr) {
      const d = t === 'L' ? -1 : 1; view.target += d * HALF; view.vel += d * 1.5;
      // impatient players tap once the turn finishes; others wait for the pour
      if (run(so === 3 ? 50 : 150 + extra)) { won = true; break; }
    }
    if (!won) won = run(600);
    if (won) wins++;
  }
  return wins;
}

if (require.main === module) {
  const world = +process.argv[2], secs = +(process.argv[3] || 600), seed = +(process.argv[4] || 1);
  const R = rng(seed * 7919 + world * 104729);
  const minPar = +(process.argv[5] || 2);
  const fromFile = process.argv[6];
  const bases = fromFile ? require('fs').readFileSync(fromFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(b => b.world === world) : null;
  const seenMaps = new Set(bases ? bases.map(b => b.map.join('')) : []);
  const t0 = Date.now(); let tried = 0, caPass = 0; const st = {};
  const bump = k => { st[k] = (st[k] || 0) + 1; };
  process.on('SIGTERM', () => { console.error('world', world, 'stats', JSON.stringify(st)); process.exit(0); });
  while ((Date.now() - t0) / 1000 < secs) {
    tried++;
    const base = bases && bases.length ? bases[Math.floor(R() * bases.length)] : null;
    const lv = base ? mutate(base, world, R) : gen(world, R); if (!lv) { bump('gen'); continue; }
    if (seenMaps.has(lv.map.join(''))) { bump('dup'); continue; }
    if (base && solveCA({ cups: lv.cups, map: lv.map }, 7).par <= base.par) { bump('notHarder'); continue; }
    const def = { name: 'gen', chapter: world, cups: lv.cups, map: lv.map };
    let sim;
    try { sim = new Sim(def, { seed: 1337 }); } catch (e) { continue; }
    if (sim.cups.length !== lv.cups.length) { bump('cupn'); continue; }
    // enough liquid of each kind for the cups
    const cnt = sim.countTypes(); const need = [0, 0, 0]; let any = 0;
    sim.cups.forEach(c => { if (c.fluid < 0) any += c.need; else need[c.fluid] += c.need; });
    const ice = def.map.join('').split('I').length - 1;
    cnt[0] += Math.round(ice * sim.ppt);
    if (need.some((v, i) => cnt[i] < v * 1.15) || cnt[0] + cnt[1] + cnt[2] < (need[0] + need[1] + need[2] + any) * 1.2) { bump('amount'); continue; }
    const ca = solveCA(def, 7);
    if (!ca.par || ca.par < minPar) { bump(ca.par ? 'caEasy' : 'caFail'); continue; }
    // the world's special piece has to matter: with it turned into plain wall the level must get harder
    const special = { 2: 'w', 3: 'I', 4: 'A', 5: 'X' }[world];
    if (special && def.map.join('').includes(special)) {
      const walled = Object.assign({}, def, { map: def.map.map(r => r.split(special).join('#')) });
      const cw = solveCA(walled, 7);
      if (cw.par && cw.par <= ca.par) { if (world !== 2 || !lv.cups.some(c => c.fluid === 'lava')) continue; }
    } else if (special && world !== 2 && world !== 6) continue;
    caPass++;
    if (!startCalm(def)) { bump('calm'); continue; }
    const r = solve(def, Math.min(7, ca.par + (world >= 3 ? 2 : 1)));
    if (!r.par || r.par < minPar) { bump('solve'); continue; }
    const paths = r.path.split(' ');
    let best = null, bw = -1;
    for (const p of paths.slice(0, 3)) { const w = robust(def, p); if (w > bw) { bw = w; best = p; } }
    if (bw < 3) { bump('robust'); continue; }
    bump('ok');
    seenMaps.add(lv.map.join(''));
    console.log(JSON.stringify({ world, from: base ? base.map.join('').length && 'mut' : undefined, par: r.par, caPar: ca.par, caWins: ca.paths.length, path: best, nWin: paths.length, robust: bw, nodes: r.nodes, dead: r.dead, cups: lv.cups, map: lv.map }));
  }
  console.error('world', world, 'seed', seed, 'tried', tried, 'caPass', caPass, JSON.stringify(st));
}
module.exports = { gen, mutate, startCalm, robust };
