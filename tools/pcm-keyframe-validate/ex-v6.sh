#!/bin/bash
# ex-v6.sh : v6 pass. The repository's examples/run.sh and tests/selfcheck.py, copied unchanged into clean layouts whose
# tool/ is a copy of tool-snapshot-v6 (checksums verified), once per bitstring venv; selfcheck also against v5's tool
# (snapshot-v5) to test "the 12 cases that check a v6 fix all fail on version 5". ffmpeg pinned.
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
cd "$(dirname "$0")"
export FFMPEG=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
H=$PWD; R=${IDRCUT_REPO:?set IDRCUT_REPO to a checkout of the idrcut repository}
W=$PWD/work-example-v6; rm -rf $W; mkdir -p $W
for v in 440 500; do
  C=$W/clone-bs$v; mkdir -p $C/examples $C/tests
  cp -p tool-snapshot-v6/* $C/ 2>/dev/null; mkdir -p $C/tool; cp -p tool-snapshot-v6/* $C/tool/; rm -f $C/*.py $C/*.json $C/NOTICE $C/SHA256SUMS
  cp -p $R/examples/run.sh $C/examples/; cp -p $R/tests/selfcheck.py $C/tests/
  (cd $C/tool && shasum -a 256 -c SHA256SUMS) > $W/sha-bs$v.txt 2>&1
  ( PYTHON=$PWD/venv-bs$v/bin/python timeout 900 $C/examples/run.sh $W/run-bs$v; echo "exit $?" ) > $W/example-bs$v.log 2>&1
  ( cd $C && timeout 900 $H/venv-bs$v/bin/python tests/selfcheck.py --keep $W/keep-bs$v; echo "exit $?" ) > $W/selfcheck-bs$v.log 2>&1
done
C=$W/clone-v5tool; mkdir -p $C/tests $C/tool; cp -p ../pcm-keyframe-spike/snapshot-v5/* $C/tool/; cp -p $R/tests/selfcheck.py $C/tests/
( cd $C && timeout 900 $H/venv-bs440/bin/python tests/selfcheck.py; echo "exit $?" ) > $W/selfcheck-on-v5tool.log 2>&1
cmp $R/examples/run.sh $W/clone-bs440/examples/run.sh && cmp $R/tests/selfcheck.py $W/clone-bs440/tests/selfcheck.py && echo "copies unchanged" >> $W/sha-bs440.txt
echo "done $(date)" > ex-v6.done
