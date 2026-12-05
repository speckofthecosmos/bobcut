#!/bin/bash
# Synthetic sources for the PCM-keyframe spike. Raw Annex B .h264 + .mp4 per variant.
set -e
FF=lossless-cut/ffmpeg/darwin-arm64/ffmpeg
cd "$(dirname "$0")/src"
SRC720="mandelbrot=s=1280x720:r=30:end_scale=0.05,scroll=h=0.004:v=0.002,format=yuv420p"
SRC1080="mandelbrot=s=1920x1080:r=30:end_scale=0.05,scroll=h=0.004:v=0.002,format=yuv420p"
X="-c:v libx264 -preset medium -crf 20 -g 1000 -keyint_min 1000 -sc_threshold 0"
enc() { name=$1; src=$2; shift 2; $FF -v error -y -f lavfi -i "$src" -t 3 "$@" $name.mp4; $FF -v error -y -i $name.mp4 -c copy -bsf:v h264_mp4toannexb -f h264 $name.h264; }
enc a_cabac_r1        "$SRC720"  $X -bf 0 -refs 1
enc b_cavlc_r1        "$SRC720"  $X -bf 0 -refs 1 -coder 0
enc c_cabac_r3        "$SRC720"  $X -bf 0 -refs 3
enc d_x264default     "$SRC720"  $X
enc e_1080_r1         "$SRC1080" $X -bf 0 -refs 1
enc f_slices4_r1      "$SRC720"  $X -bf 0 -refs 1 -slices 4
enc g_r16             "$SRC720"  $X -bf 0 -refs 16
enc h_vt              "$SRC720"  -c:v h264_videotoolbox -b:v 6M -g 1000
enc i_bf2_nopyr_r1    "$SRC720"  $X -bf 2 -refs 1 -x264-params b-pyramid=none
enc j_open            "$SRC720"  -c:v libx264 -preset medium -crf 20 -g 30 -bf 3 -x264-params open-gop=1
