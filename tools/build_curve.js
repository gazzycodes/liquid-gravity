// Build 19's difficulty curve for web/js/levels.js. Each world now opens with two easy levels for
// each element it brings in (three for the first world), drops the other 1- and 2-tap levels,
// climbs by par through the rest (plus harder levels from tools/gen.js output), and ends on a boss:
// its hardest level whose route still wins at every tap speed, with a tap limit of par + 2.
// Levels keep their names, so players keep their stars (game.js moves them by name).
// Usage: node tools/build_curve.js extra1.jsonl extra2.jsonl ...   (OUT=file to write elsewhere)
'use strict';
const fs = require('fs'), path = require('path');
global.window = global; global.LG = {};
const W = p => path.join(__dirname, '../web/js', p);
require(W('data.js'));
const Sim = LG.Sim = require(W('sim.js'));
const FILE = W('levels.js');
const L = require(FILE), ENDLESS = require(W('endless.js'));
const WORLDS = 7, HALF = Math.PI / 2, DT = 1 / 60, K = 150, C = 2 * Math.sqrt(K) * 0.68;
const ELEMENTS = [['drain', m => /D/.test(m)], ['oil', m => /O/.test(m)], ['lava', m => /L/.test(m)], ['stone', m => /L/.test(m) && /[WI]/.test(m)],
  ['wood', m => /w/.test(m)], ['ice', m => /I/.test(m)], ['salt', m => /X/.test(m)], ['gate', m => /[ABC]/.test(m)]];
const MORE_NAMES = [
  ['Ripple', 'Undertow', 'Sluice', 'Wellhead', 'Backwash', 'Millrace', 'Spillway', 'Tide Mark', 'Whirlpool', 'Headwater', 'Oxbow', 'Freshet'],
  ['Pressed Gold', 'Bergamot', 'Honeycomb', 'Lamp Black', 'Resin', 'Saffron', 'Ochre', 'Burnish', 'Tallow', 'Viscous', 'Drizzle', 'Patina'],
  ['Kindling', 'Hearth', 'Cinderfall', 'Ash Road', 'Firebreak', 'Brazier', 'Scorch', 'Ember Gate', 'Wildfire', 'Bellows', 'Charcoal Run', 'Afterglow'],
  ['Permafrost Gate', 'Floe Field', 'Snowmelt Run', 'Rime', 'Ice Bridge', 'Frost Line', 'Cold Snap', 'Glacial', 'Silver Thaw', 'Polar Gate', 'Icebound', 'White Night'],
  ['Basalt', 'Obsidian', 'Fault Line', 'Keystone', 'Undercroft', 'Gateway', 'Deep Core', 'Lockstep', 'Threshold', 'Ironclad', 'Night Vault', 'Sealed Room'],
  ['Saltworks', 'Salt Cave', 'Brine Pool', 'Crystal Run', 'Flake', 'Salt Spring', 'Tidewater', 'Salt Arch', 'Sea Salt', 'Briny Deep', 'Salt Gate', 'Pinch'],
  ['Elixir', 'Ferment', 'Sublimate', 'Calcine', 'Amalgam', 'Volatile', 'Residue', 'Decant', 'Infusion', 'Admix', 'Last Reaction', 'Magnum']
];
const key = m => m.join('');
const diff = (a, b) => { let d = 0; const A = a.join(''), B = b.join(''); for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) d++; return d; };

// plays a route with a fixed number of frames between taps; true if every cup fills
function plays(def, route, gap) {
  const sim = new Sim(def, { seed: 1337 }), v = { angle: 0, target: 0, vel: 0 };
  const fr = n => { for (let f = 0; f < n; f++) { v.vel += ((v.target - v.angle) * K - v.vel * C) * DT; v.angle += v.vel * DT; sim.setAngle(v.angle); sim.step(); sim.events.length = 0; if (sim.allSealed()) return true; } return false; };
  if (fr(120)) return true;
  for (const ch of route) { const d = ch === 'L' ? -1 : 1; v.target += d * HALF; v.vel += d * 1.5; if (fr(gap)) return true; }
  return fr(600);
}
const speedProof = l => [40, 90, 160, 300].every(g => plays(l, l.path, g));

// harder levels from generator output
const taken = new Set(L.map(l => key(l.map)).concat(ENDLESS.map(l => key(l.map))));
const extra = [];
for (const f of process.argv.slice(2)) {
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch (e) { continue; }
    if (!r.path || r.robust < 3 || r.par < 4 || taken.has(key(r.map))) continue;
    if (extra.concat(L).some(o => o.chapter === r.world && diff(o.map, r.map) < 16)) continue;
    taken.add(key(r.map));
    extra.push({ name: null, chapter: r.world, par: r.par, gen: true, path: r.path, cups: r.cups, map: r.map, hard: r.dead / Math.max(1, r.nodes) });
  }
}
const seen = new Set(), out = [], report = [];
const used = new Set(L.map(l => l.name));
for (let w = 0; w < WORLDS; w++) {
  const lv = L.map((l, i) => Object.assign({}, l, { i })).filter(l => l.chapter === w);
  lv.forEach(l => { delete l.boss; delete l.limit; });
  const els = [];
  lv.forEach(l => ELEMENTS.forEach(([k, f]) => { if (f(l.map.join('')) && !seen.has(k) && !els.includes(k)) els.push(k); }));
  const intro = [];
  if (w === 0) lv.slice(0, 3).forEach(l => intro.push(l));
  for (const k of els) {
    const f = ELEMENTS.find(e => e[0] === k)[1];
    lv.filter(l => f(l.map.join('')) && !intro.includes(l)).sort((a, b) => a.par - b.par || a.i - b.i).slice(0, 2).forEach(l => intro.push(l));
    seen.add(k);
  }
  intro.sort((a, b) => a.i - b.i);
  const dropped = lv.filter(l => !intro.includes(l) && l.par <= 2);
  const rest = lv.filter(l => !intro.includes(l) && l.par > 2).concat(extra.filter(e => e.chapter === w));
  rest.sort((a, b) => a.par - b.par || (a.hard || 0) - (b.hard || 0) || (a.i === undefined ? 1e9 : a.i) - (b.i === undefined ? 1e9 : b.i));
  // the boss: the hardest level whose route wins whether taps come fast or slow
  let boss = null;
  for (let j = rest.length - 1; j >= 0 && !boss; j--) if (speedProof(rest[j])) boss = rest.splice(j, 1)[0];
  if (boss) { boss.boss = true; boss.limit = boss.par + 2; }
  const world = intro.concat(rest, boss ? [boss] : []);
  const names = MORE_NAMES[w].slice();
  world.forEach(l => { if (!l.name) { let n = names.shift(); while (n && used.has(n)) n = names.shift(); l.name = n || ('Level ' + (out.length + 1)); used.add(l.name); } });
  world.forEach(l => out.push(l));
  report.push({ world: w, intro: intro.length, kept: rest.length, added: extra.filter(e => e.chapter === w).length, dropped: dropped.length, boss: boss ? boss.name + ' par ' + boss.par : 'none', pars: world.map(l => l.par).join('') });
}
const fmtCups = c => JSON.stringify(c).replace(/"(\w+)":/g, '$1: ').replace(/"/g, "'").replace(/,/g, ', ');
let s = `/* Liquid Gravity - levels. 16x16 tiles.
 * '#' wall  '.' empty  'g' glass  'w' wood  'S' stone  'D' drain  'I' ice  'X' salt
 * 'A'..'D' gate (opens when cup 1..4 is full)
 * 'W' water  'O' oil  'L' lava   '1'..'4' cup interiors (spec in cups[], in digit order)
 * par: fewest taps found by the solver. Levels marked gen came from tools/gen.js and
 * carry the solver's solution in path. boss: the world's last level, lost when its taps
 * (limit) run out. Built with tools/build_levels.js, then ordered by tools/build_curve.js.
 */
(function (root) {
  'use strict';
  var LEVELS = [
`;
s += out.map(l => `    {
      name: ${JSON.stringify(l.name)}, chapter: ${l.chapter}, par: ${l.par},${l.gen ? ' gen: true,' : ''}${l.path ? ` path: '${l.path}',` : ''}${l.boss ? ` boss: true, limit: ${l.limit},` : ''}
${l.hint ? `      hint: ${JSON.stringify(l.hint)},\n` : ''}      cups: ${fmtCups(l.cups)},
      map: [
${l.map.map(r => "        '" + r + "'").join(',\n')}
      ]
    }`).join(',\n');
s += `
  ];
  root.LG = root.LG || {};
  root.LG.LEVELS = LEVELS;
  if (typeof module !== 'undefined' && module.exports) module.exports = LEVELS;
})(typeof window !== 'undefined' ? window : this);
`;
fs.writeFileSync(process.env.OUT || FILE, s);
report.forEach(r => console.log(JSON.stringify(r)));
console.log('levels', out.length, 'was', L.length);
