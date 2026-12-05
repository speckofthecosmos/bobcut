#!/bin/bash
# longdmg.sh : v6 pass (2026-11-22). Two review fixes, on inputs the validator makes itself.
#  1. cut time on long files: 64x48 x264 (default B-frames) at 30 fps, 1 / 5 / 20 / 60 min, cut at frame 40 with v5 and v6
#     (pcmcut wall time, /usr/bin/time), .h264 and .aus.json byte comparison v5 vs v6, raw decode of each v6 cut compared
#     with the source's frames 40..end (ffmpeg framemd5), mux.py of both and an MP4 comparison (stss expected to differ).
#     v5 runs under `timeout 900` (plain TERM).
#  2. damaged stream: a 320x240 x264 clip of 600 frames whose slice data is overwritten in every picture except every 15th
#     (bytes from offset 12 of each slice NAL on, a fixed pseudo-random pattern), cut at N=590 and N=300 with v5 (timeout 120)
#     and v6 (timeout 120): exit code, wall time, WARNING / REFUSED lines.
# Writes work-long/ and work-damaged/, longdmg-v6.log.
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
cd "$(dirname "$0")"
export FFMPEG=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
FF=$FFMPEG; PY=$PWD/../pcm-keyframe-spike/.venv/bin/python
T5=$PWD/../pcm-keyframe-spike/snapshot-v5; T6=$PWD/tool-snapshot-v6
W=$PWD/work-long; mkdir -p $W; cd $W
for m in 1 5 20 60; do
  [ -f L$m.h264 ] || $FF -v error -y -f lavfi -i testsrc=size=64x48:rate=30 -t $((m*60)) -pix_fmt yuv420p -c:v libx264 -bsf:v h264_mp4toannexb -f h264 L$m.h264
  [ -f L$m.mp4 ] || $FF -v error -y -r 30 -i L$m.h264 -c copy L$m.mp4
done
for m in 1 5 20 60; do
  for t in v6 v5; do
    T=$([ $t = v5 ] && echo $T5 || echo $T6)
    s=$(python3 -c "import time;print(time.time())")
    timeout 900 $PY $T/pcmcut.py L$m.h264 40 ${t}_L$m.h264 > ${t}_L$m.json 2> ${t}_L$m.err; rc=$?
    e=$(python3 -c "import time;print(time.time())")
    echo "L$m $t rc $rc wall $(echo "$e - $s" | bc) pcmcut_seconds_total $(python3 -c "import json;print(json.load(open('${t}_L$m.json')).get('seconds_total'))" 2>/dev/null)"
    [ $rc = 0 ] && $PY $T/mux.py ${t}_L$m.h264 L$m.mp4 ${t}_L$m.mp4 > ${t}_L$m.mux.json 2> ${t}_L$m.mux.err
  done
  cmp -s v5_L$m.h264 v6_L$m.h264 && echo "L$m h264 identical" || echo "L$m h264 DIFFER"
  cmp -s v5_L$m.h264.aus.json v6_L$m.h264.aus.json && echo "L$m aus identical" || echo "L$m aus DIFFER"
  cmp -s v5_L$m.mp4 v6_L$m.mp4 && echo "L$m mp4 identical" || echo "L$m mp4 differ ($(cmp -l v5_L$m.mp4 v6_L$m.mp4 2>/dev/null | wc -l) bytes; sizes $(stat -f %z v5_L$m.mp4 v6_L$m.mp4 | tr '\n' ' '))"
  python3 - L$m <<'E'
import sys, os
sys.path.insert(0, '..'); import validate as V
m = sys.argv[1]
src = V.framemd5(m + '.h264')['hashes']; cut = V.framemd5('v6_' + m + '.h264')['hashes']
want = src[40:]; tail = cut[-len(want):]
print(m, 'v6 raw cut frames', len(cut), 'want', len(want), 'identical', sum(a == b for a, b in zip(tail, want)))
E
done
cd ..
W=$PWD/work-damaged; mkdir -p $W; cd $W
[ -f clean.h264 ] || $FF -v error -y -f lavfi -i testsrc2=size=320x240:rate=30 -frames:v 600 -pix_fmt yuv420p -c:v libx264 -x264-params keyint=600:scenecut=0 -bsf:v h264_mp4toannexb -f h264 clean.h264
python3 - <<'E'
import sys, random
sys.path.insert(0, '../'); import h264p
data = open('clean.h264', 'rb').read()
nals = h264p.split_annexb(data)
out, pic, dmg, rnd = bytearray(), -1, 0, random.Random(6)
for off, nal in nals:
    t = nal[0] & 31
    if t in (1, 5):
        pic += 1
        if pic % 15:
            b = bytearray(nal)
            for i in range(12, len(b)):
                b[i] = rnd.randrange(4, 256)  # never 0..3: no start code or emulation-prevention pattern is made
            nal = bytes(b); dmg += 1
    out += b'\x00\x00\x00\x01' + nal
open('damaged.h264', 'wb').write(out)
print('pictures', pic + 1, 'damaged', dmg)
E
$FF -v error -y -r 30 -i damaged.h264 -c copy damaged.mp4 2>/dev/null
echo "ffmpeg error lines decoding the damaged source: $($FF -v error -i damaged.h264 -f null - 2>&1 | wc -l)"
for N in 590 300; do
  for t in v6 v5; do
    T=$([ $t = v5 ] && echo $T5 || echo $T6)
    s=$(python3 -c "import time;print(time.time())")
    timeout 120 $PY $T/pcmcut.py damaged.h264 $N ${t}_$N.h264 > ${t}_$N.json 2> ${t}_$N.err; rc=$?
    e=$(python3 -c "import time;print(time.time())")
    echo "damaged N=$N $t rc $rc wall $(echo "$e - $s" | bc) WARNING $(/usr/bin/grep -c '^WARNING' ${t}_$N.err) REFUSED $(/usr/bin/grep -c '^REFUSED' ${t}_$N.err) | $(/usr/bin/grep -h '^WARNING\|^REFUSED' ${t}_$N.err | cut -c1-160)"
    pkill -f "[d]amaged.h264" 2>/dev/null; true
  done
done
echo "longdmg done $(date)"
