#!/bin/zsh
# Runs the merge-loops scenario on several file sets against a worktree, waiting for the rig lock between runs.
#   run-loop-merges.sh <worktree> <out base dir> [name...]
WT=$1; OUT=$2; shift 2
# run from the repository root
T=$PWD/tools; F=$PWD/fixtures
build=""
# Optional: quiet-space (a small macOS helper, not included) puts the app window, shown for about a second before
# the rig hides it, on a throwaway desktop. Without it, the command runs directly.
qs=(); (( $+commands[quiet-space] )) && qs=(quiet-space --)
run() { # name, env assignments...
  local name=$1; shift
  for i in $(seq 200); do [ -f $T/.runner.lock ] || break; sleep 3; done
  env "$@" $qs node $T/run-scenario.ts --app-dir $WT --scenario merge-loops --out $OUT/$name --timeout 2400 $build 2>&1 | grep -v "^\[ *[0-9.]*s\]" | tail -4
  build=--no-build
}
names=($@)
(( $#names )) || names=(loops interleaved matching-on matching-off big-loops nob bframes)
lst() { (cd $F && ls ${~=@} | tr '\n' ',' | sed 's/,$//'); }
for n in $names; do case $n in
  loops) run loops MERGE_FILES=$(lst 'loops/*.mp4') ALLOW_FAIL=av-sync,av-sync-samples ;;
  interleaved) run interleaved MERGE_FILES=matching/m01.mp4,loops/l5-saved-midloop.mp4,matching/m02.mp4,loops/l1-loop3s-x2.mp4,matching/m03.mp4,loops/l7-no-loop.mp4,matching/m04.mp4 ALLOW_FAIL=av-sync,av-sync-samples ;;
  matching-on) run matching-on MERGE_FILES=$(lst 'matching/*.mp4') ALLOW_FAIL=av-sync-samples,audio-pts ;;
  matching-off) run matching-off LOOPS_OFF=1 MERGE_FILES=$(lst 'matching/*.mp4') ALLOW_FAIL=av-sync-samples,audio-pts ;;
  big-loops) run big-loops MERGE_FILES=$(lst 'big/*.mp4 loops/*.mp4') ALLOW_FAIL=av-sync,av-sync-samples ;;
  nob) run nob MERGE_FILES=$(cd $F && ls ../fixtures-loopcopy/nob/*.mp4 | tr '\n' ',' | sed 's/,$//') EXPECT_DURATION=20.1 ALLOW_FAIL=av-sync,av-sync-samples ;;
  bframes) run bframes MERGE_FILES=$(cd $F && ls ../fixtures-loopcopy/bframes/*.mp4 | tr '\n' ',' | sed 's/,$//') EXPECT_DURATION=20.1 ALLOW_FAIL=av-sync,av-sync-samples ;;
esac; done
