/* Liquid Gravity - rewarded ads.
 * In the Android app the bridge shows Google AdMob rewarded ads (test ads in every build
 * except the Play bundle). In a plain browser there are no ads and rewards are free.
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
    mode: function () {
      var b = B();
      if (!b || !call(function () { return b.adsAllowed(); }, false)) return 'free';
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
      if (LG.onPause) LG.onPause();
      B().showRewarded(id);
    },
    _done: function (id, r) {
      if (LG.onResume) LG.onResume();
      var f = pending[id]; if (f) f(r === 'yes' ? 'yes' : r === 'no' ? 'no' : 'none');
    },
    privacyRequired: function () { var b = B(); return !!(b && call(function () { return b.privacyOptionsRequired(); }, false)); },
    privacyOptions: function () { var b = B(); if (b) b.showPrivacyOptions(); }
  };
})(typeof window !== 'undefined' ? window : this);
