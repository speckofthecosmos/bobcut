#!/bin/bash
# q3-v6.sh : third serial queue of the v6 pass: stale-PPS test (own input), then the long-clip timing and damaged-stream tests
ROOT=$(cd "$(dirname "$0")/../.." && pwd -P)  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
cd "$(dirname "$0")"
export FFMPEG=$ROOT/lossless-cut/ffmpeg/darwin-arm64/ffmpeg
python3 ppsstale.py c_CABA3_Sony_C 25 > ppsstale-v6.log 2>&1
python3 ppsstale.py c_CAPM3_Sony_D 25 >> ppsstale-v6.log 2>&1
echo "ppsstale done $(date)" >> q3-v6.progress
./longdmg.sh > longdmg-v6.log 2>&1
echo "longdmg done $(date)" >> q3-v6.progress
