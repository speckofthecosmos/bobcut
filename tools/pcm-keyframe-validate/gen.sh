#!/bin/bash
# Independent synthetic sources for validating pcmcut.py (different sources/sizes/rates/GOPs from the spike's
# gen-sources.sh). Each case: src/NAME.mp4 (as encoded) + src/NAME.h264 (Annex B, stream copy).
# usage: gen.sh [NAME-substring...]   (runs cases in parallel, 4 at a time)
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
FF=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
cd "$(dirname "$0")/src"
T2() { echo "testsrc2=s=$1:r=$2,noise=alls=12:allf=t+u,format=yuv420p"; }        # moving pattern + temporal noise
LIFE() { echo "life=s=$1:r=$2:mold=10:ratio=0.2:death_color=#203040:life_color=#e0c080,format=yuv420p"; }
SCENE() { echo "testsrc2=s=$1:r=$2:d=1,format=yuv420p[a];$(LIFE $1 $2),trim=duration=1[b];smptehdbars=s=$1:r=$2:d=1,noise=alls=20:allf=t,format=yuv420p[c];[a][b][c]concat=n=3[out0]"; }
FADE() { echo "testsrc2=s=$1:r=$2,fade=in:0:40,fade=out:50:30,format=yuv420p"; }
X=libx264
cases=(
 "s01_tiny_34x18_ultrafast|$(T2 34x18 30)|2|-c:v $X -preset ultrafast -g 30"
 "s02_odd_718x402_sar|$(T2 718x402 25),setsar=10/11|3|-c:v $X -preset fast -crf 23 -g 50"
 "s03_2398_veryslow|$(T2 640x360 24000/1001)|3|-c:v $X -preset veryslow -crf 22 -g 72"
 "s04_2997_baseline|$(LIFE 480x272 30000/1001)|3|-c:v $X -profile:v baseline -preset medium -g 60"
 "s05_60_zerolatency|$(T2 960x540 60)|2|-c:v $X -preset veryfast -tune zerolatency -x264-params sliced-threads=1:threads=4 -g 60"
 "s06_intrarefresh|$(T2 640x360 30)|3|-c:v $X -preset medium -x264-params intra-refresh=1:keyint=30"
 "s07_sl8_r16_bf8_strict|$(T2 640x352 30)|3|-c:v $X -preset slow -x264-params slices=8:ref=16:bframes=8:b-pyramid=strict:keyint=90"
 "s08_bf3_normal_wp1_r4|$(FADE 512x288 30)|3|-c:v $X -preset medium -x264-params bframes=3:b-pyramid=normal:weightp=1:ref=4:keyint=90"
 "s09_opengop_k24_scenecut|$(SCENE 640x360 30)|3|-c:v $X -preset medium -x264-params open-gop=1:keyint=24:min-keyint=8:scenecut=40:bframes=3"
 "s10_cip_no8x8_nodeblock|$(T2 640x360 30)|2|-c:v $X -preset medium -x264-params constrained-intra=1:8x8dct=0:no-deblock=1:keyint=60"
 "s11_cavlc_bf2_deblock|$(T2 640x360 30)|2|-c:v $X -preset medium -x264-params cabac=0:bframes=2:deblock=-3,3:keyint=60"
 "s12_keyint5_bf3|$(T2 320x240 30)|2|-c:v $X -preset medium -x264-params keyint=5:min-keyint=1:bframes=3"
 "s13_small_r1_wp0|$(LIFE 128x96 30)|3|-c:v $X -preset medium -x264-params ref=1:bframes=0:weightp=0:keyint=250"
 "s14_4k|$(T2 3840x2160 24)|1|-c:v $X -preset superfast -x264-params bframes=3:ref=3:keyint=48"
 "s15_interlaced|$(T2 720x480 30000/1001)|1|-c:v $X -preset fast -flags +ildct+ilme -x264-params interlaced=1"
 "s16_fullrange|$(T2 640x360 30)|2|-c:v $X -preset medium -color_range pc -x264-params fullrange=on:keyint=60"
 "s17_fade_wp2_r8|$(FADE 640x360 30)|3|-c:v $X -preset slower -x264-params weightp=2:ref=8:bframes=5:keyint=90"
 "s18_cqm_jvt|$(T2 640x360 30)|2|-c:v $X -preset medium -x264-params cqm=jvt:keyint=60"
 "s19_lossless_qp0|$(T2 320x240 30)|2|-c:v $X -preset fast -qp 0 -g 30"
 "s20_aud_repeat|$(T2 640x360 30)|3|-c:v $X -preset fast -x264-params aud=1:repeat-headers=1:keyint=30"
 "s21_nalhrd_cbr|$(T2 640x360 30)|3|-c:v $X -preset fast -b:v 1500k -maxrate 1500k -bufsize 1500k -x264-params nal-hrd=cbr:keyint=60:force-cfr=1"
 "s22_bf16_ref1_pyrnone|$(T2 640x360 30)|3|-c:v $X -preset medium -x264-params bframes=16:b-adapt=0:ref=1:b-pyramid=none:keyint=120"
 "s23_fakeinterlaced|$(T2 640x360 30)|1|-c:v $X -preset fast -x264-params fake-interlaced=1"
 "s24_poc2_bf0_r2|$(T2 640x360 30)|2|-c:v $X -preset fast -x264-params bframes=0:ref=2:keyint=60"
 "v01_vt_default|$(T2 1280x720 30)|3|-c:v h264_videotoolbox -b:v 4M -g 60"
 "v02_vt_realtime_cavlc|$(T2 640x360 30)|3|-c:v h264_videotoolbox -realtime 1 -coder cavlc -b:v 2M -g 45"
 "v03_vt_bf2_high|$(T2 1280x720 30)|3|-c:v h264_videotoolbox -profile:v high -bf 2 -b:v 4M -g 90"
 "v04_vt_main_q|$(LIFE 640x360 60)|2|-c:v h264_videotoolbox -profile:v main -q:v 60 -g 120"
 "v05_vt_baseline_odd|$(T2 718x402 24)|3|-c:v h264_videotoolbox -profile:v baseline -b:v 2M"
 "v06_vt_bf3_sw|$(T2 640x360 30)|3|-c:v h264_videotoolbox -profile:v high -bf 3 -b:v 3M -g 300"
)
run() {
  IFS='|' read -r name src dur args <<<"$1"
  [ -f "$name.h264" ] && return
  $FF -v error -y -f lavfi -i "$src" -t $dur $args $name.mp4 2>"$name.genlog"
  $FF -v error -y -i $name.mp4 -c copy -bsf:v h264_mp4toannexb -f h264 $name.h264 2>>"$name.genlog"
  echo "$name $(stat -f %z $name.h264 2>/dev/null)"
}
export -f run T2 LIFE SCENE FADE; export FF X
for c in "${cases[@]}"; do
  if [ $# -gt 0 ]; then m=0; for s in "$@"; do [[ "$c" == *"$s"* ]] && m=1; done; [ $m = 1 ] || continue; fi
  while [ "$(jobs -rp | wc -l)" -ge 4 ]; do sleep 0.2; done
  run "$c" &
done
wait
