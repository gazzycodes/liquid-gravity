// The game's Surprise me autoplay (game.js checkEnd), played headless. Shared by check_autoplay.js and build_surprise.js.
'use strict';
const HALF = Math.PI / 2, STEP = 1 / 60, K = 150, C = 2 * Math.sqrt(K) * 0.68;
function autoplay(def, dt) {
  const sim = new LG.Sim(def, { seed: 1337 }), v = { angle: 0, target: 0, vel: 0 };
  let acc = 0, stillT = 0, sinceTap = 0, winT = 0, i = 0, path = def.path, undo = [];
  for (let f = 0; f < 60 * 60 / (dt * 60); f++) {
    v.vel += ((v.target - v.angle) * K - v.vel * C) * dt; v.angle += v.vel * dt;
    sim.setAngle(v.angle);
    acc += dt; let steps = 0;
    while (acc >= STEP - 1e-9 && steps < 3) { sim.step(); sim.events.length = 0; acc -= STEP; steps++; }
    if (steps === 3) acc = 0;
    if (sim.allSealed()) { winT += dt; if (winT > 0.7) return true; continue; }
    if (sim.impossible()) return false;
    sinceTap += dt;
    const still = Math.abs(v.target - v.angle) < 0.02 && (sim.kineticEnergy() < 4e-5 || sinceTap > 4.4);
    stillT = still ? stillT + dt : 0;
    if (still && stillT > 0.6) {
      if (i >= path.length) return false; // route used up and cups still open
      const d = path[i++] === 'L' ? -1 : 1;
      undo.push(sim.clone()); // the game keeps an undo copy, which draws from the same random numbers
      v.target += d * HALF; v.vel += d * 1.5; stillT = 0; sinceTap = 0;
    }
  }
  return false;
}
// wins at 60, 30 and 20 frames a second (a still board drops to 20 to save battery)
module.exports = def => [1 / 60, 1 / 30, 1 / 20].every(dt => autoplay(def, dt));
module.exports.autoplay = autoplay;
