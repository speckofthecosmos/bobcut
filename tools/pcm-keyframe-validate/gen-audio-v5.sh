#!/bin/bash
# gen-audio-v5.sh : validator's multi-stream sources for the v5 pass (2026-11-22), in src-audio-v5/. Same video as
# gen-audio.sh; every audio track carries DIFFERENT content (other noise seed and tone), so a per-track lag search cannot
# match track k against track j (a10_two_tracks carries the same audio twice).
#   b01_two_distinct.mp4   AAC (seed 7, 997 Hz) + AC-3 (seed 11, 523 Hz)
#   b02_three_tracks.mp4   AAC (seed 7) + AC-3 (seed 11) + AAC (seed 13, 1499 Hz)
#   b03_subtitle.mp4       AAC + mov_text subtitle stream
#   b04_timecode.mov       AAC + tmcd data track (QuickTime timecode)
#   b05_aac_alac.mov       AAC + ALAC (seed 11): second track of another codec family
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
set -u; cd "$(dirname "$0")/src-audio-v5"
FF=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
V=(-f lavfi -i testsrc2=size=320x240:rate=30:duration=6)
au() { echo "anoisesrc=seed=$1:amplitude=0.25:sample_rate=48000:duration=6.5,volume=1[a0];sine=f=$2:sample_rate=48000:duration=6.5[a1];[a0][a1]amix=inputs=2"; }
X=(-c:v libx264 -preset fast -bf 3 -g 30 -keyint_min 30 -sc_threshold 0 -pix_fmt yuv420p)
g() { out=$1; shift; timeout 120 $FF -hide_banner -v error -y "$@" "$out" || echo "FAILED $out"; }
printf '1\n00:00:00,000 --> 00:00:02,000\nfirst\n\n2\n00:00:02,000 --> 00:00:05,500\nsecond\n' > subs.srt
g b01_two_distinct.mp4 "${V[@]}" -f lavfi -i "$(au 7 997)" -f lavfi -i "$(au 11 523)" -map 0:v -map 1:a -map 2:a "${X[@]}" -c:a:0 aac -b:a:0 128k -c:a:1 ac3 -b:a:1 192k -shortest
g b02_three_tracks.mp4 "${V[@]}" -f lavfi -i "$(au 7 997)" -f lavfi -i "$(au 11 523)" -f lavfi -i "$(au 13 1499)" -map 0:v -map 1:a -map 2:a -map 3:a "${X[@]}" -c:a:0 aac -c:a:1 ac3 -c:a:2 aac -shortest
g b03_subtitle.mp4 "${V[@]}" -f lavfi -i "$(au 7 997)" -i subs.srt -map 0:v -map 1:a -map 2:s "${X[@]}" -c:a aac -c:s mov_text -shortest
g b04_timecode.mov "${V[@]}" -f lavfi -i "$(au 7 997)" -map 0:v -map 1:a "${X[@]}" -c:a aac -timecode 01:00:00:00 -shortest
g b05_aac_alac.mov "${V[@]}" -f lavfi -i "$(au 7 997)" -f lavfi -i "$(au 11 523)" -map 0:v -map 1:a -map 2:a "${X[@]}" -c:a:0 aac -c:a:1 alac -shortest
for f in b*.mp4 b*.mov; do timeout 60 $FF -hide_banner -v error -y -i "$f" -map 0:v:0 -c:v copy -bsf:v h264_mp4toannexb -f h264 "${f%.*}.h264" || echo "FAILED annexb $f"; done
# b06_zt_aac_noelst_ac3.mp4 (made by hand 2026-11-22, recorded here): thezerotheorem (Apple AAC, no edit list, uniform
# 1024-sample packets) + an AC-3 track (seed 11, 523 Hz, 44.1 kHz), stream copy, no edit lists, no timestamp shifting:
#   $FF -f lavfi -i "<au 11 523 at 44100, 0.6 s>" -c:a ac3 -b:a 192k tmp_ac3.mp4
#   $FF -i ../dl/fate2/h264_thezerotheorem-cut.mp4 -i tmp_ac3.mp4 -map 0:v -map 0:a -map 1:a -c copy -use_editlist 0 -avoid_negative_ts disabled b06_zt_aac_noelst_ac3.mp4
# (its video starts at 0.0417 s: the original's video edit list is not kept). AVFoundation drops 2112 priming samples
# from its AAC track (22,464 samples), as from the original.
