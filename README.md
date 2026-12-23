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
- **Hint** (the bulb at the bottom) lights up the side to tap next on a proven route. If your taps have left that route, it first steps back to where they left it. A hint costs no tap: your own tap counts like any other. The first hint on a level asks for a short rewarded ad or 20 drops (every player starts with 3 free ones), and then hints are open until you finish or leave that level. If no ad can load (no connection, no ad to show, or an ad blocker), the ad button turns off with a note and the hint costs 20 drops; nothing is given free in the app, and an ad that fails to open costs nothing. A small badge on the bulb shows what the next hint costs (FREE, AD, 20 DROPS, or −1 tap in endless).
- A level only ends early when drains have swallowed so much liquid that the cups can no longer be filled. If the board can no longer be won any other way (stone from water and lava sealing the route, say), a calm "No way through" card offers Undo and Restart.
- **Daily drop**: one shared level a day, the same for everyone. Beat the par and share your tap count. Play it on days in a row to build a streak.
- **Endless**: solver-checked levels back to back, getting harder as you go. You start with 5 spare taps. Every tap over par spends one, beating par earns one back (up to 9), and a dead end costs 2. A hint costs 1 spare tap. The run ends when the spares run out; once per run a short ad buys 3 more spare taps. Your best run is saved.
- **How to play**: the first launch shows four short cards with looping in-game demos (turning, filling cups, par and stars, what to do when stuck). Settings > How to play shows them again. Each new element's card also plays a live demo.
- **Level maker** (the pencil button on the title screen): paint a 16 by 16 room with walls, water, oil, lava, drains, wood, ice, salt and glass, and place up to three cups. The **Cup** tool stamps a ready glass cup; the arrows pick its open side, and a cup that would face a wall turns to an open side by itself. Cup numbers only tell cups apart. Faint drops preview where the liquid settles before any tap. **Surprise me** opens a board from a pool the solver has already proven (`js/surprise.js`, made by `tools/build_surprise.js` from generator output), plays its solution, and leaves it ready to change. A first-time help card and four working examples (**Start from an example**) show the idea, and when **Check** finds no route it says why in plain words (a cup open on too many sides, a cup closed in, not enough liquid, how full the best try got). **Check** runs the solver up to 7 taps deep, and only a level with a proven route gets a share code (`LG-...`). The code carries the route, so the game replays it before a friend plays the level, and a broken or edited code is refused.
- **Weekly challenge**: five harder levels, the same for everyone from Monday to Sunday. Finish all five for 60 drops.
- **Worlds open with stars**: finishing a world's last level opens the next one once you hold enough stars (about half of what the earlier worlds hold). The results card and the world map show how many more you need.
- **Drops** are earned in play: 5 for each new star, 10 for the daily drop, 5 for each weekly level and 60 for the whole week, 1 for each level in an endless run, and streak bonuses on days 3, 7, 14 and 30. Spend them in the **Shop** (the drop button on the title screen) on liquid colours and streak freezes. Some colours open with stars instead. There is no real money in the game yet.
- **Slow-motion replay**: a 3-star win keeps the last few seconds of the pour. Watch it at half speed from the results card and share it as a GIF.
- **New elements** (drains, oil, lava, stone, wood, ice, salt, gates) get a short card the first time a board has them.
- **Streak freeze**: you start with one, and you can hold two. If you miss a day of the daily drop, a freeze keeps the streak going. Every 7-day streak earns one back.
- **The coach and game over**: each time the liquid settles after a tap, a solver in a Web Worker (`js/coach.js`, `js/coachworker.js`) looks for a way to win from the board exactly as it stands. Fire and steam roll dice, so it searches the same board under 3 different rolls. The hint bulb uses the way it finds, so hints keep working off the level's own route and at any tap speed (the bulb waits for the liquid to settle, with a turning ring while it waits). The level ends with **No way through** only when, under every roll, every board reachable from here was tried and none wins; the card's main button goes **Back N taps** to the last board the coach proved could still be won. When the search runs out of room first, nothing ends: the Stuck bar says *No way in the next N taps* with the same Back button. `node tools/check_coach.js` plays every level into stuck spots and checks every verdict with an exact search that merges no boards (wrongGameOver and wrongFar must be 0).
- **No way through**: if lava and water make stone that walls a cup off from the liquid it needs (or the lava that could melt the ice or burn the wood is gone), the level ends with a calm card offering Retry and Undo. If the board sits still after par taps with cups still open, the hint and restart bar shows.
- **Looks**: pick Dark, Light or Geek (a green terminal wireframe) in Settings. The choice is saved.

The liquids follow simple rules:

| Liquid | Rule |
| --- | --- |
| Water | Heavy and quick. Cools lava into stone. |
| Oil | Lighter than water, so it floats on top. Burns in lava. |
| Lava | Slow and thick. Sets wood on fire. |

Purple drains swallow anything that touches them. Pink salt is a wall until water has soaked it for about a second, then it dissolves. Wood burns away when lava touches it, and fire spreads along the plank. Stone made from water and lava becomes a new wall. Ice is a wall until lava touches it, then it melts into water. A gate is a glowing wall in a cup's colour, and it opens when that cup is full.

## Worlds

191 levels in seven worlds, every one finished by the solver and every dead-end card tested seven taps deep.

| World | Teaches |
| --- | --- |
| Tide | Turning, routing, drains, two cups |
| Amber | Oil floats, layering, two liquids |
| Ember | Lava, burning wood, keeping oil and lava apart |
| Frost | Ice, and melting it with lava |
| Obsidian | Gates, and everything together |
| Salt | Water wears salt away; oil and lava don't |
| Crucible | Every liquid and every material at once |

Every level's par comes from the solver in `tools/solve.js`, which tries every tap sequence and lets the liquid settle after each tap.

## How it is built

- `web/` is the whole game: plain JavaScript and WebGL 2, no framework.
  - `js/sim.js`: particle fluid (double density relaxation) with per-liquid weight, thickness and friction, reactions, burning wood, drains and cups.
  - `js/render.js`: liquid drawn as soft particles into a float buffer, then a composite pass with refraction, caustics, glow, a bevelled glass and stone maze, bloom and screen ripples.
  - `js/fx.js`, `js/audio.js`: splash, steam and spark particles, and sound and per-world music made live with Web Audio.
  - `js/maker.js`, `js/solver.js`, `js/solveworker.js`: the level maker, share codes and the solver it uses.
  - `js/demo.js`: the small looping demos used by How to play and the new-element cards (`node tools/check_demos.js` checks each one does what its card says).
  - `js/replay.js`: the slow-motion replay and the GIF it shares.
  - `js/game.js`: screens, world map, saving, stars, undo, hints, looks, streaks, liquid colours, daily drop, haptics and sharing.
  - `js/ads.js`: rewarded ads through the Android bridge (`android/.../Ads.kt`, Google AdMob). In a plain browser there are no ads and rewards are free.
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

`android/keys/sideload.jks` is a public key for sideloaded test builds only, so updates install over each other. A Google Play release needs its own private upload key, kept out of this repo. When the repository has the Actions secrets `UPLOAD_KEYSTORE_B64` (the .jks file in base64), `UPLOAD_STORE_PASSWORD` and `UPLOAD_KEY_ALIAS`, the Android build also makes a Play bundle (`.aab`, the `play` build type) signed with that key and prints its SHA-1 and SHA-256 in the job summary. The sideload APK keeps the public key.

## Sign-in, cloud save and leaderboards

Settings and the **Leaders** button on the title screen offer **Sign in with Google** (Firebase Auth through Android's Credential Manager, `android/app/src/main/java/com/uruj/liquidgravity/Cloud.kt`). Once signed in, progress is backed up to Firestore a few seconds after it changes, and a new phone joins its progress with the cloud copy (more stars, fewer taps and more levels open win; sound and looks stay per phone). The **League** tab comes first: one board for the week, starting fresh every Monday. Points come from what players do anyway: a finished daily drop or weekly level (20, plus 10 per star; a better result later adds only the difference), each new best endless run this week (5 per level), new stars on the levels (10 each) and the first win of each world's boss (50). Behind it are three more boards: today's daily drop (fewest taps), this week's five weekly levels together (fewest taps) and the best endless run (most levels). Only the player's first name is shown, and only signed-in players can read the boards.

`android/app/google-services.json` is the Firebase app config. It is not a secret: what protects the data are the database rules in `firestore.rules`, which let each player read and write only their own save and their own row on each board, and only accept a score that beats the old one. Paste them into Firebase console > Firestore Database > Rules and publish. The rules also let a player delete their own scores and save: **Settings > Delete my account and scores** removes their rows on every board they posted to, their cloud backup and their sign-in account (Google sometimes asks them to sign in once more first). Progress on the phone stays. Before launch, turn on App Check with Play Integrity so only the real app can write scores.

## Testing sign-in, cloud save, leaderboards and ads on a phone

1. **Sign-in**: Settings > Sign in with Google. The button reads *Signing in…* with a spinner, then Settings says *Signed in as (your name)*. Cancel the Google sheet once: a note says sign-in was cancelled and the button comes back.
2. **Cloud save**: back on the title, the cloud badge next to your stars shows *Saving* then *Saved*. Win a level: it goes *Saving* then *Saved* again, and Settings says when it last backed up. Turn on flight mode and win a level: the badge says *Offline*, and the backup goes through once you are back online.
3. **Leaderboards**: Leaders shows a spinner while loading, then the board. Finish a daily drop: the result card says your score was sent, and Leaders shows *Your best…*. With flight mode on, Leaders says it can't load and offers **Retry**.
4. **Test ads**: on a level with no free hints left, tap the bulb and choose the ad. The button reads *Opening the ad…* while it loads, then a Google test ad plays and the hint shows. In endless, after a run ends, **Continue** plays a test ad for 3 spare taps.
5. **Level maker**: **Surprise me** plays a board's solution by itself, then hands it to you. **Check** shows a spinner and a percentage while it works.

## Battery

Menus that cover the board draw nothing. The title screen draws at full speed while you use it and eases down to 30 frames a second after 20 seconds alone, and a board where nothing moves drops to 20 until the next tap. On 90, 120 and 144 Hz screens the game draws a frame only when the physics has moved (60 times a second), so a fast screen doesn't do two or three times the work.

Sharpness follows how fast the phone really draws: only full-speed frames count. A phone that keeps missing frames steps down a quarter step at a time and steps back up once it has room again; a size it had to leave twice isn't tried again until the next launch. The menu and the boards keep their own sharpness, so a slow menu never blurs the levels. After each step down the game checks that frames really got quicker; if they didn't, pixels weren't the problem, so it goes back to the sharper size and stays there.

The frosted glass behind the menu tiles, top pills, round buttons and the in-game buttons is drawn by the game's own graphics pass (render.js): each frame the game notes where those buttons are, shrinks and blurs the finished scene, and shows it through them. The browser's own live blur would redo every button over the moving board on every frame; the menu has 12 of them. Cards and pop-ups keep the browser blur, since they cover other page content. The sky (gradient and aurora) is worked out once per 4x4 pixels and smoothed, which matches per-pixel to within a shade of 1 in 255; the stars are still per pixel.

**Settings > Show frame rate** puts a small readout in the corner: frames a second, the screen's refresh rate as Android reports it (and the highest it supports), the sharpness in use, then the time per frame spent on physics, drawing (the game's own work to send the picture), the buttons' canvas, the graphics chip (where the phone allows measuring it) and the rest (the browser putting the page together). With the readout on, two speed-test switches appear under it: **Old glass blur** puts back the browser's live blur, and **Pause title animations** stops the logo shine and float and the Play button glow, so a pair of screenshots shows what each costs. Glows and shines on buttons run a few times when a screen opens and then rest, and screens that are hidden never animate.

## Later

Rewarded ads use Google AdMob. Every build except the Play bundle uses Google's own test ad unit, so sideloaded builds only ever show test ads. The real app and rewarded unit ids live only in the `play` build type in `android/app/build.gradle.kts`. Consent goes through Google's User Messaging Platform; where it is required (EEA, UK), Settings shows **Privacy choices for ads**. Before launch: set up the consent message in AdMob, add `app-ads.txt` on the developer website, and declare ad ID use in Play Console. A one-time remove-ads purchase comes later.

## Licence

Game code © Gazzy. The Outfit font is under the SIL Open Font Licence (`web/fonts/OFL-Outfit.txt`).
