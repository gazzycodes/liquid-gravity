// Par check: finds each level's fewest taps when the player waits for the board to settle between
// taps (the same play as tools/check_tree.js), and lowers par and the hint route where that is
// fewer than the solver's par. The solver's par assumes taps at a steady pace, so a level can be
// finished in fewer taps by a patient player; par must be the fewest that can win.
//   node tools/fix_pars.js levels [--write] [n1 n2 ...]    main levels (numbers from 1; all if none)
//   node tools/fix_pars.js endless [--write] [n1 ...]      the endless pool
//   node tools/fix_pars.js surprise [--write] [n1 ...]     the Surprise me pool
// With --write, levels.js is rewritten: pars and routes lowered, levels that turn out to need only
// 1 or 2 taps after asking for 4 or more (or 3 or more for a level that isn't a world's opening)
// are dropped, and each world is put back in order of par (stable, boss last).
const fs = require('fs'), path = require('path');
const Sim = require(path.join(__dirname, '../web/js/sim.js'));
const HALF = Math.PI / 2, DT = 1 / 60, K = 150, C = 2 * Math.sqrt(K) * 0.68;
function move(sim, view, n) {
  let run = 0;
  for (let f = 0; f < n; f++) {
    view.vel += ((view.target - view.angle) * K - view.vel * C) * DT; view.angle += view.vel * DT;
    sim.setAngle(view.angle); sim.step(); sim.events.length = 0;
    if (sim.allSealed()) return 'win';
    if (f % 15 === 0) { run = sim.stranded() ? run + 15 : 0; if (run >= 105) return 'end'; }
    if (sim.impossible()) return 'drain';
    if (f > 60 && Math.abs(view.target - view.angle) < 0.01 && sim.kineticEnergy() < 3e-5) break;
  }
  return sim.stranded() ? 'end' : 'ok';
}
// shortest winning route of at most maxD taps, or null
function shortest(def, maxD) {
  const sim = new Sim(def, { seed: 1337 }), view = { angle: 0, target: 0, vel: 0 };
  move(sim, view, 200);
  let level = [{ sim, view, seq: '' }];
  for (let d = 1; d <= maxD; d++) {
    const next = [];
    for (const n of level) for (const dir of [-1, 1]) {
      const s = n.sim.clone(), v = Object.assign({}, n.view);
      v.target += dir * HALF; v.vel += dir * 1.5;
      const r = move(s, v, 300), q = n.seq + (dir < 0 ? 'L' : 'R');
      if (r === 'win') return q;
      if (r === 'ok') next.push({ sim: s, view: v, seq: q });
    }
    level = next;
  }
  return null;
}

const which = process.argv[2], write = process.argv.includes('--write');
const nums = process.argv.slice(3).filter(a => /^\d+$/.test(a)).map(Number);
const FILE = path.join(__dirname, '../web/js', which === 'endless' ? 'endless.js' : which === 'surprise' ? 'surprise.js' : 'levels.js');
const L = require(which === 'surprise' ? path.join(__dirname, 'surprise_defs.js') : FILE);
const list = nums.length ? nums.map(n => n - 1) : L.map((_, i) => i);
const changes = [];
for (const i of list) {
  const def = L[i];
  if (!def.par || def.par < 2) continue;
  const r = shortest(def, def.par - 1);
  if (r) { changes.push({ i, name: def.name, was: def.par, par: r.length, path: r }); console.log((i + 1) + ' ' + (def.name || '') + ': par ' + def.par + ' -> ' + r.length + ' (' + r + ')'); }
}
console.log(JSON.stringify({ checked: list.length, lowered: changes.length }));
if (!write || !changes.length) process.exit(0);

if (which === 'endless' || which === 'surprise') {
  // patch in place: the k-th par and path in the file is board k
  let s = fs.readFileSync(FILE, 'utf8'), k = -1;
  const byI = new Map(changes.map(c => [c.i, c]));
  const re = which === 'surprise' ? /"par":(\d+),"path":"([LR]*)"/g : /par: (\d+), path: '([LR]*)'/g;
  s = s.replace(re, (m) => { k++; const c = byI.get(k); return !c ? m : which === 'surprise' ? `"par":${c.par},"path":"${c.path}"` : `par: ${c.par}, path: '${c.path}'`; });
  if (k + 1 !== L.length) throw new Error('endless.js: found ' + (k + 1) + ' boards, expected ' + L.length);
  fs.writeFileSync(FILE, s);
  console.log(path.basename(FILE) + ' written');
  process.exit(0);
}

// levels.js: lower, drop the ones that became trivial, reorder each world by par
const byI = new Map(changes.map(c => [c.i, c]));
const out = [], dropped = [];
const worlds = [...new Set(L.map(l => l.chapter))];
for (const w of worlds) {
  const lv = L.map((l, i) => Object.assign({}, l, { i })).filter(l => l.chapter === w);
  const first = lv[0].i;
  const keep = [];
  for (const l of lv) {
    const c = byI.get(l.i);
    if (c) {
      const opening = l.i - first < 6 && c.was <= 2;
      if (c.par <= 2 && !opening && (c.was >= 4 || l.i - first >= 3)) { dropped.push(l.name + ' (par ' + c.was + ', wins in ' + c.par + ')'); continue; }
      l.par = c.par; l.path = c.path;
    }
    keep.push(l);
  }
  const boss = keep.filter(l => l.boss), rest = keep.filter(l => !l.boss);
  rest.sort((a, b) => a.par - b.par || a.i - b.i);
  rest.concat(boss).forEach(l => { delete l.i; out.push(l); });
}
const fmtCups = c => JSON.stringify(c).replace(/"(\w+)":/g, '$1: ').replace(/"/g, "'").replace(/,/g, ', ');
const src = fs.readFileSync(FILE, 'utf8');
let s = src.slice(0, src.indexOf('  var LEVELS = [') + '  var LEVELS = [\n'.length);
s += out.map(l => `    {
      name: ${JSON.stringify(l.name)}, chapter: ${l.chapter}, par: ${l.par},${l.gen ? ' gen: true,' : ''}${l.path ? ` path: '${l.path}',` : ''}${l.boss ? ` boss: true, limit: ${l.limit},` : ''}
${l.hint ? `      hint: ${JSON.stringify(l.hint)},\n` : ''}      cups: ${fmtCups(l.cups)},
      map: [
${l.map.map(r => "        '" + r + "'").join(',\n')}
      ]
    }`).join(',\n');
s += src.slice(src.lastIndexOf('\n  ];'));
fs.writeFileSync(FILE, s);
// the rewritten file must hold the same levels, apart from those dropped
delete require.cache[require.resolve(FILE)];
const N = require(FILE);
if (N.length !== L.length - dropped.length) throw new Error('level count mismatch');
const keys = Object.keys(L[0]);
console.log('dropped: ' + (dropped.join(', ') || 'none'));
console.log('levels ' + N.length + ' (was ' + L.length + ')');
