#!/bin/bash
# end-trim and edit-list experiments
FF=merge-reencode/ffmpeg/darwin-arm64
M=$(dirname "$0"); T=$M/trim; cd $T
fmd5() { $FF/ffmpeg -v error -i "$1" -map 0:v -f framemd5 - | grep -v '^#' | awk -F, '{print $6}'; }
count() { $FF/ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 "$1"; }
for set in bf nobf; do
  SRC=$M/fix/$set/b1.mp4; NEXT=$M/fix/$set/b3.mp4
  fmd5 $SRC > src.md5; fmd5 $NEXT > next.md5
  # E1: concat outpoint
  printf "ffconcat version 1.0\nfile 'file:$SRC'\noutpoint 4.5\nfile 'file:$NEXT'\n" | $FF/ffmpeg -v error -f concat -safe 0 -protocol_whitelist file,pipe,fd -i - -map 0:v -map 0:a -c copy -movflags +faststart -y $set-E1.mp4 2> $set-E1.err
  # E2: pre-cut with -t (as a LosslessCut cut from 0), then plain concat
  $FF/ffmpeg -v error -ss 0 -i $SRC -t 4.5 -map 0:v -map 0:a -c copy -avoid_negative_ts make_zero -y $set-cut.mp4
  printf "file 'file:$T/$set-cut.mp4'\nfile 'file:$NEXT'\n" | $FF/ffmpeg -v error -f concat -safe 0 -protocol_whitelist file,pipe,fd -i - -map 0:v -map 0:a -c copy -movflags +faststart -y $set-E2.mp4 2> $set-E2.err
  for v in E1 E2; do
    fmd5 $set-$v.mp4 > out.md5
    n=$(wc -l < out.md5); exp=$((135 + $(wc -l < next.md5)))
    # how many of the first 135 output frames equal source frames 0..134, and does the rest equal NEXT exactly
    head=$(paste -d' ' <(head -135 out.md5) <(head -135 src.md5) | awk '$1==$2' | wc -l)
    tailok=$(diff <(tail -n +136 out.md5) next.md5 > /dev/null && echo yes || echo no)
    errs=$($FF/ffmpeg -v error -i $set-$v.mp4 -f null - 2>&1 | wc -l)
    echo "$set $v: frames $n (expected $exp), first 135 identical to source: $head, rest identical to next clip: $tailok, decode errors $errs, mux stderr $(wc -l < $set-$v.err)"
  done
done
# (3) input that carries an edit list: cut mid-GOP with -ss before -i and stream copy (default avoid_negative_ts)
SRC=$M/fix/bf/b1.mp4; NEXT=$M/fix/bf/b3.mp4
$FF/ffmpeg -v error -ss 2.3 -i $SRC -t 2 -map 0:v -map 0:a -c copy -y elst.mp4
echo "edit-list input: frames shown by ffmpeg $(count elst.mp4) (60 intended), ignoring edit list $($FF/ffprobe -v error -ignore_editlist 1 -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 elst.mp4)"
printf "file 'file:$T/elst.mp4'\nfile 'file:$NEXT'\n" | $FF/ffmpeg -v error -f concat -safe 0 -protocol_whitelist file,pipe,fd -i - -map 0:v -map 0:a -c copy -movflags +faststart -y elst-concat.mp4 2> elst-concat.err
echo "concat of edit-list input + next: frames $(count elst-concat.mp4) (expected $((60 + 180))), duration $($FF/ffprobe -v error -show_entries format=duration -of csv=p=0 elst-concat.mp4), mux warnings $(wc -l < elst-concat.err), decode errors $($FF/ffmpeg -v error -i elst-concat.mp4 -f null - 2>&1 | wc -l)"
