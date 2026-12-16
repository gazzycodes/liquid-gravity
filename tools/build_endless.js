// Builds web/js/endless.js: solver-checked generated levels that are not in the main game,
// for Endless runs. Each keeps its proven route (path) so the pool can be re-checked.
// Usage: MAX=240 node tools/build_endless.js out1.jsonl out2.jsonl ...
'use strict';
const fs = require('fs'), path = require('path');
const LEVELS = require(path.join(__dirname, '../web/js/levels.js'));
const MAX = +(process.env.MAX || 240);
const seen = new Set(LEVELS.map(l => l.map.join('')));
const pool = [];
for (const f of process.argv.slice(2)) {
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch (e) { continue; }
    const key = r.map.join('');
    if (seen.has(key) || r.robust < 3 || !r.path || r.par < 2) continue;
    seen.add(key); pool.push(r);
  }
}
// spread over worlds and pars
pool.sort((a, b) => a.par - b.par || a.world - b.world);
const out = pool.slice(0, MAX);
const fmt = r => `    { chapter: ${r.world}, par: ${r.par}, path: '${r.path}', cups: ${JSON.stringify(r.cups).replace(/"(\w+)":/g, '$1: ').replace(/"/g, "'")},\n      map: [${r.map.map(x => "'" + x + "'").join(', ')}] }`;
const s = `/* Liquid Gravity - Endless pool: solver-checked levels not in the main worlds.
 * Built by tools/build_endless.js. Same map format as levels.js.
 */
(function (root) {
  'use strict';
  var ENDLESS = [
${out.map(fmt).join(',\n')}
  ];
  root.LG = root.LG || {};
  root.LG.ENDLESS = ENDLESS;
  if (typeof module !== 'undefined' && module.exports) module.exports = ENDLESS;
})(typeof window !== 'undefined' ? window : this);
`;
fs.writeFileSync(process.env.OUT || path.join(__dirname, '../web/js/endless.js'), s);
const byPar = {}; out.forEach(r => byPar[r.par] = (byPar[r.par] || 0) + 1);
console.log('endless pool', out.length, 'by par', JSON.stringify(byPar));
