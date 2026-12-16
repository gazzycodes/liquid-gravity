// Level maker codes: every board the maker can build from the game's own levels is turned into a
// share code, decoded again, and put through what the game does when a friend plays a code:
// the route must replay to a win, and cardSafe says whether the dead-end card stays on.
// A few boards are also solved from scratch, the way Check works in the maker.
// Usage: node tools/check_codes.js [solveCount]
global.window = global; global.LG = {};
const path = require('path'), W = p => path.join(__dirname, '../web/js', p);
require(W('data.js'));
LG.Sim = require(W('sim.js'));
LG.Solver = require(W('solver.js'));
require(W('maker.js'));
const MC = LG.MakerCode, S = LG.Solver;
const boards = require(W('levels.js')).map((l, i) => ({ l, tag: 'level ' + (i + 1) + ' ' + l.name }))
  .concat(require(W('endless.js')).map((l, i) => ({ l, tag: 'endless ' + i })));
const FK = ['water', 'oil', 'lava'];
let n = 0, replayFail = 0, noCard = 0, codeFail = 0;
const usable = boards.filter(({ l }) => !/[ABCS4]/.test(l.map.join('')) && l.cups.length <= 3);
usable.forEach(({ l, tag }) => {
  const lv = { map: l.map, cups: [0, 1, 2].map(k => l.cups[k] && l.cups[k].fluid ? { fluid: FK.indexOf(l.cups[k].fluid) } : {}), theme: l.chapter % 7, par: l.par, path: l.path };
  const back = MC.decode(MC.encode(lv)); n++;
  if (!back || back.map.join('') !== l.map.join('') || back.path !== l.path) { codeFail++; console.log('CODE FAIL', tag); return; }
  const def = MC.toDef(back, tag);
  if (!S.replay(def, back.path)) { replayFail++; console.log('REPLAY FAIL', tag); return; }
  if (!S.cardSafe(def, back.path)) { noCard++; console.log('card off (route trips the card at play speed)', tag); }
});
const solveN = +(process.argv[2] || 12); let solved = 0, parOk = 0;
for (let i = 0; i < solveN; i++) {
  const { l, tag } = usable[Math.floor(i * usable.length / solveN)];
  const lv = { map: l.map, cups: [0, 1, 2].map(k => l.cups[k] && l.cups[k].fluid ? { fluid: FK.indexOf(l.cups[k].fluid) } : {}), theme: 0, par: 0, path: '' };
  const s = new S.Search(MC.toDef(lv), 7, 700); while (!s.step(1000));
  if (s.result && s.result.par) { solved++; if (s.result.par <= l.par) parOk++; const d = MC.toDef(lv); if (!S.replay(d, s.result.path)) { replayFail++; console.log('SOLVED ROUTE DOES NOT REPLAY', tag); } }
  else console.log('maker solver found no route', tag, JSON.stringify(s.result));
}
console.log(JSON.stringify({ boards: n, codeFail, replayFail, cardOff: noCard, solvedFromScratch: solved + '/' + solveN, parAtOrBelowLevelPar: parOk }));
