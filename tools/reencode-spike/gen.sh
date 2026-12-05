#!/bin/bash
# usage: gen.sh <index> ; writes fix/NNN.mp4 (or .mov)
FF=merge-reencode/ffmpeg/darwin-arm64/ffmpeg
D=$(dirname "$0")/fix
i=$1; n=$(printf %03d $i)
dur=$(awk -v i=$i 'BEGIN{printf "%.2f", 2+(i%11)/10}')
src="testsrc2=s=%s:r=%s:d=$dur"
v() { echo "testsrc2=s=$1:r=$2:d=$dur"; }
a() { echo "sine=f=$((220+i)):sample_rate=$1:d=$dur"; }
q="-hide_banner -loglevel error -y"
case $((i % 10)) in
  0|1|2|3) # A: libx264 1280x720 30fps stereo 48k
    $FF $q -f lavfi -i "$(v 1280x720 30)" -f lavfi -i "$(a 48000)" -ac 2 -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -shortest $D/$n.mp4 ;;
  4) # B: mpeg4 1920x1080 25fps mono 44.1k
    $FF $q -f lavfi -i "$(v 1920x1080 25)" -f lavfi -i "$(a 44100)" -ac 1 -c:v mpeg4 -q:v 5 -c:a aac -shortest $D/$n.mp4 ;;
  5) # C: videotoolbox h264 portrait 1080x1920 30fps stereo 48k
    $FF $q -f lavfi -i "$(v 1080x1920 30)" -f lavfi -i "$(a 48000)" -ac 2 -c:v h264_videotoolbox -b:v 4M -c:a aac -shortest $D/$n.mp4 ;;
  6) # D: libx264 640x480 24fps NO audio
    $FF $q -f lavfi -i "$(v 640x480 24)" -c:v libx264 -preset veryfast -pix_fmt yuv420p $D/$n.mp4 ;;
  7) # E: libx264 1280x720 60fps mono 22050
    $FF $q -f lavfi -i "$(v 1280x720 60)" -f lavfi -i "$(a 22050)" -ac 1 -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -shortest $D/$n.mp4 ;;
  8) # F: libx264 720x480 anamorphic SAR 32:27, 29.97fps, yuv422p (high422), stereo 48k
    $FF $q -f lavfi -i "$(v 720x480 30000/1001),setsar=32/27" -f lavfi -i "$(a 48000)" -ac 2 -c:v libx264 -preset veryfast -pix_fmt yuv422p -c:a aac -shortest $D/$n.mp4 ;;
  9) # G: same as A (most common)
    $FF $q -f lavfi -i "$(v 1280x720 30)" -f lavfi -i "$(a 48000)" -ac 2 -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -shortest $D/$n.mp4 ;;
esac
