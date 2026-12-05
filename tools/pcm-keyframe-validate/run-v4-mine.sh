#!/bin/bash
# Independent re-run (validator's own, fresh caches) of the original matrix against the current pcmcut.py / mux.py.
cd "$(dirname "$0")"
python3 validate.py --jobs 6 --out results-sampled-mine.json > sampled-mine.log 2>&1
E8=(a02_avconvert_960 c_CABA3_Sony_C s01_tiny_34x18_ultrafast s07_sl8_r16_bf8_strict s08_bf3_normal_wp1_r4 s17_fade_wp2_r8 s22_bf16_ref1_pyrnone v03_vt_bf2_high)
ARGS=(); for n in "${E8[@]}"; do ARGS+=(--only "$n" --all-n "$n"); done
python3 validate.py --jobs 6 "${ARGS[@]}" --out results-every-mine.json > every-mine.log 2>&1
echo done > mine.done
