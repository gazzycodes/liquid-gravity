// Surprise me plays its own solution: one tap each time the board settles (game.js checkEnd).
// This plays every Surprise board the way the game does, at 60, 30 and 20 frames a second
// (a still board drops to 20 to save battery), and lists boards whose own solution fails.
// Usage: node tools/check_autoplay.js [--list]   (prints JSON {boards, fail} last; --list prints failing indexes)
'use strict';
global.window = global; global.LG = global.LG || {};
const path = require('path');
const DEFS = require(path.join(__dirname, 'surprise_defs.js'));
const { autoplay } = require('./autoplay.js');
const fails = [];
DEFS.forEach((def, i) => {
  const r = [1 / 60, 1 / 30, 1 / 20].map(dt => autoplay(def, dt));
  if (r.some(x => !x)) { fails.push(i); console.log('AUTOPLAY FAIL', i, def.name, def.path, r.join(',')); }
});
if (process.argv.includes('--list')) console.log('FAILS ' + fails.join(','));
console.log(JSON.stringify({ boards: DEFS.length, fail: fails.length }));
