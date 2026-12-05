#!/bin/bash
# Minimal reproducers for the failure classes found by the independent check of pcmcut.py.
# usage: repro.sh CLASS   (A..F); inputs come from gen.sh (src/s*.h264) and the FATE conformance suite (src/c_*.h264,
# downloaded from https://fate-suite.ffmpeg.org/h264-conformance/ into dl/conf and copied to src/ with a c_ prefix).
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
cd "$(dirname "$0")"
S=../pcm-keyframe-spike; PY=$S/.venv/bin/python; FF=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
O=work/repro; mkdir -p $O
md5s() { $FF -v error -i "$1" -f framemd5 - | grep -v '^#' | awk -F', *' '{print $6}'; }
case "${1:-}" in
A) # B picture kept after the cut whose colocated picture (RefPicList1[0]) was replaced by PCM -> wrong frames, every decoder
   $PY $S/pcmcut.py src/c_CABA3_Sony_C.h264 1 $O/A.h264 && $PY $S/mux.py $O/A.h264 src/c_CABA3_Sony_C.mp4 $O/A.mp4
   diff <(md5s src/c_CABA3_Sony_C.mp4 | tail -n +2) <(md5s $O/A.mp4) | head ;;   # differs at display 4 and 5
B) # long-term refs / MMCO 2-6 after the cut are not refused -> ffmpeg software decode of the output never terminates
   $PY $S/pcmcut.py src/c_MR4_TANDBERG_C.h264 1 $O/B.h264 && echo "pcmcut accepted it (exit 0)"
   $FF -v warning -i $O/B.h264 -f null - 2>&1 | sort | uniq -c | sort -rn | head -3   # decodes with missing-reference errors
   $FF -v warning -err_detect explode -i $O/B.h264 -f framemd5 - >/dev/null 2>&1 & p=$!; sleep 20; kill -0 $p 2>/dev/null && { echo "ffmpeg still running after 20 s"; kill -9 $p; } ;;
C) # filler-data NAL units (x264 nal-hrd=cbr) -> uncaught AssertionError (NAL count mismatch), not a clean refusal
   $PY $S/pcmcut.py src/s21_nalhrd_cbr.h264 45 $O/C.h264 ;;
D) # raw Annex B output: ffmpeg reorder heuristic drops/reorders frames (no VUI num_reorder_frames); the MP4 is fine
   $PY $S/pcmcut.py src/a01_avconvert_highest.h264 3 $O/D.h264 >/dev/null
   echo "frames: src $(md5s src/a01_avconvert_highest.h264 | wc -l)  cut $(md5s $O/D.h264 | wc -l) (expected 87 + 2 hidden)" ;;
E) # cut frame displayed before the synthesized IDR (leading picture): ffmpeg edit-list warning, and a plain
   # ffmpeg -c copy remux of the output MP4 is undecodable (ffmpeg error, AVFoundation "Cannot Decode")
   $PY $S/pcmcut.py src/c_HPCA_BRCM_C.h264 1 $O/E.h264 >/dev/null && $PY $S/mux.py $O/E.h264 src/c_HPCA_BRCM_C.mp4 $O/E.mp4
   $FF -v warning -i $O/E.mp4 -f null - 2>&1 | head -3
   $FF -v error -y -i $O/E.mp4 -c copy $O/E.mov && ./avf frames $O/E.mov | head -2 ;;
F) # mux.py stamps every source at 1/30 s per frame -> wrong timestamps/duration for 24/25/29.97/60 fps sources
   $PY $S/pcmcut.py src/s05_60_zerolatency.h264 60 $O/F.h264 >/dev/null && $PY $S/mux.py $O/F.h264 src/s05_60_zerolatency.mp4 $O/F.mp4
   ${FF%ffmpeg}ffprobe -v error -show_entries format=duration -of csv=p=0 $O/F.mp4; echo "expected 1.0 s (60 frames at 60 fps)" ;;
G) # MKV / MPEG-TS: no edit list, the hidden PCM pictures are shown
   $PY $S/pcmcut.py src/s08_bf3_normal_wp1_r4.h264 46 $O/G.h264 >/dev/null && $PY $S/mux.py $O/G.h264 src/s08_bf3_normal_wp1_r4.mp4 $O/G.mp4
   $FF -v error -y -i $O/G.mp4 -c copy $O/G.mkv; echo "mp4 $(md5s $O/G.mp4 | wc -l) frames, mkv $(md5s $O/G.mkv | wc -l) frames (expected 44)" ;;
*) echo "usage: $0 A|B|C|D|E|F|G" ;;
esac
