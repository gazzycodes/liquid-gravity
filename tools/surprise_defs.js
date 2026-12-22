// The Surprise me pool as level defs, so the release check can run its dead-end and game-over
// checks on it: LEVELS=tools/surprise_defs.js node tools/check_tree.js ...
global.window = global; global.LG = global.LG || {};
const path = require('path'), W = p => path.join(__dirname, '../web/js', p);
require(W('data.js'));
LG.Sim = LG.Sim || require(W('sim.js'));
LG.Solver = LG.Solver || require(W('solver.js'));
require(W('maker.js'));
require(W('surprise.js'));
module.exports = LG.SURPRISE.map((s, i) => {
  const lv = { map: s.map, cups: s.cups, theme: s.world % 7, par: s.par, path: s.path };
  const def = LG.MakerCode.toDef(LG.MakerCode.decode(LG.MakerCode.encode(lv)), 'Surprise ' + (i + 1));
  def.path = s.path; def.par = s.par; return def;
});
