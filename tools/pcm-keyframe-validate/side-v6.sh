#!/bin/bash
# side-v6.sh : the validator's serial side jobs for the v6 pass (one decode job at a time beside run-all at 3 jobs).
# Same scripts and arguments as side-v5.sh / side3-v5.sh, tool pinned to tool-snapshot-v6, ffmpeg pinned.
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
cd "$(dirname "$0")"
export PCM_TOOL_DIR=$PWD/tool-snapshot-v6
export FFMPEG=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
VPY=$PWD/../pcm-keyframe-spike/.venv/bin/python
(cd tool-snapshot-v6 && shasum -a 256 -c SHA256SUMS) > side-v6.sha256 2>&1 || { echo "snapshot checksum FAIL" > side-v6.done; exit 2; }
rm -f results-priming-v6.jsonl results-mtrack-v6.jsonl results-lastframe-v6.jsonl results-audio2-v6.jsonl results-hrd-v6.jsonl results-bitstring-v6.jsonl
$VPY priming.py v6 src/r_thezerotheorem_cut.h264 dl/fate2/h264_thezerotheorem-cut.mp4 0,1,2,3,4,5,6,7,8,9,10,11,12 r_thezerotheorem_cut > priming-v6.log 2>&1
$VPY priming.py v6 src-audio-v5/b06_zt_aac_noelst_ac3.h264 src-audio-v5/b06_zt_aac_noelst_ac3.mp4 0,1,2,3,4,5,6,7,8,9,10,11,12 >> priming-v6.log 2>&1
$VPY priming.py v6 src-audio/a01_aac_elst.h264 src-audio/a01_aac_elst.mp4 1,30,100 >> priming-v6.log 2>&1
$VPY priming.py v6 src-audio/a02_aac_noelst.h264 src-audio/a02_aac_noelst.mp4 1,30,100 >> priming-v6.log 2>&1
$VPY priming.py v6 src-audio/a04_ac3.h264 src-audio/a04_ac3.mp4 31,179 >> priming-v6.log 2>&1
$VPY priming.py v6 src/n09_vfr_with_audio.h264 src/n09_vfr_with_audio.av.mp4 1,47,71 n09_vfr_with_audio >> priming-v6.log 2>&1
echo "priming done $(date)" >> side-v6.progress
$VPY mtrack.py v6 > mtrack-v6.log 2>&1
echo "mtrack done $(date)" >> side-v6.progress
$VPY lastframe.py v6 > lastframe-v6.log 2>&1
echo "lastframe done $(date)" >> side-v6.progress
python3 audiorun2.py v6 > audio2-v6.log 2>&1
echo "audiorun2 done $(date)" >> side-v6.progress
python3 hrdrun5.py v6 --jobs 2 > hrdrun-v6.log 2>&1
echo "hrdrun done $(date)" >> side-v6.progress
python3 bscheck.py v6 > bscheck-v6.log 2>&1
echo "bscheck done $(date)" >> side-v6.progress
(cd tool-snapshot-v6 && shasum -a 256 -c SHA256SUMS) >> side-v6.sha256 2>&1
echo "done $(date)" > side-v6.done
