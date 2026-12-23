/* Liquid Gravity - rewarded ads.
 * In the Android app the bridge shows Google AdMob rewarded ads (test ads in every build
 * except the Play bundle). In a plain browser there are no ads and rewards are free. In the app,
 * when no ad can load, the reward is never free: it costs drops instead.
 *   LG.ads.mode()            'free' (no ads here), 'ready' (an ad can show now), 'wait' (none loaded yet)
 *   LG.ads.rewarded(p, cb)   cb('yes') watched to the end, cb('no') closed early,
 *                            cb('none') no ad could show, cb('free') no ads in this build
 */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  var B = function () { var b = root.AndroidBridge; return b && b.showRewarded ? b : null; };
  var pending = {}, nextId = 1;
  function call(f, dflt) { try { return f(); } catch (e) { return dflt; } }
  LG.ads = {
    // Only a plain browser, with no app around it, is 'free'. In the app, an ad that can't load for
    // any reason (no consent answer yet, no connection, no ad to show, an ad blocker) is just 'wait':
    // the reward then costs drops instead.
    mode: function () {
      var b = B();
      if (!b) return 'free';
      if (!call(function () { return b.adsAllowed(); }, false)) return 'wait';
      return call(function () { return b.adReady(); }, false) ? 'ready' : 'wait';
    },
    rewarded: function (placement, cb) {
      var m = this.mode();
      if (m === 'free') { cb('free'); return; }
      if (m !== 'ready') { cb('none'); return; }
      var id = nextId++, settled = false;
      var finish = function (r) { if (settled) return; settled = true; delete pending[id]; clearTimeout(t); cb(r); };
      pending[id] = finish;
      // a lost answer must never leave the game waiting
      var t = setTimeout(function () { finish('none'); }, 180000);
      if (LG.benchEvent) LG.benchEvent('ad shown for ' + placement);
      if (LG.onPause) LG.onPause();
      B().showRewarded(id);
    },
    _done: function (id, r) {
      if (LG.onResume) LG.onResume();
      if (LG.benchEvent) LG.benchEvent('ad closed: ' + r);
      var f = pending[id]; if (f) f(r === 'yes' ? 'yes' : r === 'no' ? 'no' : 'none');
    },
    privacyRequired: function () { var b = B(); return !!(b && call(function () { return b.privacyOptionsRequired(); }, false)); },
    privacyOptions: function () { var b = B(); if (b) b.showPrivacyOptions(); }
  };
})(typeof window !== 'undefined' ? window : this);
