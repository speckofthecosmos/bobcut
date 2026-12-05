#!/bin/bash
# gen-audio.sh : validator's own audio-carrying sources (pass 3, 2026-11-22) in src-audio/. H.264 (libx264, 3 B-frames,
# keyint 30) + deterministic noise-plus-tone audio (non-periodic, so a lag search has one answer), 6 s.
# For each: NAME.mp4|.mov (original, what mux.py reads) and NAME.h264 (Annex B, what pcmcut reads).
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
set -u; cd "$(dirname "$0")/src-audio"
FF=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
V=(-f lavfi -i testsrc2=size=320x240:rate=30:duration=6)
A=(-f lavfi -i "anoisesrc=seed=7:amplitude=0.25:sample_rate=48000:duration=6.5,volume=1[a0];sine=f=997:sample_rate=48000:duration=6.5[a1];[a0][a1]amix=inputs=2")
A44=(-f lavfi -i "anoisesrc=seed=7:amplitude=0.25:sample_rate=44100:duration=6.5,volume=1[a0];sine=f=997:sample_rate=44100:duration=6.5[a1];[a0][a1]amix=inputs=2")
X=(-c:v libx264 -preset fast -bf 3 -g 30 -keyint_min 30 -sc_threshold 0 -pix_fmt yuv420p)
g() { out=$1; shift; timeout 120 $FF -hide_banner -v error -y "$@" "$out" || echo "FAILED $out"; }
g a01_aac_elst.mp4 "${V[@]}" "${A[@]}" "${X[@]}" -c:a aac -b:a 128k -shortest
g a02_aac_noelst.mp4 "${V[@]}" "${A[@]}" "${X[@]}" -c:a aac -b:a 128k -shortest -use_editlist 0
g a03_aacat_44k.mp4 "${V[@]}" "${A44[@]}" "${X[@]}" -c:a aac_at -b:a 128k -shortest
g a04_ac3.mp4 "${V[@]}" "${A[@]}" "${X[@]}" -c:a ac3 -b:a 192k -shortest
g a05_eac3.mp4 "${V[@]}" "${A[@]}" "${X[@]}" -c:a eac3 -b:a 192k -shortest
g a06_opus.mp4 "${V[@]}" "${A[@]}" "${X[@]}" -c:a opus -strict -2 -b:a 128k -shortest
g a07_alac.mp4 "${V[@]}" "${A[@]}" "${X[@]}" -c:a alac -shortest
g a08_flac.mp4 "${V[@]}" "${A[@]}" "${X[@]}" -c:a flac -strict -2 -shortest
g a09_pcm.mov "${V[@]}" "${A[@]}" "${X[@]}" -c:a pcm_s16le -shortest
g a10_two_tracks.mp4 "${V[@]}" "${A[@]}" "${A[@]}" -map 0:v -map 1:a -map 2:a "${X[@]}" -c:a:0 aac -c:a:1 ac3 -shortest
g a11_audio_late.mp4 "${V[@]}" -itsoffset 0.2 "${A[@]}" "${X[@]}" -c:a aac -shortest
g a12_vfr_aac.mp4 "${V[@]}" "${A[@]}" -vf "setpts='if(lt(N,60),N/30,if(lt(N,120),2+(N-60)/24,4.5+(N-120)/60))/TB'" -fps_mode vfr "${X[@]}" -c:a aac -shortest
for f in a*.mp4 a*.mov; do timeout 60 $FF -hide_banner -v error -y -i "$f" -map 0:v:0 -c:v copy -bsf:v h264_mp4toannexb -f h264 "${f%.*}.h264" || echo "FAILED annexb $f"; done
ls -la
