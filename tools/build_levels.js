// Builds web/js/levels.js. Every level already in it stays (players have stars on them);
// new levels from tools/gen.js output (JSON lines) are added to each world up to PER levels,
// merged in by par so a world still ramps up. Worlds that don't exist yet start from scratch.
// Usage: PER=28 node tools/build_levels.js out1.jsonl out2.jsonl ...
'use strict';
const fs = require('fs'), path = require('path');
const FILE = path.join(__dirname, '../web/js/levels.js');
const PER = +(process.env.PER || 28);
const WORLDS = 7;
const existing = require(FILE);
const NAMES = [
  ['Brook', 'Tidepool', 'Overflow', 'Riptide', 'Cascade', 'High Water', 'Shallows', 'Estuary', 'Wellspring', 'Monsoon', 'Breakwater', 'Ebb', 'Flood Gate', 'Rapids', 'Downpour', 'Lagoon', 'Fountain', 'Deluge', 'Weir', 'Rain Shadow', 'Inlet', 'Neap Tide', 'Swell', 'Wavelength', 'Moonpull', 'Spring Tide'],
  ['Emulsion', 'Lantern Oil', 'Sticky Turn', 'Varnish', 'Drip Feed', 'Slipstream', 'Gloss', 'Sap', 'Tar Pit', 'Molasses', 'Wax Seal', 'Linseed', 'Glaze', 'Butterfly', 'Sunset Oil', 'Lacquer', 'Treacle', 'Topcoat', 'Slow Pour', 'Oil Slick', 'Copal', 'Amber Hour', 'Inlay', 'Sheen', 'Gilded', 'Fossil'],
  ['Spark Gap', 'Bonfire', 'Ember Maze', 'Tinder', 'Firewatch', 'Coal Seam', 'Flashover', 'Back Burn', 'Smokestack', 'Kiln', 'Fire Line', 'Matchbox', 'Crackle', 'Furnace', 'Blaze', 'Woodpile', 'Flint', 'Hot Ash', 'Ember Glow', 'Chimney', 'Slow Burn', 'Fireside', 'Torchlight', 'Ignition', 'Wick', 'Pyre'],
  ['Whiteout', 'Polar Night', 'Icicle', 'Frostbite', 'Sleet', 'Ice Shelf', 'Blizzard', 'Cold Front', 'Tundra', 'Crevasse', 'Hoarfrost', 'Snowdrift', 'Iceberg', 'Thin Ice', 'Freezer Burn', 'Glacier Melt', 'Frozen Lake', 'Black Ice', 'Ice Cave', 'Avalanche', 'Deep Freeze', 'Aurora', 'Flurry', 'Cold Storage', 'Rimeworks', 'Last Frost'],
  ['Core', 'Tectonic', 'Last Light', 'Magma Gate', 'Shard', 'Night Glass', 'Caldera', 'Event Horizon', 'Gatekeeper', 'Vault Door', 'Pumice', 'Dark Matter', 'Eclipse', 'Faultless', 'Monolith', 'Rift', 'Glasswork', 'Bedrock', 'Lodestone', 'Cinder Gate', 'Hollow', 'Night Shift', 'Obelisk', 'Midnight', 'Mantle', 'Abyss'],
  ['First Salt', 'Brine', 'Salt Flat', 'Rock Salt', 'Crystal', 'Pillar', 'Salt Mine', 'Evaporite', 'Dead Sea', 'Halite', 'Sea Spray', 'Pickle', 'Saltwork', 'Grain', 'Salt Marsh', 'Lick', 'Cellar', 'Pink Lake', 'Salt Road', 'Sodium', 'Crust', 'Saline', 'Saltpan', 'Brackish', 'Mineral', 'Saltglass', 'Sea Glass', 'White Gold'],
  ['Melting Pot', 'Alloy', 'Reactor', 'Distill', 'Catalyst', 'Element', 'Smelter', 'Alchemy', 'Fusion', 'Compound', 'Mixture', 'Crucible', 'Philosopher', 'Retort', 'Flask', 'Bunsen', 'Reagent', 'Tincture', 'Solvent', 'Precipitate', 'Chain Reaction', 'Transmute', 'Quintessence', 'Ignite All', 'Grand Mix', 'Endgame', 'Opus', 'Finale']
];
const gen = [];
const seen = new Set(existing.map(l => l.map.join('')));
for (const f of process.argv.slice(2)) {
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch (e) { continue; }
    const key = r.map.join('');
    if (seen.has(key)) continue; seen.add(key);
    if (r.robust < 3 || !r.path) continue;
    gen.push(r);
  }
}
const diff = (a, b) => { let d = 0; const A = a.join(''), B = b.join(''); for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) d++; return d; };
const out = [], usedNames = new Set(existing.map(l => l.name));
for (let w = 0; w < WORLDS; w++) {
  const mine = existing.filter(l => l.chapter === w);
  const cand = gen.filter(r => r.world === w)
    .sort((a, b) => (b.par - a.par) || (b.dead / b.nodes - a.dead / a.nodes));
  // keep a spread of pars: two from the hard end for each easy one; skip near copies
  // (a level must differ from every kept level in 16+ tiles, except harder remixes of a room)
  const take = [], kept = mine.map(l => ({ map: l.map, par: l.par }));
  const pool = cand.slice(), want = Math.max(0, PER - mine.length);
  while (take.length < want && pool.length) {
    const r = take.length % 3 === 2 ? pool.pop() : pool.shift();
    const REMIX = w >= 3 ? 2 : 1;
    const near = kept.filter(m => diff(m.map, r.map) < 16);
    if (near.length >= 1 + REMIX || near.some(m => m.par === r.par)) continue;
    take.push(r); kept.push({ map: r.map, par: r.par });
  }
  const fresh = take.map(r => ({ name: null, chapter: w, par: r.par, gen: true, cups: r.cups, map: r.map, path: r.path, score: r.par + 0.3 * (r.dead / Math.max(1, r.nodes)) }))
    .sort((a, b) => a.score - b.score);
  // merge: existing levels keep their order; a new level goes in before the first existing level with a higher par
  const merged = [];
  let fi = 0;
  for (const l of mine) { while (fi < fresh.length && fresh[fi].par < l.par) merged.push(fresh[fi++]); merged.push(l); }
  while (fi < fresh.length) merged.push(fresh[fi++]);
  const names = NAMES[w].slice();
  for (const l of merged) if (!l.name) { let n = names.shift(); while (n && usedNames.has(n)) n = names.shift(); if (!n) n = 'Level ' + (out.length + 1); usedNames.add(n); l.name = n; delete l.score; }
  let saltHint = false, mixHint = false;
  for (const l of merged) {
    const sm = l.map.join('');
    if (!l.hint && w === 5 && !saltHint && sm.includes('X')) { l.hint = 'Salt blocks the way. Water wears it away; oil and lava do not.'; saltHint = true; }
    if (!l.hint && w === 6 && !mixHint) { l.hint = 'Everything you have learned, in one place.'; mixHint = true; }
    out.push(l);
  }
}
const fmtCups = c => JSON.stringify(c).replace(/"(\w+)":/g, '$1: ').replace(/"/g, "'").replace(/,/g, ', ');
let s = `/* Liquid Gravity - levels. 16x16 tiles.
 * '#' wall  '.' empty  'g' glass  'w' wood  'S' stone  'D' drain  'I' ice  'X' salt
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
const per = new Array(WORLDS).fill(0); out.forEach(l => per[l.chapter]++);
console.log('levels', out.length, 'per world', per.join(' '), 'pars', out.map(l => l.par).join(''));
