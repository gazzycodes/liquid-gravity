// Builds web/js/levels.js from the hand-made levels already in it plus generated
// levels (JSON lines from tools/gen.js). Each world gets up to PER levels, easiest first.
// Usage: node tools/build_levels.js out1.jsonl out2.jsonl ...
'use strict';
const fs = require('fs'), path = require('path');
const FILE = path.join(__dirname, '../web/js/levels.js');
const PER = +(process.env.PER || 12);
// Fire Gate (build 5) only worked with one exact tap rhythm, so it is retired.
const DROP = ['Fire Gate'];
const hand = require(FILE).filter(l => !l.gen && !DROP.includes(l.name));
const NAMES = [
  ['Low Tide', 'Spillway', 'Rainwater', 'Backwash', 'Rip Current', 'Sluice', 'Puddle Jump', 'Undertow', 'Cascade', 'High Water', 'Brook', 'Tidepool', 'Overflow', 'Riptide'],
  ['Slick', 'Honey Trap', 'Floating Gold', 'Separator', 'Amber Lock', 'Skim', 'Two Layers', 'Resin', 'Golden Hour', 'Emulsion', 'Lantern Oil', 'Sticky Turn', 'Varnish', 'Drip Feed'],
  ['Kindling', 'Firebreak', 'Smoulder', 'Ash Road', 'Cinder Box', 'Hearth', 'Wildfire', 'Charcoal', 'Burn Line', 'Forge', 'Spark Gap', 'Bonfire', 'Ember Maze', 'Tinder'],
  ['Thaw', 'Meltwater', 'Cold Snap', 'Frost Line', 'Glacier', 'Hailstone', 'Ice Bridge', 'Permafrost', 'Snowmelt', 'Rime', 'Floe', 'Icefall', 'Whiteout', 'Polar Night'],
  ['First Gate', 'Lock and Key', 'Basalt', 'Obsidian Door', 'Fault Line', 'Keystone', 'Volcanic Glass', 'Sealed Path', 'Deep Vault', 'Black Mirror', 'Core', 'Tectonic', 'Last Light', 'Magma Gate']
];
const gen = [];
const seen = new Set(hand.map(l => l.map.join('')));
for (const f of process.argv.slice(2)) {
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line); const key = r.map.join('');
    if (seen.has(key)) continue; seen.add(key);
    if (r.robust < 3) continue;
    gen.push(r);
  }
}
const out = [];
for (let w = 0; w < 5; w++) {
  const mine = hand.filter(l => l.chapter === w).map(l => ({ l, par: l.par, score: l.par }));
  const cand = gen.filter(r => r.world === w)
    // harder first when picking, so the world keeps its toughest finds
    .sort((a, b) => (b.par - a.par) || (b.dead / b.nodes - a.dead / a.nodes));
  // keep a spread of pars: take alternately from the top and the easy end
  // skip near copies: a level must differ from every kept level in 16+ tiles, except
  // harder remixes of a room (same room, a different par, played in par order)
  const diff = (a, b) => { let d = 0; const A = a.join(''), B = b.join(''); for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) d++; return d; };
  const take = [], kept = mine.map(m => ({ map: m.l.map, par: m.par }));
  const hard = cand.slice(), want = Math.max(0, PER - mine.length);
  while (take.length < want && hard.length) {
    const r = take.length % 3 === 2 ? hard.pop() : hard.shift();
    // worlds with few rooms may remix a room twice, each with its own par
    const REMIX = w >= 3 ? 2 : 1;
    const near = kept.filter(m => diff(m.map, r.map) < 16);
    if (near.length >= 1 + REMIX || near.some(m => m.par === r.par)) continue;
    take.push(r); kept.push({ map: r.map, par: r.par });
  }
  for (const r of take) {
    mine.push({ l: { name: null, chapter: w, par: r.par, gen: true, cups: r.cups, map: r.map, path: r.path }, par: r.par, score: r.par + 0.3 * (r.dead / Math.max(1, r.nodes)) + 0.5 });
  }
  mine.sort((a, b) => a.score - b.score);
  // names go out in play order, so a world's naming reads as a journey
  const names = NAMES[w].slice(), used = new Set(hand.map(l => l.name));
  for (const m of mine) if (!m.l.name) { let n = names.shift(); while (used.has(n)) n = names.shift(); used.add(n); m.l.name = n; }
  let iceHint = false, gateHint = false;
  for (const m of mine) {
    const s = m.l.map.join('');
    if (!m.l.hint && w === 3 && !iceHint && s.includes('I')) { m.l.hint = 'Ice blocks the way. Pour lava on it and it melts into water.'; iceHint = true; }
    if (!m.l.hint && w === 4 && !gateHint && s.includes('A')) { m.l.hint = 'Gates open when the cup of the same colour is full.'; gateHint = true; }
    out.push(m.l);
  }
}
const fmtCups = c => JSON.stringify(c).replace(/"(\w+)":/g, '$1: ').replace(/"/g, "'").replace(/,/g, ', ');
let s = `/* Liquid Gravity - levels. 16x16 tiles.
 * '#' wall  '.' empty  'g' glass  'w' wood  'S' stone  'D' drain  'I' ice
 * 'A'..'D' gate (opens when cup 1..4 is full)
 * 'W' water  'O' oil  'L' lava   '1'..'4' cup interiors (spec in cups[], in digit order)
 * par: fewest taps found by the solver. Levels marked gen came from tools/gen.js and
 * carry the solver's solution in path. Rebuild with tools/build_levels.js.
 */
(function (root) {
  'use strict';
  var LEVELS = [
`;
s += out.map(l => `    {
      name: ${JSON.stringify(l.name)}, chapter: ${l.chapter}, par: ${l.par},${l.gen ? ' gen: true,' : ''}${l.path ? ` path: '${l.path}',` : ''}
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
const per = [0, 0, 0, 0, 0]; out.forEach(l => per[l.chapter]++);
console.log('levels', out.length, 'per world', per.join(' '), 'pars', out.map(l => l.par).join(''));
