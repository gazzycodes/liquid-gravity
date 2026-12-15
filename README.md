# Liquid Gravity

Turn the world. Pour the light.

A physics puzzle game for Android. Every tap turns gravity a quarter turn for the whole level. Glowing water, oil and lava pour through a maze, and you fill each cup with the right liquid in as few taps as you can.

## Install on your phone

1. Open the [Releases page](https://github.com/gazzycodes/liquid-gravity/releases) on your phone and tap the newest build.
2. Under **Assets**, tap `LiquidGravity-buildN.apk` to download it.
3. Open the download. Android asks to allow installs from your browser or Files app once; allow it, then tap **Install**.
4. Later builds install over the top and keep your progress, because every build is signed with the same key.

## How to play

- Tap the **right** half of the screen to turn the world clockwise, the **left** half to turn it anticlockwise.
- Fill every glowing cup with its liquid. A cup seals itself when it is full.
- Finish in par taps or fewer for three stars.
- **Daily drop**: one shared level a day, the same for everyone. Beat the par and share your tap count.

The liquids follow simple rules:

| Liquid | Rule |
| --- | --- |
| Water | Heavy and quick. Cools lava into stone. |
| Oil | Lighter than water, so it floats on top. Burns in lava. |
| Lava | Slow and thick. Sets wood on fire. |

Purple drains swallow anything that touches them. Wood burns away when lava touches it, and fire spreads along the plank. Stone made from water and lava becomes a new wall.

## Worlds

| World | Levels | Teaches |
| --- | --- | --- |
| Tide | 1 to 4 | Turning, routing, drains, two cups |
| Amber | 5 to 7 | Oil floats, layering, two liquids |
| Ember | 8 to 10 | Lava, burning wood, keeping oil and lava apart |
| Obsidian | 11 to 12 | Everything together |

Every level's par comes from the solver in `tools/solve.js`, which tries every tap sequence and lets the liquid settle after each tap.

## How it is built

- `web/` is the whole game: plain JavaScript and WebGL 2, no framework.
  - `js/sim.js`: particle fluid (double density relaxation) with per-liquid weight, thickness and friction, reactions, burning wood, drains and cups.
  - `js/render.js`: liquid drawn as soft particles into a float buffer, then a composite pass with refraction, caustics, glow, a bevelled glass and stone maze, bloom and screen ripples.
  - `js/fx.js`, `js/audio.js`: splash, steam and spark particles, and sound made live with Web Audio.
  - `js/game.js`: screens, saving, stars, daily drop, haptics and sharing.
  - `js/levels.js`: the level maps.
- `android/` is a thin Kotlin WebView shell that serves `web/` from the APK, with real haptics and the Android share sheet.
- `.github/workflows/android.yml` builds a signed APK on every push to `main` and publishes it as a release.

### Run it on a computer

Serve the `web` folder with any static server, for example `npx serve web`, and open it in Chrome. Use the phone emulation in DevTools for the right shape.

### Check the levels

```
node tools/solve.js all 5     # par for every level
node tools/peek.js 6 LRRL     # text picture of level 7 after the taps L R R L
```

### Signing

`android/keys/sideload.jks` is a public key for sideloaded test builds only, so updates install over each other. A Google Play release needs its own private upload key, kept out of this repo.

## Later

Monetisation (rewarded hint ads, a one-time remove-ads purchase, liquid skins) comes after the mechanics feel right. The game already keeps hooks for it: hints, a results screen and a daily share card.

## Licence

Game code © Gazzy. The Outfit font is under the SIL Open Font Licence (`web/fonts/OFL-Outfit.txt`).
