#!/bin/bash
# Chromium (WebCodecs) decode of the level/profile variants; run through quiet-space.
cd "$(dirname "$0")"
E=lossless-cut/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron
for t in l51 l62 p110; do
  H=$(python3 -c "import json; print(json.load(open('work/lv_$t.json'))['hidden'])")
  for a in prefer-software prefer-hardware; do
    echo "$t $a $($E chromium/main.cjs "$PWD/work/orig_a_cabac_r1.h264" "$PWD/work/lv_$t.h264" 45 "$H" $a 2>/dev/null | tail -1)"
  done
done
