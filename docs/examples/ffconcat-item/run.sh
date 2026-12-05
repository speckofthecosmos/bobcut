#!/bin/bash
# Several files as one item: an ffconcat file that plays, probes and exports as one clip; a time range inside it
# is made exact by re-encoding only that piece to match, not by the concat demuxer's inpoint.
# usage: FFMPEG=/path/ffmpeg FFPROBE=/path/ffprobe ./run.sh [workdir]
set -eu
FF=${FFMPEG:-ffmpeg}; FP=${FFPROBE:-ffprobe}; W=${1:-$(mktemp -d)}; D="$W/my clips"; mkdir -p "$D"; cd "$W"
q() { "$FF" -v error -y "$@"; }
hashes() { "$FF" -v error "$@" -map 0:v:0 -f framemd5 - | grep -v '^#' | awk -F', *' '{print $6}'; }
echo "ffmpeg: $("$FF" -version | head -1)"

# 1. Three matching clips (H.264 with B-frames, keyframe every 1 s, AAC), in a folder whose name has a space
for i in 1 2 3; do
  q -f lavfi -i "testsrc2=s=320x180:r=30:d=2,hue=h=$((i*90))" -f lavfi -i "sine=f=$((400*i)):d=2" \
    -c:v libx264 -preset fast -g 30 -c:a aac -shortest "$D/c$i.mp4"; hashes -i "$D/c$i.mp4" > c$i.txt
done

# 2. The group: absolute paths and a duration per part (without durations, probing reports no duration)
item() { # $1: c2's duration, $2: extra lines for c2
  printf 'ffconcat version 1.0\n'
  for i in 1 2 3; do d=2.0; x=""; if [ $i = 2 ]; then d=$1; x=$2; fi; printf "file '%s'\n${x}duration $d\n" "$D/c$i.mp4"; done; }
item 2.0 "" > group.ffconcat
echo "probe without -safe 0: $("$FP" -v error -show_entries format=duration -of csv=p=0 group.ffconcat 2>&1 | head -1 | sed "s|$W|<workdir>|; s|@ 0x[0-9a-f]*|@ 0x...|")"
echo "probe with -f concat -safe 0: duration $("$FP" -v error -f concat -safe 0 -show_entries format=duration -of csv=p=0 group.ffconcat) s"

# 3. What a player decodes from the item == what a stream-copy export of the item contains == the three files
hashes -f concat -safe 0 -i group.ffconcat > player.txt
q -f concat -safe 0 -i group.ffconcat -c copy export.mp4; hashes -i export.mp4 > export.txt
cmp -s player.txt export.txt && P=identical || P=DIFFERENT; cat c1.txt c2.txt c3.txt | cmp -s - export.txt && S=identical || S=DIFFERENT
echo "player vs export: $P ($(wc -l < export.txt | tr -d ' ') frames); export vs the three source files: $S"

# 4. A range inside the item through the concat demuxer: keep c2 from 0.5 s (frame 15, between keyframes)
item 1.5 "inpoint 0.5\\n" > ranged.ffconcat
q -f concat -safe 0 -i ranged.ffconcat -c copy ranged-copy.mp4; hashes -i ranged-copy.mp4 > rc.txt
first=$(sed -n 61p rc.txt); idx=$(grep -n "$first" c2.txt | head -1 | cut -d: -f1)
echo "inpoint 0.5 with stream copy: $(wc -l < rc.txt | tr -d ' ') frames (want 165); c2's part starts at its frame $((idx-1)) (want 15)"

# 5. Materialise the piece instead: re-encode c2 frames 15..59 to match the others (as in the re-encode example)
q -i "$D/c2.mp4" -filter_complex "[0:v:0]trim=start_frame=15:end_frame=60,setpts=PTS-STARTPTS[v];[0:a:0]atrim=start=0.5:end=2,asetpts=PTS-STARTPTS[a]" \
  -map '[v]' -c:v libx264 -profile:v high -preset fast -x264-params sps-id=1 -map '[a]' -c:a aac \
  -video_track_timescale "$("$FP" -v error -select_streams v:0 -show_entries stream=time_base -of csv=p=0 "$D/c1.mp4" | cut -d/ -f2)" piece.mp4
printf "ffconcat version 1.0\nfile '%s'\nfile '%s'\nfile '%s'\n" "$D/c1.mp4" "$W/piece.mp4" "$D/c3.mp4" > exact.ffconcat
q -f concat -safe 0 -i exact.ffconcat -map 0:v:0 -c:v copy -map 0:a:0 -af aresample=async=1:min_hard_comp=0.001:first_pts=0 -c:a aac exact.mp4
hashes -i exact.mp4 > ex.txt
psnr=$("$FF" -i piece.mp4 -i "$D/c2.mp4" -filter_complex "[1:v]trim=start_frame=15:end_frame=60,setpts=PTS-STARTPTS[r];[0:v][r]psnr" -f null - 2>&1 | grep -o 'average:[0-9.inf]*')
{ sed -n 1,60p ex.txt | cmp -s - c1.txt && sed -n 106,165p ex.txt | cmp -s - c3.txt; } && C=identical || C=DIFFERENT
echo "materialised: $(wc -l < ex.txt | tr -d ' ') frames (want 165), copied parts $C, piece vs source frames 15-59 PSNR $psnr dB"
