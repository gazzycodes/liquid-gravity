#!/bin/sh
# The dead-end card check that runs before every release: the "No way through" card must
# never show on a board that can still be won. Covers all main levels, the endless pool
# (which daily, weekly and endless draw from) and level-maker share codes, plus the how-to-play demos.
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
node tools/check_stranded.js 0 $N > "$OUT/s.log" 2>&1
node tools/check_codes.js 12 > "$OUT/codes.log" 2>&1
node tools/check_demos.js > "$OUT/demos.log" 2>&1
FAST=$(grep "ON ROUTE FLAG" "$OUT/s.log" | awk '{print $4}' | sort -un | tr '\n' ' ')
node tools/check_fastcards.js $FAST > "$OUT/fast.log" 2>&1
echo "main and endless (falseEnds must be 0):"; tail -qn1 "$OUT"/m?.log "$OUT/e.log"
echo "stranded (refuted must be 0):"; tail -n1 "$OUT/s.log"
echo "cards from tapping the route too fast (wrong must be 0):"; tail -n1 "$OUT/fast.log"
echo "share codes (codeFail, replayFail, cardOff must be 0):"; tail -n1 "$OUT/codes.log"
echo "how-to-play demos (failed must be 0):"; tail -n1 "$OUT/demos.log"
