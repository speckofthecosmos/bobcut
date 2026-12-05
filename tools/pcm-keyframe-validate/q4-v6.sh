#!/bin/bash
# q4-v6.sh : v6 pass, fourth serial queue: decode-gap (mincrrun, mincr_between) on the sampled set, then the stss box check
# with targeted seeks on the sampled cuts. Tool and ffmpeg pinned.
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
cd "$(dirname "$0")"
export PCM_TOOL_DIR=$PWD/tool-snapshot-v6 FFMPEG=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
VPY=$PWD/../pcm-keyframe-spike/.venv/bin/python
$VPY mincrrun.py results-sampled-v6.jsonl v6 > mincr-v6.log 2>&1
$VPY mincr_between.py v6 > mincr-between-v6.log 2>&1
echo "mincr done $(date)" >> q4-v6.progress
python3 stsscheck.py stss-sampled-v6.json results-sampled-v6.jsonl --seek 60 > stss-sampled-v6.log 2>&1
echo "stss sampled done $(date)" >> q4-v6.progress
