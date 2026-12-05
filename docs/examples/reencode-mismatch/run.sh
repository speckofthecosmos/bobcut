#!/bin/bash
# Re-encode only the file that doesn't match, copy the rest, encode the audio once.
# usage: FFMPEG=/path/ffmpeg FFPROBE=/path/ffprobe ./run.sh [workdir]   (defaults: ffmpeg/ffprobe on PATH, a new temp dir)
set -eu
FF=${FFMPEG:-ffmpeg}; FP=${FFPROBE:-ffprobe}; W=${1:-$(mktemp -d)}; mkdir -p "$W"; cd "$W"
q() { "$FF" -v error -y "$@"; }
echo "ffmpeg: $("$FF" -version | head -1)"

# 1. Seven matching clips (H.264 High 320x180 30 fps, B-frames, AAC 48 kHz stereo, 2 s) and one odd clip
for i in 1 2 3 4 5 6 7; do
  q -f lavfi -i "testsrc2=s=320x180:r=30:d=2,hue=h=$((i*40))" -f lavfi -i "sine=f=$((300+i*50)):r=48000:d=2" \
    -ac 2 -c:v libx264 -preset fast -g 30 -c:a aac -shortest a$i.mp4
done
q -f lavfi -i "smptebars=s=426x240:r=25:d=2" -f lavfi -i "sine=f=900:r=44100:d=2" \
  -c:v libx264 -preset fast -c:a aac -shortest odd.mp4

# 2. Make the odd clip match the reference: same profile, level, size, rate, pixel format, time base, its own SPS id
v() { "$FP" -v error -select_streams v:0 -show_entries stream=$1 -of csv=p=0 a1.mp4; }
PROFILE=$(v profile | tr 'A-Z' 'a-z'); LEVEL=$(v level); TB=$(v time_base); TS=${TB#1/}; BF=$(v has_b_frames)
BFARGS=(); [ "$BF" = 0 ] && BFARGS=(-bf 0)
q -i odd.mp4 -filter_complex "[0:v:0]scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2,\
setsar=1,fps=30:start_time=0,format=yuv420p,tpad=stop_mode=clone:stop_duration=2,trim=end_frame=60[v];\
[0:a:0]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad,atrim=end_sample=96000[a]" \
  -map '[v]' -c:v libx264 -profile:v "$PROFILE" -level:v "$LEVEL" ${BFARGS[@]+"${BFARGS[@]}"} -x264-params sps-id=1 \
  -map '[a]' -c:a aac -video_track_timescale "$TS" -f mp4 odd-fixed.mp4

# 3. Join with the concat demuxer: video copied (each file brings its own SPS/PPS in band), audio encoded once
printf 'ffconcat version 1.0\n' > list.ffconcat
for f in a1 a2 a3 odd-fixed a4 a5 a6 a7; do echo "file $f.mp4" >> list.ffconcat; done
q -f concat -i list.ffconcat -map 0:v:0 -c:v copy \
  -map 0:a:0 -af aresample=async=1:min_hard_comp=0.001:first_pts=0 -c:a aac merged.mp4
# For comparison: today's lossless merge of the seven matching clips (audio copied too)
grep -v odd list.ffconcat > copy.ffconcat; q -f concat -i copy.ffconcat -c copy copy-merge.mp4

# 4. Checks
hashes() { "$FF" -v error -i "$1" -map 0:v:0 -f framemd5 - | grep -v '^#' | awk -F', *' '{print $6}'; }
echo "decode errors in merged.mp4: $("$FF" -v error -i merged.mp4 -f null - 2>&1 | wc -l | tr -d ' ')"
hashes merged.mp4 > m.txt; : > expect.txt; n=0
for f in a1 a2 a3 odd-fixed a4 a5 a6 a7; do hashes $f.mp4 > $f.txt
  [ $f = odd-fixed ] || { cat $f.txt >> expect.txt; n=$((n + $(wc -l < $f.txt))); }
done
ok=$(sed -n '1,180p;241,$p' m.txt | diff - expect.txt > /dev/null && echo "$n/$n" || echo "MISMATCH")
echo "copied clips' frames identical to their sources: $ok"
drift() { # decoded audio laid end to end, minus video length (what a player that plays every sample hears)
  s=$("$FF" -v error -i "$1" -map 0:a:0 -ac 1 -f s16le - | wc -c); v=$(hashes "$1" | wc -l)
  echo "$s $v" | awk '{printf "%+.0f ms", ($1/2/48000 - $2/30) * 1000}'; }
echo "audio end-to-end minus video, copy merge of 7 clips (6 joins): $(drift copy-merge.mp4)"
echo "audio end-to-end minus video, audio encoded once (7 joins):   $(drift merged.mp4)"
