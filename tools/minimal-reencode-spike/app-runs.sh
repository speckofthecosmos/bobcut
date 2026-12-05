#!/bin/bash
waitlock() { for i in $(seq 400); do [ -f tools/.runner.lock ] || break; sleep 3; done; }
build=""
# Optional: quiet-space (a small macOS helper, not included) puts the app window, shown for about a second before
# the rig hides it, on a throwaway desktop. Without it, the command runs directly.
QS=(); command -v quiet-space >/dev/null 2>&1 && QS=(quiet-space --)
for d in /tmp/bobcut-scratch/min/fix/cam /tmp/bobcut-scratch/min/fix/phone /tmp/bobcut-scratch/min/fix/hevc fixtures/mixed; do
  name=$(basename $d)
  waitlock
  MERGE_DIR=$d "${QS[@]}" node tools/run-scenario.ts $build --app-dir merge-reencode --scenario /tmp/bobcut-scratch/min/merge-min-scenario.ts --out /tmp/bobcut-scratch/min/app-$name --timeout 600 > /tmp/bobcut-scratch/min/app-$name.log 2>&1
  echo "$name exit=$?"
  build="--no-build"
done
