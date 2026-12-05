#!/bin/bash
# side-v5.sh : the validator's serial side jobs for the v5 pass (one decode job at a time, beside run-all at 3 jobs)
cd "$(dirname "$0")"
export PCM_TOOL_DIR=$PWD/../pcm-keyframe-spike/snapshot-v5
while pgrep -f "hrdrun5.py" >/dev/null; do sleep 10; done
rm -f results-priming-v5.jsonl
python3 priming.py v5 src/r_thezerotheorem_cut.h264 dl/fate2/h264_thezerotheorem-cut.mp4 0,1,2,3,4,5,6,7,8,9,10,11,12 r_thezerotheorem_cut > priming-v5.log 2>&1
python3 priming.py v5 src-audio-v5/b06_zt_aac_noelst_ac3.h264 src-audio-v5/b06_zt_aac_noelst_ac3.mp4 0,1,2,3,4,5,6,7,8,9,10,11,12 >> priming-v5.log 2>&1
python3 priming.py v5 src-audio/a01_aac_elst.h264 src-audio/a01_aac_elst.mp4 1,30,100 >> priming-v5.log 2>&1
python3 priming.py v5 src-audio/a02_aac_noelst.h264 src-audio/a02_aac_noelst.mp4 1,30,100 >> priming-v5.log 2>&1
python3 priming.py v5 src-audio/a04_ac3.h264 src-audio/a04_ac3.mp4 31,179 >> priming-v5.log 2>&1
python3 priming.py v5 src/n09_vfr_with_audio.h264 src/n09_vfr_with_audio.av.mp4 1,47,71 n09_vfr_with_audio >> priming-v5.log 2>&1
python3 bscheck.py v5 > bscheck-v5.log 2>&1
echo done > side-v5.done
