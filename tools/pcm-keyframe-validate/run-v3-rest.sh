#!/bin/bash
# v3 completion: redo the two sources touched by the last pcmcut change, then the every-N matrix (8 sources)
cd "$(dirname "$0")"
PY=../pcm-keyframe-spike/.venv/bin/python
$PY validate.py --jobs 6 --out results-sampled-v3.json > sampled-v3b.log 2>&1
E8=(a02_avconvert_960 c_CABA3_Sony_C s01_tiny_34x18_ultrafast s07_sl8_r16_bf8_strict s08_bf3_normal_wp1_r4 s17_fade_wp2_r8 s22_bf16_ref1_pyrnone v03_vt_bf2_high)
ARGS=()
for n in "${E8[@]}"; do ARGS+=(--only "$n" --all-n "$n"); done
$PY validate.py --jobs 6 "${ARGS[@]}" --out results-every-v3.json > every-v3.log 2>&1
$PY final_v3.py > final-v3.txt 2>&1
echo done > v3.done
