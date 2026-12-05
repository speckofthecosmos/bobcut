#!/bin/bash
# side2-v5.sh : second serial queue (after side-v5.sh): last-frame audio, then the whole audio matrix (audiorun2)
cd "$(dirname "$0")"
export PCM_TOOL_DIR=$PWD/../pcm-keyframe-spike/snapshot-v5
while [ ! -f side-v5.done ]; do sleep 10; done
python3 lastframe.py v5 > lastframe-v5.log 2>&1
python3 audiorun2.py v5 > audio2-v5.log 2>&1
echo done > side2-v5.done
