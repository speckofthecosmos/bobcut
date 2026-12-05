#!/bin/bash
# validator pass 3: serial side jobs (one decode job at a time) next to run-all.sh (3 jobs)
cd "$(dirname "$0")"
export PCM_TOOL_DIR=$PWD/../pcm-keyframe-spike/snapshot-v4 PCM_RESULT_SUFFIX=-v4
python3 alignedcheck.py --avf-ref src/r_reference_b_reorder.mp4:0 r_reference_b_reorder strict > work-B-v4/aligned-reference_b.log 2>&1
python3 audiorun2.py v4 > audio2-v4.log 2>&1
echo done > queue-v4.done
