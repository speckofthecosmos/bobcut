#!/bin/bash
# Validator's extra runs on the current tool: new real-world (r_) and adversarial (n_) sources, then flag variants,
# then Chromium <video> over the fresh sampled matrix.
cd "$(dirname "$0")"
A=(); for n in n02_keyint2 n03_keyint3 n07_concat n09_vfr r_thezerotheorem r_vfr_7_12 r_3bf_pyramid r_reference_b; do A+=(--all-n $n); done
python3 validate.py --jobs 6 --only r_ --only n0 "${A[@]}" --out results-new.json > new.log 2>&1
python3 variants.py smallidr "--small-idr" --max-per-src 3 > var-smallidr.log 2>&1
python3 variants.py level52 "--level=52" --max-per-src 2 > var-level52.log 2>&1
python3 variants.py p110l52 "--profile=110 --level=52" --max-per-src 2 > var-p110l52.log 2>&1
python3 chromium-video/run.py results-sampled-mine.jsonl -mine work > chromium-video/run-mine.log 2>&1
python3 chromium-video/run.py results-variant-p110l52.jsonl -p110 work-p110l52 > chromium-video/run-p110.log 2>&1
echo done > extra.done
