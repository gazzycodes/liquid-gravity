// Release check for the game's buttons, run in headless Chromium against the web build.
//   BASE_URL=http://localhost:8765/index.html node tools/check_ui.mjs [part...]
// Parts (all by default):
//   hits    every visible button on every screen and card, in each look and at small, usual and tall
//           sizes, must be what a tap at its centre and near each edge reaches (nothing on top of it)
//   taps    tap to first frame for the main buttons, with the computer slowed 4x to be closer to a phone;
//           the limit TAP_WORK_MS is for the game's own work; time to the picture is shown, not limited,
//           because this computer draws with software graphics
//   stress  25 rounds of ad, home and back, screen lock, retry, undo and level changes: one game loop
//           at all times, the game still drawing, no script errors, no growing memory or listeners
// Exit code 1 when anything fails. Requires playwright + @sparticuz/chromium (see tools/README).
import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:8765/index.html';
const PARTS = process.argv.slice(2).length ? process.argv.slice(2) : ['hits', 'taps', 'stress'];
const TAP_WORK_MS = +(process.env.TAP_WORK_MS || 100);
const SIZES = [[360, 640], [412, 915], [432, 960], [390, 844], [412, 1000], [800, 1280]];
const LOOKS = ['dark', 'light', 'geek'];
let failed = 0;
const fail = (m) => { failed++; console.log('FAIL ' + m); };

const browser = await pw.launch({
  executablePath: await chromium.executablePath(),
  args: [...chromium.args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc', '--enable-precise-memory-info'],
  headless: true
});

async function open(w, h, opts) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(BASE + (BASE.includes('?') ? '&' : '?') + 'gpu=1');
  await page.waitForFunction(() => window.LG && LG.game && LG.game.renderer, null, { timeout: 60000 });
  await page.evaluate(HELPERS);
  if (!(opts && opts.drawing)) await page.evaluate(() => { LG.game.renderer.render = function () {}; });
  return { page, errors };
}

// in-page helpers: the states to visit and the hit test
const HELPERS = () => {
  const $ = (id) => document.getElementById(id);
  const g = LG.game;
  // a stand-in for the app around the page, so ad buttons and the hint question show as they do on a phone
  let hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden ? 'hidden' : 'visible' });
  window.__ui = {
    // close a new-element card the way a player does
    dismissIntro() { if (document.getElementById('overlay-intro').classList.contains('show')) LG.game.closeIntro(); },
    setHidden(h) { hidden = h; document.dispatchEvent(new Event('visibilitychange')); },
    fakeAds() {
      window.AndroidBridge = {
        adsAllowed: () => true, adReady: () => true, privacyOptionsRequired: () => false,
        showRewarded(id) {
          // the ad's own screen covers the app, then closes and pays out
          setTimeout(() => { __ui.setHidden(true); LG.onPause(); }, 20);
          setTimeout(() => { __ui.setHidden(false); LG.onResume(); LG.ads._done(id, 'yes'); }, 160);
        }
      };
    },
    clean() {
      document.querySelectorAll('.screen.show').forEach(s => { if (/^overlay-/.test(s.id)) s.classList.remove('show'); });
      if (LG.Bench && LG.Bench.running) LG.Bench.stop();
    },
    settle() { document.getAnimations().forEach(a => { try { a.finish(); } catch (e) { } }); },
    // play a level and make taps, so undo and the way back have something to go to
    playTaps(i, n) {
      this.clean(); g.playLevel(i);
      this.dismissIntro();
      for (let k = 0; k < n; k++) { g.turn(k & 1 ? -1 : 1); g.stillT = 1; }
    },
    lose(i, why, back) {
      this.playTaps(i, 6);
      g.backToWinnable = () => back; // which way back the card offers
      g.lose(why);
      delete g.backToWinnable;
    },
    win(i, mode) { this.clean(); g.playLevel(i); this.dismissIntro(); g.taps = 1; g.win(); },
    bossIndex() { return LG.LEVELS.findIndex(l => l.boss); },
    // every visible button in the top layer, sampled at its centre and 4 px inside each edge
    hitTest() {
      const tops = [...document.querySelectorAll('section.screen.show')];
      // the top layer is the last open overlay; with none, every open screen
      const over = tops.filter(s => /^overlay-/.test(s.id) && s.id !== 'overlay-result' || s.id === 'overlay-result');
      const layer = over.length ? over[over.length - 1] : document.body;
      const vw = innerWidth, vh = innerHeight, bad = [];
      let n = 0;
      const visible = (el) => {
        for (let e = el; e && e !== document.body; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return false;
        }
        return true;
      };
      layer.querySelectorAll('button, .btn, a[href], [role=button]').forEach(el => {
        if (!visible(el)) return;
        let r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return;
        // inside a scrolling list only the part on screen counts
        // the nearest scrolling list around it, if any
        let sc = null;
        for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 1) { sc = e; break; } }
        let clip = { left: 0, top: 0, right: vw, bottom: vh };
        if (sc) { const s = sc.getBoundingClientRect(); clip = { left: Math.max(0, s.left), top: Math.max(0, s.top), right: Math.min(vw, s.right), bottom: Math.min(vh, s.bottom) }; }
        if (r.top < clip.top || r.bottom > clip.bottom || r.left < clip.left || r.right > clip.right) {
          if (sc) return; // partly scrolled away: fine
          bad.push((el.id || el.className) + ' is partly off screen'); return;
        }
        const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, i = Math.min(4, r.width / 4, r.height / 4);
        const pts = [[cx, cy], [r.left + i, cy], [r.right - i, cy], [cx, r.top + i], [cx, r.bottom - i]];
        n++;
        if (getComputedStyle(el).pointerEvents === 'none' && !el.disabled) { bad.push((el.id || el.className) + ' ignores taps'); return; }
        const miss = pts.filter(([x, y]) => { const h = document.elementFromPoint(x, y); return !(h && (h === el || el.contains(h))); });
        if (miss.length) {
          const h = document.elementFromPoint(miss[0][0], miss[0][1]);
          bad.push((el.id || el.textContent.trim().slice(0, 14) || el.className) + ': ' + miss.length + ' of 5 points reach ' + (h ? (h.id || h.className || h.tagName) : 'nothing'));
        }
      });
      return { layer: layer.id || 'screens', n, bad };
    }
  };
};

// states: [name, setup run in the page]
const STATES = [
  ['title', () => { __ui.clean(); LG.game.startTitle(); }],
  ['worlds', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-levels').click(); }],
  ['play', () => { __ui.playTaps(0, 0); }],
  ['play with taps', () => { __ui.playTaps(20, 3); }],
  ['boss', () => { __ui.playTaps(__ui.bossIndex(), 2); }],
  ['level intro', () => { __ui.clean(); const i = LG.LEVELS.findIndex((l, k) => k > 0 && l.intro); LG.game.playLevel(i < 0 ? 1 : i); }],
  ['hint question', () => { __ui.playTaps(30, 1); LG.game.save.freeHints = 0; LG.game.hintKey = null; document.getElementById('btn-hint').click(); }],
  ['win', () => { __ui.win(5); }],
  ['win last level', () => { __ui.win(LG.LEVELS.length - 1); }],
  ['loss, no way back', () => { __ui.lose(164, 'blocked', 0); }],
  ['loss, undo', () => { __ui.lose(164, 'blocked', 1); }],
  ['loss, back 3', () => { __ui.lose(164, 'noway', 3); }],
  ['loss, drains', () => { __ui.lose(40, 'drain', 0); }],
  ['loss, boss out of taps', () => { __ui.lose(__ui.bossIndex(), 'limit', 2); }],
  ['endless loss', () => { __ui.clean(); LG.game.startEndless(); __ui.dismissIntro(); LG.game.run.spare = 0; LG.game.lose('blocked'); }],
  ['settings', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-settings').click(); }],
  ['delete account', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-settings').click(); document.getElementById('overlay-delete').classList.add('show'); }],
  ['looks and skins', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-skins').click(); }],
  ['weekly', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-weekly').click(); }],
  ['leaders', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-leaders').click(); }],
  ['how to play', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-settings').click(); document.getElementById('set-howto').click(); }],
  ['maker menu', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-maker').click(); }],
  ['maker editor', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-maker').click(); document.getElementById('btn-mk-new').click(); }],
  ['maker help', () => { document.getElementById('btn-ed-help') && document.getElementById('btn-ed-help').click(); }],
  ['maker examples', () => { __ui.clean(); LG.game.startTitle(); document.getElementById('btn-maker').click(); document.getElementById('btn-mk-examples').click(); }]
];

if (PARTS.includes('hits')) {
  let checked = 0;
  for (const [w, h] of SIZES) {
    const { page, errors } = await open(w, h);
    await page.evaluate(() => __ui.fakeAds());
    for (const look of LOOKS) {
      await page.evaluate((l) => { LG.game.save.look = l; LG.game.applyLook(); }, look);
      for (const [name, fn] of STATES) {
        try { await page.evaluate(fn); } catch (e) { fail(`${w}x${h} ${look} ${name}: could not open (${e.message.split('\n')[0]})`); continue; }
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        await page.evaluate(() => __ui.settle());
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const r = await page.evaluate(() => __ui.hitTest());
        checked += r.n;
        if (!r.n) fail(`${w}x${h} ${look} ${name}: no buttons found on ${r.layer}`);
        r.bad.forEach(b => fail(`${w}x${h} ${look} ${name} (${r.layer}): ${b}`));
      }
    }
    errors.forEach(e => fail(`${w}x${h}: script error ${e}`));
    await page.close();
  }
  console.log(`hits: ${checked} button checks in ${SIZES.length} sizes, ${LOOKS.length} looks, ${STATES.length} screens and cards`);
}

if (PARTS.includes('taps')) {
  const { page, errors } = await open(412, 915);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.evaluate(() => {
    window.__tap = {};
    document.addEventListener('pointerdown', () => { __tap = { t0: performance.now() }; performance.mark('tap'); }, true);
    window.addEventListener('click', () => {
      __tap.t1 = performance.now(); void document.body.offsetHeight; __tap.t2 = performance.now();
      requestAnimationFrame(() => requestAnimationFrame(() => { __tap.t3 = performance.now(); performance.mark('shown'); }));
    });
  });
  const cases = [
    ['Play on the menu', () => { __ui.clean(); LG.game.startTitle(); }, '#btn-play', () => LG.game.state === 'play'],
    ['Levels on the menu', () => { __ui.clean(); LG.game.startTitle(); }, '#btn-levels', () => LG.game.state === 'levels'],
    ['a level on Worlds', () => { __ui.clean(); LG.game.startTitle(); LG.game.showLevels(); }, '.node.current', () => LG.game.state === 'play'],
    ['Back on Worlds', () => { __ui.clean(); LG.game.startTitle(); LG.game.showLevels(); }, '#btn-levels-back', () => LG.game.state === 'title'],
    ['Settings', () => { __ui.clean(); LG.game.startTitle(); }, '#btn-settings', () => document.getElementById('overlay-settings').classList.contains('show')],
    ['Restart in a level', () => { __ui.playTaps(20, 3); }, '#btn-hud-restart', () => LG.game.taps === 0],
    ['Undo in a level', () => { __ui.playTaps(20, 3); }, '#btn-undo', () => LG.game.taps === 2],
    ['Back in a level', () => { __ui.playTaps(20, 1); }, '#btn-hud-back', () => LG.game.state !== 'play'],
    ['Retry on the loss card', () => { __ui.lose(164, 'blocked', 0); }, '#btn-res-replay', () => LG.game.state === 'play' && LG.game.taps === 0],
    ['Levels on the loss card', () => { __ui.lose(164, 'blocked', 0); }, '#btn-res-next', () => LG.game.state === 'levels'],
    ['Undo on the loss card', () => { __ui.lose(164, 'blocked', 1); }, '#btn-res-share', () => LG.game.state === 'play'],
    ['Next on the win card', () => { __ui.win(5); }, '#btn-res-next', () => LG.game.state === 'play' && LG.game.levelIndex === 6]
  ];
  const rows = [];
  for (const [name, setup, sel, done] of cases) {
    const res = [];
    const tracing = process.env.TRACE_CASE && name === process.env.TRACE_CASE;
    if (tracing) await browser.startTracing(page, { path: '/tmp/tap-trace.json', categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'cc', 'gpu', 'viz', 'blink', 'toplevel', 'blink.user_timing', 'v8'] });
    for (let k = 0; k < 5; k++) {
      await page.evaluate(setup);
      await page.waitForTimeout(400);
      await page.evaluate(() => __ui.settle());
      const box = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
      await page.touchscreen.tap(box[0], box[1]);
      await page.waitForFunction(() => __tap.t3, null, { timeout: 15000 }).catch(() => {});
      const t = await page.evaluate(() => __tap);
      const ok = await page.evaluate(done);
      if (!ok) { fail(`taps: ${name} did not do its job`); break; }
      res.push([t.t2 - t.t0, t.t3 - t.t0]);
    }
    if (tracing) await browser.stopTracing();
    if (!res.length) continue;
    const med = (k) => res.map(r => r[k]).sort((a, b) => a - b)[res.length >> 1];
    // the least of 5 is held to the limit: other programs on this computer only ever add time
    const work = Math.min(...res.map(r => r[0])), frame = med(1);
    rows.push(`  ${name.padEnd(26)} work ${work.toFixed(0).padStart(4)} ms (middle ${med(0).toFixed(0).padStart(4)}), picture ${frame.toFixed(0).padStart(5)} ms`);
    if (work > TAP_WORK_MS) fail(`taps: ${name} took ${work.toFixed(0)} ms of work (limit ${TAP_WORK_MS})`);
  }
  // the picture time includes this computer's software graphics, which is far slower than a phone's
  // graphics chip, so it is shown but not held to a limit; the phone's own times are in the
  // Smoothness report's tap list
  console.log(`taps (computer slowed 4x, 5 taps each, least held to a limit of ${TAP_WORK_MS} ms of the game's work; picture = until the change is on screen, software graphics, no limit):\n` + rows.join('\n'));
  errors.forEach(e => fail('taps: script error ' + e));
  await page.close();
}

if (PARTS.includes('stress')) {
  const { page, errors } = await open(412, 915, { drawing: true });
  const cdp = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    __ui.fakeAds();
    // count game loops waiting for the next refresh
    const raf0 = window.requestAnimationFrame.bind(window), caf0 = window.cancelAnimationFrame.bind(window);
    const pend = new Set();
    window.__loops = { max: 0, frames: 0 };
    window.requestAnimationFrame = function (cb) {
      if (cb !== LG.game._loop) return raf0(cb);
      const id = raf0((ts) => { pend.delete(id); __loops.frames++; cb(ts); });
      pend.add(id); __loops.max = Math.max(__loops.max, pend.size);
      return id;
    };
    window.cancelAnimationFrame = function (id) { pend.delete(id); return caf0(id); };
  });
  const sleep = (ms) => page.waitForTimeout(ms);
  const tapSel = async (sel) => {
    const box = await page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
    if (!box) throw new Error('no ' + sel);
    await page.touchscreen.tap(box[0], box[1]);
  };
  const ROUNDS = +(process.env.ROUNDS || 25);
  const measure = async () => {
    await page.evaluate(() => { window.gc && gc(); });
    const c = await cdp.send('Memory.getDOMCounters');
    const heap = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : 0);
    return { heap, nodes: c.nodes, listeners: c.jsEventListeners };
  };
  let base = null, last = null;
  for (let r = 1; r <= ROUNDS; r++) {
    try {
      // a hint paid for with an ad, in the middle of a level
      await page.evaluate(() => { __ui.playTaps(30, 2); LG.game.save.freeHints = 0; LG.game.save.drops = 0; LG.game.hintKey = null; });
      await sleep(150); await tapSel('#btn-hint'); await sleep(150);
      await page.evaluate(() => __ui.settle());
      await tapSel('#btn-hint-ad'); await sleep(450);
      // home and back
      await page.evaluate(() => { __ui.setHidden(true); LG.onPause(); }); await sleep(120);
      await page.evaluate(() => { __ui.setHidden(false); LG.onResume(); }); await sleep(120);
      // screen lock: the page is hidden, then the app resumes before it is shown again
      await page.evaluate(() => { LG.onPause(); __ui.setHidden(true); }); await sleep(200);
      await page.evaluate(() => { LG.onResume(); __ui.setHidden(false); }); await sleep(120);
      // undo a tap, then lose and retry
      await page.evaluate(() => { LG.game.turn(1); LG.game.stillT = 1; }); await sleep(100); await tapSel('#btn-undo'); await sleep(150);
      await page.evaluate(() => __ui.lose(164, 'blocked', 0)); await sleep(150); await page.evaluate(() => __ui.settle());
      await tapSel('#btn-res-replay'); await sleep(150);
      if (await page.evaluate(() => LG.game.state !== 'play' || LG.game.taps !== 0)) throw new Error('Retry did not start the level again');
      // lose, go to Worlds, open a level, back to the menu
      await page.evaluate(() => __ui.lose(164, 'blocked', 1)); await sleep(150); await page.evaluate(() => __ui.settle());
      await tapSel('#btn-res-next'); await sleep(200);
      if (await page.evaluate(() => LG.game.state !== 'levels')) throw new Error('Levels did not open Worlds');
      await tapSel('.node.current'); await sleep(200);
      await page.evaluate(() => { __ui.dismissIntro(); });
      await tapSel('#btn-hud-back'); await sleep(200);
      // an ad on the loss card to carry on in endless, when it is offered
      if (await page.evaluate(() => typeof LG.game.startEndless === 'function')) {
        await page.evaluate(() => { __ui.clean(); LG.game.startEndless(); __ui.dismissIntro(); LG.game.run.spare = 0; LG.game.lose('blocked'); });
        await sleep(150); await page.evaluate(() => __ui.settle());
        if (await page.evaluate(() => document.getElementById('btn-res-continue').classList.contains('show'))) { await tapSel('#btn-res-continue'); await sleep(450); }
        await page.evaluate(() => { __ui.clean(); LG.game.startTitle(); });
      }
    } catch (e) { fail(`stress round ${r}: ${e.message.split('\n')[0]}`); break; }
    // this headless browser only draws while the page is busy, so wait inside the page
    // the game must still be drawing: wait for 3 more frames (this computer's software graphics can be slow)
    const fr = await page.evaluate(() => new Promise(r => { const f0 = __loops.frames, t0 = performance.now(); (function chk() { if (__loops.frames >= f0 + 3 || performance.now() - t0 > 10000) r([f0, __loops.frames, LG.game.running, LG.game.state]); else setTimeout(chk, 50); })(); }));
    const f0 = fr[0], f1 = fr[1];
    if (f1 < f0 + 3) { fail(`stress round ${r}: the game stopped drawing (running ${fr[2]}, screen ${fr[3]})`); break; }
    const loops = await page.evaluate(() => __loops.max);
    if (loops > 1) { fail(`stress round ${r}: ${loops} game loops were waiting at once`); break; }
    if (r === 3) base = await measure();
    if (r === ROUNDS) last = await measure();
  }
  if (base && last) {
    const mb = (last.heap - base.heap) / 1048576;
    console.log(`stress: ${ROUNDS} rounds; most game loops waiting at once ${await page.evaluate(() => __loops.max)}; from round 3 to ${ROUNDS}: memory ${mb >= 0 ? '+' : ''}${mb.toFixed(1)} MB, page parts ${base.nodes} to ${last.nodes}, listeners ${base.listeners} to ${last.listeners}`);
    if (mb > 8) fail(`stress: memory grew by ${mb.toFixed(1)} MB`);
    if (last.nodes > base.nodes * 1.15 + 50) fail(`stress: page parts grew from ${base.nodes} to ${last.nodes}`);
    if (last.listeners > base.listeners + 20) fail(`stress: listeners grew from ${base.listeners} to ${last.listeners}`);
  }
  errors.forEach(e => fail('stress: script error ' + e));
  await page.close();
}

await browser.close();
console.log(failed ? `UI CHECK: ${failed} failed` : 'UI CHECK: all passed');
process.exit(failed ? 1 : 0);
