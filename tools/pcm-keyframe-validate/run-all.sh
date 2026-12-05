#!/bin/bash
# run-all.sh TOOL_DIR TAG [--chromium] : the validator's whole matrix against one pinned tool directory.
#   TOOL_DIR : directory holding pcmcut.py, mux.py, third_party/ (e.g. tool-snapshot-v3, or the fixer's new snapshot)
#   TAG      : suffix for every output (results-*-TAG.json[l], work-*-TAG/, seicheck-TAG.json, results-audio-TAG.json)
#   --chromium : also run the Chromium <video> checks (opens Electron windows, through quiet-space)
# At most 4 parallel decode jobs (PCM_JOBS). Every results row carries tool_sha256 (pcmcut + mux) of TOOL_DIR.
# Source decode caches in work/<src>/orig.json are tool-independent and shared. Re-running with the same TAG resumes
# validate.py's .jsonl files; delete them first for a clean run (this script does that).
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
cd "$(dirname "$0")"
TOOL=$(cd "$1" && pwd); TAG=$2; CHROMIUM=${3:-}
export PCM_TOOL_DIR=$TOOL PCM_JOBS=${PCM_JOBS:-4} PCM_RESULT_SUFFIX=-$TAG
export PCM_WORK=$PWD/work-run-$TAG
# v6 pass: pcmcut v6 takes $FFMPEG else PATH's ffmpeg; pin the binary every pass used (validate.py also refuses another)
export FFMPEG=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
echo "tool $TOOL ffmpeg $FFMPEG";shasum -a 256 "$TOOL/pcmcut.py" "$TOOL/mux.py" | tee run-all-$TAG.sha256
if [ -f "$TOOL/SHA256SUMS" ]; then (cd "$TOOL" && shasum -a 256 -c SHA256SUMS) || { echo "tool checksums do not match SHA256SUMS"; exit 2; }; fi
# RESUME=1 keeps the validate.py .jsonl files of an interrupted run with the same TAG (validate.py skips done cases)
[ "${RESUME:-}" = 1 ] || rm -f results-sampled-$TAG.json* results-every-$TAG.json* results-new-$TAG.json* results-variant-*-$TAG.jsonl
# 1. sampled matrix (all sources, ~10 cut points each)
# the real-world (r_) and adversarial (n0) sources are run in step 3 (as in pass 2's results-sampled-mine): not twice
python3 validate.py --jobs $PCM_JOBS --exclude-prefix r_ --exclude-prefix n0 --out results-sampled-$TAG.json >> sampled-$TAG.log 2>&1
# 2. every-N on 8 sources
E8=(a02_avconvert_960 c_CABA3_Sony_C s01_tiny_34x18_ultrafast s07_sl8_r16_bf8_strict s08_bf3_normal_wp1_r4 s17_fade_wp2_r8 s22_bf16_ref1_pyrnone v03_vt_bf2_high)
ARGS=(); for n in "${E8[@]}"; do ARGS+=(--only "$n" --all-n "$n"); done
python3 validate.py --jobs $PCM_JOBS "${ARGS[@]}" --out results-every-$TAG.json > every-$TAG.log 2>&1
python3 final.py -$TAG > final-$TAG.txt 2>&1
# 3. real-world (r_) and adversarial (n_) sources
A=(); for n in n02_keyint2 n03_keyint3 n07_concat n09_vfr r_thezerotheorem r_vfr_7_12 r_3bf_pyramid r_reference_b; do A+=(--all-n $n); done
python3 validate.py --jobs $PCM_JOBS --only r_ --only n0 "${A[@]}" --out results-new-$TAG.json > new-$TAG.log 2>&1
python3 final.py --in results-new-$TAG.jsonl --out results-new-$TAG-final.json > final-new-$TAG.txt 2>&1
# 4. flag variants + Annex A conformance
python3 variants.py smallidr "--small-idr" --max-per-src 3 > var-smallidr-$TAG.log 2>&1
python3 variants.py level52 "--level=52" --max-per-src 2 > var-level52-$TAG.log 2>&1
python3 variants.py p110l52 "--profile=110 --level=52" --max-per-src 2 > var-p110l52-$TAG.log 2>&1
for f in results-sampled-$TAG.jsonl results-variant-smallidr-$TAG.jsonl results-variant-level52-$TAG.jsonl results-variant-p110l52-$TAG.jsonl; do
  python3 conformance2.py $f > ${f%.jsonl}-conformance.txt 2>&1
done
# 5. HRD timing SEI, audio
python3 seicheck.py --max-per-src 3 > seicheck-$TAG.log 2>&1
python3 audiorun.py $TAG > audio-$TAG.log 2>&1
# 6. Chromium <video> (windows -> quiet-space inside run.py)
if [ "$CHROMIUM" = "--chromium" ]; then
  python3 chromium-video/run.py results-sampled-$TAG.jsonl -$TAG work-run-$TAG > chromium-video/run-$TAG.log 2>&1
  python3 chromium-video/run.py results-variant-p110l52-$TAG.jsonl -p110-$TAG work-p110l52-$TAG > chromium-video/run-p110-$TAG.log 2>&1
fi
python3 bytecheck2.py results-sampled-$TAG.jsonl > bytecheck2-sampled-$TAG.log 2>&1
python3 bytecheck2.py results-every-$TAG.jsonl > bytecheck2-every-$TAG.log 2>&1
python3 bytecheck2.py results-new-$TAG.jsonl > bytecheck2-new-$TAG.log 2>&1
shasum -a 256 "$TOOL/pcmcut.py" "$TOOL/mux.py" > run-all-$TAG.sha256.end; cmp -s <(cut -d' ' -f1 run-all-$TAG.sha256) <(cut -d' ' -f1 run-all-$TAG.sha256.end) || echo "TOOL CHANGED DURING THE RUN"
echo "done $(date)" > run-all-$TAG.done
tail -n 3 final-$TAG.txt final-new-$TAG.txt audio-$TAG.log seicheck-$TAG.log
