// Google sign-in, cloud save and leaderboards. The work happens in the Android app (Cloud.kt);
// on the web build this stays off and the game plays exactly as before.
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  var B = function () { return root.AndroidBridge; };
  var cbs = {}, nextId = 1, pushT = 0;

  function call(fn, args, cb, ms) {
    var id = nextId++, settled = false, t = 0;
    var finish = function (r) { if (settled) return; settled = true; clearTimeout(t); delete cbs[id]; if (cb) cb(r); };
    cbs[id] = finish;
    t = setTimeout(function () { finish({ ok: false, why: 'timeout' }); }, ms || 20000);
    try { B()[fn].apply(B(), [id].concat(args || [])); } catch (e) { finish({ ok: false, why: 'bridge' }); }
  }

  var cloud = LG.cloud = {
    available: function () { try { return !!(B() && B().cloudAvailable && B().cloudAvailable()); } catch (e) { return false; } },
    user: function () {
      if (!cloud.available()) return null;
      try { var u = B().cloudUser(); return u ? JSON.parse(u) : null; } catch (e) { return null; }
    },
    signIn: function (cb) { if (!cloud.available()) { cb && cb({ ok: false, why: 'off' }); return; } call('cloudSignIn', [], cb, 120000); },
    signOut: function () { try { B().cloudSignOut(); } catch (e) { } },
    submit: function (board, score, cb) {
      var u = cloud.user(); if (!u) { cb && cb({ ok: false, why: 'signed-out' }); return; }
      call('cloudSubmit', [board, Math.max(0, Math.round(score)), u.name || 'Player'], cb);
    },
    top: function (board, lowFirst, cb) { if (!cloud.user()) { cb({ ok: false, why: 'signed-out' }); return; } call('cloudTop', [board, !!lowFirst, 50], cb); },
    pull: function (cb) { call('cloudPull', [], cb); },
    // scores on the boards named, the cloud backup and the sign-in account itself
    deleteAccount: function (boards, cb) { if (!cloud.user()) { cb({ ok: false, why: 'signed-out' }); return; } call('cloudDelete', [boards], cb, 30000); },
    // where the backup stands, for the cloud badge on the title and the line in Settings:
    // idle, pending (a change waits a few seconds), saving, saved, waiting (no connection), failed
    status: { state: 'idle', at: 0 },
    onStatus: null,
    setStatus: function (st) { cloud.status = { state: st, at: st === 'saved' ? Date.now() : cloud.status.at }; if (cloud.onStatus) cloud.onStatus(cloud.status); },
    // backs the save up a little after it changes, so a run of quick saves sends one copy
    pushSoon: function (save) {
      if (!cloud.user()) return;
      clearTimeout(pushT); cloud.lastSave = save;
      if (cloud.status.state !== 'saving') cloud.setStatus('pending');
      pushT = setTimeout(function () { cloud.pushNow(save); }, 15000);
    },
    pushNow: function (save, cb) {
      if (!cloud.user()) return;
      clearTimeout(pushT); cloud.lastSave = save; cloud.setStatus('saving');
      call('cloudPush', [JSON.stringify(save)], function (r) {
        // without a connection the copy waits on the phone and goes up by itself later
        cloud.setStatus(r.ok ? 'saved' : r.why === 'timeout' ? 'waiting' : 'failed');
        if (!r.ok) { clearTimeout(pushT); pushT = setTimeout(function () { if (cloud.lastSave) cloud.pushNow(cloud.lastSave); }, 60000); }
        if (cb) cb(r);
      });
    },
    _done: function (id, json) {
      var f = cbs[id]; if (!f) return;
      var r; try { r = JSON.parse(json); } catch (e) { r = { ok: false, why: 'parse' }; }
      f(r);
    }
  };

  // Joins two saves without losing progress from either: more stars, fewer taps, more levels open.
  // Settings like sound and the chosen look stay as they are on this phone.
  cloud.merge = function (local, remote) {
    if (!remote || typeof remote !== 'object') return local;
    var out = local;
    function minMap(a, b) { a = a || {}; Object.keys(b || {}).forEach(function (k) { if (a[k] === undefined || b[k] < a[k]) a[k] = b[k]; }); return a; }
    function maxMap(a, b) { a = a || {}; Object.keys(b || {}).forEach(function (k) { if (a[k] === undefined || b[k] > a[k]) a[k] = b[k]; }); return a; }
    function union(a, b) { a = a || {}; Object.keys(b || {}).forEach(function (k) { if (b[k]) a[k] = b[k]; }); return a; }
    out.best = minMap(out.best, remote.best);
    out.stars = maxMap(out.stars, remote.stars);
    out.daily = minMap(out.daily, remote.daily);
    out.unlocked = Math.max(out.unlocked || 1, remote.unlocked || 1);
    var rs = remote.streak || { n: 0, last: 0 }, ls = out.streak || { n: 0, last: 0 };
    if (rs.last > ls.last || (rs.last === ls.last && rs.n > ls.n)) out.streak = { n: rs.n, last: rs.last };
    out.drops = Math.max(out.drops || 0, remote.drops || 0);
    out.owned = union(out.owned, remote.owned);
    out.seen = union(out.seen, remote.seen);
    out.freeze = Math.max(out.freeze || 0, remote.freeze || 0);
    out.hints = Math.max(out.hints || 0, remote.hints || 0);
    if (remote.freeHints !== undefined) out.freeHints = Math.min(out.freeHints === undefined ? 3 : out.freeHints, remote.freeHints);
    out.howto = Math.max(out.howto || 0, remote.howto || 0);
    var le = out.endless || { best: 0, runs: 0 }, re = remote.endless || {};
    out.endless = { best: Math.max(le.best || 0, re.best || 0), runs: Math.max(le.runs || 0, re.runs || 0) };
    var lw = out.weekly, rw = remote.weekly;
    if (rw && lw && rw.w === lw.w) { lw.best = minMap(lw.best, rw.best); lw.paid = lw.paid || rw.paid; }
    else if (rw && (!lw || rw.w > lw.w)) out.weekly = rw;
    // the weekly league: the same week keeps the larger tally of each source; a newer week wins
    var ll = out.league, rl = remote.league;
    if (rl && ll && rl.w === ll.w) {
      ll.daily = maxMap(ll.daily, rl.daily); ll.weekly = maxMap(ll.weekly, rl.weekly);
      ll.endless = Math.max(ll.endless || 0, rl.endless || 0); ll.pts = Math.max(ll.pts || 0, rl.pts || 0);
    } else if (rl && (!ll || rl.w > ll.w)) out.league = rl;
    out.posted = union(out.posted, remote.posted);
    return out;
  };
})(typeof window !== 'undefined' ? window : this);
