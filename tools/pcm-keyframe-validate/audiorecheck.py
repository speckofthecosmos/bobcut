"""audiorecheck.py RESULTS.jsonl ... : v6 pass (2026-11-22). Re-runs audiocheck.check (as tightened for review finding 2)
on the cut files of existing audio rows (rows with an 'audiocheck' dict holding cut/src/N, or audiorun.py's json list) and
reports, per file: rows with any copied=False stream before (as stored), tail-guard-only cases, and status changes.
Writes RESULTS-recheck.json next to each input."""
import json, os, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import audiocheck
for f in sys.argv[1:]:
    j_ = json.load(open(f)) if f.endswith('.json') else None; rows = (j_['rows'] if isinstance(j_, dict) else j_) if j_ is not None else [json.loads(l) for l in open(f)]
    out, c = [], collections.Counter()
    for r in rows:
        ac = r.get('audiocheck') or r.get('audio')
        if not isinstance(ac, dict) or 'cut' not in ac or not os.path.exists(ac['cut']):
            continue
        before_uncopied = any(s.get('present') and s.get('copied') is False for s in ac.get('streams', []))
        n = audiocheck.check(ac['cut'], ac['src'], ac['N'])
        tg = [s.get('tail_guard_copy') for s in n['streams']]
        un = [s.get('uncopied_packets') for s in n['streams']]
        ch = ac['status'] != n['status']
        c['rows'] += 1; c['copied_false_before'] += before_uncopied; c['tail_guard_only'] += before_uncopied and all((u or 0) == 0 or t for u, t in zip(un, tg))
        c['status_changed'] += ch
        out.append(dict(cut=ac['cut'], N=ac['N'], before=ac['status'], after=n['status'], copied_false_before=before_uncopied, uncopied=un, tail_guard=tg))
        if ch:
            print(f, ac['cut'], ac['status'][:80], '->', n['status'][:120], flush=True)
    print(f, dict(c), flush=True)
    json.dump(out, open(f.rsplit('.', 1)[0] + '-recheck.json', 'w'), indent=0)
