/* Liquid Gravity - colours and chapter themes */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};

  LG.FLUID_COLORS = {
    water: { light: [0.36, 0.86, 1.0], deep: [0.02, 0.26, 0.74], ui: '#5ee0ff' },
    oil: { light: [1.0, 0.84, 0.36], deep: [0.74, 0.4, 0.03], ui: '#ffc74a' },
    lava: { light: [1.0, 0.6, 0.12], deep: [0.5, 0.06, 0.02], ui: '#ff6a2b' }
  };
  var F = LG.FLUID_COLORS;
  LG.FLUID_COLORS_FLAT = new Float32Array([].concat(F.water.light, F.water.deep, F.oil.light, F.oil.deep, F.lava.light, F.lava.deep));
  LG.cupColor = function (fluid) {
    if (fluid === 0) return F.water.light;
    if (fluid === 1) return F.oil.light;
    if (fluid === 2) return F.lava.light;
    return [0.85, 0.8, 1.0];
  };
  LG.cupCss = function (fluid) {
    return fluid === 0 ? F.water.ui : fluid === 1 ? F.oil.ui : fluid === 2 ? F.lava.ui : '#e4dcff';
  };

  // looks picked in settings: index matches renderer.look
  LG.LOOKS = [
    { id: 'dark', name: 'Dark' },
    { id: 'light', name: 'Light' },
    { id: 'geek', name: 'Geek' }
  ];
  LG.GEEK_GREEN = [0.24, 1.0, 0.54];

  function hex(h) { return [parseInt(h.substr(1, 2), 16) / 255, parseInt(h.substr(3, 2), 16) / 255, parseInt(h.substr(5, 2), 16) / 255]; }

  LG.THEMES = [
    { name: 'Tide', sub: 'Water', bgA: hex('#071433'), bgB: hex('#02040d'), accent: hex('#2fd8ff'), wall: hex('#1a2a4a'), rim: hex('#8ff0ff'), css: '#2fd8ff', chord: [146.83, 220.0, 277.18, 329.63] },
    { name: 'Amber', sub: 'Oil floats', bgA: hex('#1d0f2b'), bgB: hex('#05030a'), accent: hex('#ffb347'), wall: hex('#2c2140'), rim: hex('#ffd99a'), css: '#ffb347', chord: [130.81, 196.0, 246.94, 329.63] },
    { name: 'Ember', sub: 'Lava and wood', bgA: hex('#2a0b0b'), bgB: hex('#070203'), accent: hex('#ff5a2a'), wall: hex('#2e1f22'), rim: hex('#ffb08a'), css: '#ff6a3a', chord: [110.0, 164.81, 220.0, 261.63] },
    { name: 'Frost', sub: 'Lava melts ice', bgA: hex('#0a1a2e'), bgB: hex('#02060c'), accent: hex('#9fe8ff'), wall: hex('#1c2c40'), rim: hex('#dff7ff'), css: '#9fe8ff', chord: [98.0, 146.83, 196.0, 246.94] },
    { name: 'Obsidian', sub: 'Gates', bgA: hex('#160a2e'), bgB: hex('#03020a'), accent: hex('#c66bff'), wall: hex('#241c3a'), rim: hex('#e2b8ff'), css: '#c66bff', chord: [87.31, 130.81, 174.61, 207.65] },
    { name: 'Salt', sub: 'Water wears salt away', bgA: hex('#26101f'), bgB: hex('#070308'), accent: hex('#ff8fc8'), wall: hex('#33202e'), rim: hex('#ffd3e8'), css: '#ff8fc8', chord: [123.47, 185.0, 246.94, 311.13] },
    { name: 'Crucible', sub: 'Everything at once', bgA: hex('#16180a'), bgB: hex('#040402'), accent: hex('#d8f24a'), wall: hex('#262818'), rim: hex('#f2ffb4'), css: '#d8f24a', chord: [82.41, 123.47, 164.81, 196.0] }
  ];

  // Water colours unlocked with stars (later: also sold as cosmetics)
  LG.SKINS = [
    { id: 'classic', name: 'Classic', stars: 0, light: [0.36, 0.86, 1.0], deep: [0.02, 0.26, 0.74], ui: '#5ee0ff' },
    { id: 'lagoon', name: 'Lagoon', stars: 12, light: [0.4, 1.0, 0.82], deep: [0.0, 0.36, 0.42], ui: '#5effd2' },
    { id: 'neon', name: 'Neon', stars: 30, light: [1.0, 0.45, 0.9], deep: [0.36, 0.04, 0.6], ui: '#ff6ae6' },
    { id: 'toxic', name: 'Toxic', stars: 55, light: [0.7, 1.0, 0.25], deep: [0.08, 0.38, 0.04], ui: '#b8ff40' },
    { id: 'royal', name: 'Royal', stars: 85, light: [0.62, 0.6, 1.0], deep: [0.12, 0.06, 0.6], ui: '#9b96ff' },
    { id: 'gold', name: 'Liquid gold', stars: 120, light: [1.0, 0.92, 0.55], deep: [0.55, 0.36, 0.05], ui: '#ffe27a' },
    // bought with drops earned in play (no real money)
    { id: 'sakura', name: 'Sakura', price: 60, light: [1.0, 0.72, 0.86], deep: [0.62, 0.12, 0.4], ui: '#ffb8dc' },
    { id: 'arctic', name: 'Arctic', price: 120, light: [0.9, 0.98, 1.0], deep: [0.3, 0.5, 0.75], ui: '#e6f8ff' },
    { id: 'plasma', name: 'Plasma', price: 200, light: [0.75, 0.55, 1.0], deep: [0.25, 0.02, 0.55], ui: '#c08cff' },
    { id: 'sunset', name: 'Sunset', price: 300, light: [1.0, 0.62, 0.45], deep: [0.6, 0.1, 0.3], ui: '#ff9e73' },
    { id: 'void', name: 'Void', price: 450, light: [0.6, 0.66, 0.78], deep: [0.03, 0.03, 0.08], ui: '#8c96b2' },
    { id: 'aurora', name: 'Aurora', price: 600, light: [0.4, 1.0, 0.7], deep: [0.15, 0.1, 0.55], ui: '#6effb4' }
  ];
  LG.SKINS.forEach(function (k) { k.stars = k.stars || 0; });
  LG.setSkin = function (id) {
    var sk = LG.SKINS.filter(function (k) { return k.id === id; })[0] || LG.SKINS[0];
    F.water.light = sk.light; F.water.deep = sk.deep; F.water.ui = sk.ui;
    LG.FLUID_COLORS_FLAT.set([].concat(F.water.light, F.water.deep), 0);
    return sk;
  };
})(window);
