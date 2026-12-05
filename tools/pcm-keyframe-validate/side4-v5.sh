#!/bin/bash
# side4-v5.sh : the docs example from clean copies, once per bitstring venv, on a copy of series/ffmpeg's ffmpeg
cd "$(dirname "$0")"
while [ ! -f side3-v5.done ]; do sleep 10; done
for v in 440 500; do
  rm -rf work-example/run-bs$v
  ( FFMPEG=$PWD/work-example/ffmpeg PYTHON=$PWD/venv-bs$v/bin/python timeout 900 work-example/ex-bs$v/run.sh $PWD/work-example/run-bs$v; echo "exit $?" ) > work-example/run-bs$v.log 2>&1
done
echo done > side4-v5.done
