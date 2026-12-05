#!/bin/bash
# readmefig.sh : v6 pass (2026-11-22). Measures the README's untraced figures with the pinned v6 snapshot and ffmpeg:
#  - time per cut (pcmcut and mux wall time) on a 10-second 1920x1080 x264-default clip with AAC, 6 cut points;
#  - raw-picture size and bytes added per cut at 854x480, 1280x720, 1920x1080, 3840x2160 (x264 defaults, 10 s, 30 fps,
#    6 cut points each), from the tool's .aus.json (bytes of the synthesized access units, and the cut's raw stream size
#    minus the source's bytes of the access units it copies) and the MP4 size;
#  - a 1280x720 x264 clip with ref=16 (the README's "up to 16 ... 22 MB at 720p");
#  - D under --match-implicit-priming with --audio-preroll=1/2 on the implicit-priming source (README: D < two packets).
# Everything to work-readme/ and readmefig-v6.log.
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
cd "$(dirname "$0")"
export FFMPEG=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
FF=$FFMPEG; PY=$PWD/../pcm-keyframe-spike/.venv/bin/python; T=$PWD/tool-snapshot-v6; H=$PWD
W=$PWD/work-readme; mkdir -p $W; cd $W
mk() {  # name size extra-x264-params
  [ -f $1.mp4 ] || $FF -v error -y -f lavfi -i testsrc2=size=$2:rate=30 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 10 \
      -pix_fmt yuv420p -c:v libx264 ${3:+-x264-params $3} -c:a aac -shortest $1.mp4
  [ -f $1.h264 ] || $FF -v error -y -i $1.mp4 -map 0:v:0 -c copy -bsf:v h264_mp4toannexb -f h264 $1.h264
}
mk p480 854x480; mk p720 1280x720; mk p1080 1920x1080; mk p2160 3840x2160; mk p720r16 1280x720 ref=16
for c in p480 p720 p1080 p2160 p720r16; do
  for N in 17 47 101 173 251 290; do
    s=$(python3 -c "import time;print(time.time())")
    $PY $T/pcmcut.py $c.h264 $N ${c}_$N.h264 > ${c}_$N.json 2> ${c}_$N.err; rc=$?
    m=$(python3 -c "import time;print(time.time())")
    $PY $T/mux.py ${c}_$N.h264 $c.mp4 ${c}_$N.mp4 > ${c}_$N.mux.json 2> ${c}_$N.mux.err; rc2=$?
    e=$(python3 -c "import time;print(time.time())")
    python3 - $c $N $rc $rc2 $s $m $e <<'E'
import json, sys, os
sys.path.insert(0, '..'); import h264p
c, N, rc, rc2, s, m, e = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4], *map(float, sys.argv[5:])
a = json.load(open(f'{c}_{N}.h264.aus.json')); j = json.load(open(f'{c}_{N}.json'))
nsyn = a['synthesized_aus']; ab = a['au_bytes']
syn = sum(ab[:nsyn]) + sum(ab[k] for k in a['pcm_after_aus'])
# source bytes of the copied access units: the source AU with the same display index (h264p, own parser)
nals, pics, sps, _, _ = h264p.parse_stream(open(f'{c}.h264', 'rb').read()); h264p.display_order(pics, sps)
data = open(f'{c}.h264', 'rb').read()
nal_off = [o for o, _ in h264p.split_annexb(data)]
starts = [nal_off[p['first_nal']] - 4 for p in pics] + [len(data)]
srcbytes = {p['disp']: starts[k + 1] - starts[k] for k, p in enumerate(pics)}
copied = [d for k, (_, d) in enumerate(a['aus']) if k >= nsyn and k not in a['pcm_after_aus'] and d is not None]
added = os.path.getsize(f'{c}_{N}.h264') - sum(srcbytes[d] for d in copied)
pcm = [ab[k] for k in range(nsyn) if ab[k] > 10000]
print(f'{c} N={N} rc={rc}/{rc2} pcmcut_s={m - s:.2f} mux_s={e - m:.2f} pcm_pictures={len(pcm)} pcm_bytes_each={sorted(set(pcm))} '
      f'synth_bytes={syn} added_vs_source={added} mp4={os.path.getsize(f"{c}_{N}.mp4") if os.path.exists(f"{c}_{N}.mp4") else None} '
      f'types={j.get("synthesized_types")} max_refs={j.get("max_refs")} level={j.get("level")}', flush=True)
E
  done
done
echo "src sizes: $(stat -f '%N %z' *.mp4 | /usr/bin/grep -v _ | tr '\n' ' ')"
# D bound under --audio-preroll (implicit-priming source, N=1..11)
for p in 0 1 2; do
  for N in 1 3 5 7 9 11; do
    $PY $T/pcmcut.py $H/src/r_thezerotheorem_cut.h264 $N zt_$N.h264 > /dev/null 2>&1
    $PY $T/mux.py zt_$N.h264 $H/dl/fate2/h264_thezerotheorem-cut.mp4 zt_${N}_p$p.mp4 --match-implicit-priming $([ $p -gt 0 ] && echo --audio-preroll=$p) > zt_${N}_p$p.json 2> zt_${N}_p$p.err
    echo "preroll=$p N=$N rc=$? D_ms=$(python3 -c "import json;d=json.load(open('zt_${N}_p$p.json')).get('first_picture_held_seconds');print(round(d*1000,3) if d is not None else None)")"
  done
done
echo "readmefig done $(date)"
