#!/bin/sh
# The dead-end card check that runs before every release: the "No way through" card must
# never show on a board that can still be won. Covers all main levels, the endless pool
# (which daily, weekly and endless draw from), level-maker share codes, the Surprise me pool and the coach game over, plus the how-to-play demos.
# Usage: sh tools/check_release.sh [outdir]   (takes a couple of hours on 4 cores)
set -e
cd "$(dirname "$0")/.."
OUT=${1:-/tmp/lg-release-check}
mkdir -p "$OUT"
N=$(node -e "console.log(require('./web/js/levels.js').length - 1)")
E=$(node -e "console.log(require('./web/js/endless.js').length - 1)")
A=$((N / 3)); B=$((2 * N / 3))
node tools/check_tree.js 0 $A 7 > "$OUT/m1.log" 2>&1 &
node tools/check_tree.js $((A + 1)) $B 7 > "$OUT/m2.log" 2>&1 &
node tools/check_tree.js $((B + 1)) $N 7 > "$OUT/m3.log" 2>&1 &
LEVELS=web/js/endless.js node tools/check_tree.js 0 $E 6 > "$OUT/e.log" 2>&1 &
wait
SP=$(node -e "console.log(require('./tools/surprise_defs.js').length - 1)")
LEVELS=tools/surprise_defs.js node tools/check_tree.js 0 $SP 6 > "$OUT/sp.log" 2>&1 &
node tools/check_stranded.js 0 $N > "$OUT/s.log" 2>&1
node tools/check_codes.js 12 > "$OUT/codes.log" 2>&1
node tools/check_demos.js > "$OUT/demos.log" 2>&1
node tools/check_autoplay.js > "$OUT/autoplay.log" 2>&1
C1=$((N / 4)); C2=$((N / 2)); C3=$((3 * N / 4))
node tools/check_coach.js 0 $C1 > "$OUT/coach1.log" 2>&1 &
node tools/check_coach.js $((C1 + 1)) $C2 > "$OUT/coach2.log" 2>&1 &
node tools/check_coach.js $((C2 + 1)) $C3 > "$OUT/coach3.log" 2>&1 &
node tools/check_coach.js $((C3 + 1)) $N > "$OUT/coach4.log" 2>&1 &
wait
LEVELS=tools/surprise_defs.js node tools/check_coach.js 0 $((SP / 2)) > "$OUT/coach5.log" 2>&1 &
LEVELS=tools/surprise_defs.js node tools/check_coach.js $((SP / 2 + 1)) $SP > "$OUT/coach6.log" 2>&1 &
# endless boards are big and each verdict takes minutes, so every 4th board (staggered)
STRIDE=4 LEVELS=web/js/endless.js node tools/check_coach.js 0 $E > "$OUT/coach7.log" 2>&1 &
STRIDE=4 LEVELS=web/js/endless.js node tools/check_coach.js 2 $E > "$OUT/coach8.log" 2>&1 &
wait
FAST=$(grep "ON ROUTE FLAG" "$OUT/s.log" | awk '{print $4}' | sort -un | tr '\n' ' ')
node tools/check_fastcards.js $FAST > "$OUT/fast.log" 2>&1
echo "main and endless (falseEnds must be 0):"; tail -qn1 "$OUT"/m?.log "$OUT/e.log" "$OUT/sp.log"
echo "stranded (refuted must be 0):"; tail -n1 "$OUT/s.log"
echo "cards from tapping the route too fast (wrong must be 0):"; tail -n1 "$OUT/fast.log"
echo "share codes (codeFail, replayFail, cardOff must be 0):"; tail -n1 "$OUT/codes.log"
echo "how-to-play demos (failed must be 0):"; tail -n1 "$OUT/demos.log"
echo "Surprise replays (fail must be 0):"; tail -n1 "$OUT/autoplay.log"
echo "coach game overs and no-way-in-N bars (wrongGameOver and wrongFar must be 0):"; tail -qn1 "$OUT"/coach?.log
