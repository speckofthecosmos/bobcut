#!/bin/sh
# 8 evenly spaced frames of one file as one JPEG strip (tile), one ffmpeg process
F=lossless-cut/ffmpeg/darwin-arm64/ffmpeg
d=$(lossless-cut/ffmpeg/darwin-arm64/ffprobe -v error -show_entries format=duration -of csv=p=0 "$1")
$F -v error -y -i "$1" -vf "fps=8/$d,scale=-2:56,tile=8x1" -frames:v 1 -q:v 5 "$2"
