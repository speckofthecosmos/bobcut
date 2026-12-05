set -x
for s in cam phone bf nobf; do node spike2.mjs $s L B1 B2 B2nca B2ca Bvt Bvtca B2-mkv B2-ts; done
node spike2.mjs hevc L Bvt Bvtca
for s in cam phone hevc bf nobf; do node /tmp/bobcut-scratch/spike/driver.mjs fix/$s out/$s-A.mp4 2 | grep -E "convert wall"; done
node judge.ts out/*.mp4 out/*.mkv out/*.ts > judge.jsonl 2> judge.err
