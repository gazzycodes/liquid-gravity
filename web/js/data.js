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

  function hex(h) { return [parseInt(h.substr(1, 2), 16) / 255, parseInt(h.substr(3, 2), 16) / 255, parseInt(h.substr(5, 2), 16) / 255]; }

  LG.THEMES = [
    { name: 'Tide', bgA: hex('#071433'), bgB: hex('#02040d'), accent: hex('#2fd8ff'), wall: hex('#1a2a4a'), rim: hex('#8ff0ff'), css: '#2fd8ff', chord: [146.83, 220.0, 277.18, 329.63] },
    { name: 'Amber', bgA: hex('#1d0f2b'), bgB: hex('#05030a'), accent: hex('#ffb347'), wall: hex('#2c2140'), rim: hex('#ffd99a'), css: '#ffb347', chord: [130.81, 196.0, 246.94, 329.63] },
    { name: 'Ember', bgA: hex('#2a0b0b'), bgB: hex('#070203'), accent: hex('#ff5a2a'), wall: hex('#2e1f22'), rim: hex('#ffb08a'), css: '#ff6a3a', chord: [110.0, 164.81, 220.0, 261.63] },
    { name: 'Obsidian', bgA: hex('#160a2e'), bgB: hex('#03020a'), accent: hex('#c66bff'), wall: hex('#241c3a'), rim: hex('#e2b8ff'), css: '#c66bff', chord: [123.47, 185.0, 246.94, 293.66] }
  ];
})(window);
