/* Liquid Gravity - the spot for ads later.
 * Hints call LG.ads.rewarded(placement, cb). Today every hint is free, so cb(true) runs at once.
 * When a rewarded ad network is added, show the ad here and call cb(true) only if it was watched
 * to the end, cb(false) if it was closed early or failed to load.
 */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};
  LG.ads = {
    enabled: false,
    rewarded: function (placement, cb) { cb(true); }
  };
})(typeof window !== 'undefined' ? window : this);
