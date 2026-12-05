#!/bin/bash
# n0-v6.sh : N=0 on every source, pinned v6 snapshot and ffmpeg (second serial side queue, v6 pass)
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
cd "$(dirname "$0")"
export PCM_TOOL_DIR=$PWD/tool-snapshot-v6 FFMPEG=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
rm -f results-n0-v6.jsonl
python3 n0all.py v6 > n0-v6.log 2>&1
echo "done $(date)" > n0-v6.done
