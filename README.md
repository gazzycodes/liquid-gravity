# Liquid Gravity

Turn the world. Pour the light.

A physics puzzle game for Android. Every tap turns gravity a quarter turn for the whole level. Glowing water, oil and lava pour through a maze, and you fill each cup with the right liquid in as few taps as you can.

## Install on your phone

1. Open the [Releases page](https://github.com/gazzycodes/liquid-gravity/releases) on your phone and tap the newest build.
2. Under **Assets**, tap `LiquidGravity-buildN.apk` to download it.
3. Open the download. Android asks to allow installs from your browser or Files app once; allow it, then tap **Install**.
4. Later builds install over the top and keep your progress, because every build is signed with the same key.

The app ID is `com.uruj.liquidgravity` from build 7. Builds 1 to 6 used `com.gazzycodes.liquidgravity`, so they show up as a separate app; uninstall that one.

## How to play

- Tap the **right** half of the screen to turn the world clockwise, the **left** half to turn it anticlockwise.
- Fill every glowing cup with its liquid. A cup seals itself when it is full.
- There is no tap limit. Par taps or fewer earns three stars, up to two over par earns two, and any finish earns one. Made a wrong turn? **Undo** takes back the last tap, and **Restart** (top right) starts the level fresh.
- **Hint** (the bulb at the bottom) lights up the side to tap next on a proven route. If your taps have left that route, it first steps back to where they left it. Hints are free for now.
- A level only ends early when drains have swallowed so much liquid that the cups can no longer be filled.
- **Daily drop**: one shared level a day, the same for everyone. Beat the par and share your tap count. Play it on days in a row to build a streak.
- Stars unlock new liquid colours under the palette button on the title screen.
- **No way through**: if lava and water make stone that walls a cup off from the liquid it needs (or the lava that could melt the ice or burn the wood is gone), the level ends with a calm card offering Retry and Undo. If the board sits still after par taps with cups still open, the hint and restart bar shows.
- **Looks**: pick Dark, Light or Geek (a green terminal wireframe) in Settings. The choice is saved.

The liquids follow simple rules:

| Liquid | Rule |
| --- | --- |
| Water | Heavy and quick. Cools lava into stone. |
| Oil | Lighter than water, so it floats on top. Burns in lava. |
| Lava | Slow and thick. Sets wood on fire. |

Purple drains swallow anything that touches them. Wood burns away when lava touches it, and fire spreads along the plank. Stone made from water and lava becomes a new wall. Ice is a wall until lava touches it, then it melts into water. A gate is a glowing wall in a cup's colour, and it opens when that cup is full.

## Worlds

| World | Teaches |
| --- | --- |
| Tide | Turning, routing, drains, two cups |
| Amber | Oil floats, layering, two liquids |
| Ember | Lava, burning wood, keeping oil and lava apart |
| Frost | Ice, and melting it with lava |
| Obsidian | Gates, and everything together |

Every level's par comes from the solver in `tools/solve.js`, which tries every tap sequence and lets the liquid settle after each tap.

## How it is built

- `web/` is the whole game: plain JavaScript and WebGL 2, no framework.
  - `js/sim.js`: particle fluid (double density relaxation) with per-liquid weight, thickness and friction, reactions, burning wood, drains and cups.
  - `js/render.js`: liquid drawn as soft particles into a float buffer, then a composite pass with refraction, caustics, glow, a bevelled glass and stone maze, bloom and screen ripples.
  - `js/fx.js`, `js/audio.js`: splash, steam and spark particles, and sound and per-world music made live with Web Audio.
  - `js/game.js`: screens, world map, saving, stars, undo, hints, looks, streaks, liquid colours, daily drop, haptics and sharing.
  - `js/ads.js`: the one place a rewarded ad will go later. Today `LG.ads.rewarded` just grants the hint.
  - `js/levels.js`: the level maps.
- `android/` is a thin Kotlin WebView shell that serves `web/` from the APK, with real haptics and the Android share sheet.
- `.github/workflows/android.yml` builds a signed APK on every push to `main` and publishes it as a release.

### Run it on a computer

Serve the `web` folder with any static server, for example `npx serve web`, and open it in Chrome. Use the phone emulation in DevTools for the right shape.

### Make and check levels

Most levels come from a generator. It builds random mazes from parts, screens them with a fast tile model (`tools/ca.js`), then keeps only those the real physics solver can finish and whose solution still works when the taps are timed fast or slow. Every level ships with a proven solution, so none is impossible.

```
node tools/gen.js 3 600 7 >> frost.jsonl       # 10 minutes of Frost levels, seed 7
PER=28 node tools/build_levels.js tide.jsonl frost.jsonl   # add new levels; every existing level is kept
node tools/check_tree.js 0 59 7        # every tap sequence to depth 7: the dead-end card must never show on a winnable board
node tools/check_stranded.js 0 59 4    # each solution at four tap speeds, plus random runs
node tools/solve.js all 5     # par for every level
node tools/peek.js 6 LRRL     # text picture of level 7 after the taps L R R L
```

Hand-made levels in `levels.js` stay; generated ones are marked `gen`. Every level carries its solution in `path`, which the hint button follows.

### Signing

`android/keys/sideload.jks` is a public key for sideloaded test builds only, so updates install over each other. A Google Play release needs its own private upload key, kept out of this repo.

## Later

Monetisation (rewarded hint ads, a one-time remove-ads purchase, liquid skins) comes after the mechanics feel right. The game already keeps hooks for it: the hint button calls `LG.ads.rewarded` in `web/js/ads.js`, plus a results screen and a daily share card.

## Licence

Game code © Gazzy. The Outfit font is under the SIL Open Font Licence (`web/fonts/OFL-Outfit.txt`).
