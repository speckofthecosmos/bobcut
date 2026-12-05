"""regress.py : every (source, N) that is PASS in a pass-2 (v3, results-*-mine and new/variant finals) aggregate and is not
PASS in the matching v4 aggregate (validator pass 3, 2026-11-22). Prints per pair and writes regress-v4.json."""
import json, collections
import sys
import os; os.chdir(os.path.dirname(os.path.realpath(__file__)))  # reads and writes the aggregates in its own folder
# regress.py [OLD NEW] (v5 pass, 2026-11-22): any two tags; default v3 -> v4 as in pass 3. v3's aggregates have no tag suffix.
OLD, NEW = (sys.argv[1], sys.argv[2]) if len(sys.argv) > 2 else ('v3', 'v4')
def agg(tag, kind):
    if tag == 'v3':
        return {'sampled': 'results-mine.json', 'new': 'results-new-final.json'}.get(kind, f'results-variant-{kind}-v3-final.json')
    return {'sampled': f'results-{tag}.json', 'new': f'results-new-{tag}-final.json'}.get(kind, f'results-variant-{kind}-{tag}-final.json')
PAIRS = [(agg(OLD, k), agg(NEW, k), n) for k, n in (('sampled', 'sampled+every'), ('new', 'new (r_, n0)'), ('smallidr', 'variant --small-idr'),
                                                       ('level52', 'variant --level=52'), ('p110l52', 'variant --profile=110 --level=52'))]
out = {}
import os
for a, b, name in PAIRS:
    if not os.path.exists(b):
        print(f'{name}: {b} missing'); continue
    A = {(c['src'], c['N']): c for c in json.load(open(a))['cases']}
    B = {(c['src'], c['N']): c for c in json.load(open(b))['cases']}
    reg = [dict(src=k[0], N=k[1], new=B[k]['cls'], new_all=B[k]['all_classes'], notes=B[k]['notes'][:3]) for k in sorted(A)
           if A[k]['cls'] == 'PASS' and k in B and B[k]['cls'] != 'PASS']
    missing = [k for k in A if A[k]['cls'] == 'PASS' and k not in B]
    fixed = [k for k in sorted(A) if A[k]['cls'] != 'PASS' and k in B and B[k]['cls'] == 'PASS']
    out[name] = dict(v3_pass=sum(c['cls'] == 'PASS' for c in A.values()), compared=sum(1 for k in A if A[k]['cls'] == 'PASS' and k in B),
                     regressions=reg, not_in_v4=missing, v3_not_pass_now_pass=fixed)
    print(f"{name}: {OLD} PASS {out[name]['v3_pass']}, of them in {NEW} {out[name]['compared']}, NOT PASS in {NEW} {len(reg)}; "
          f"{OLD} non-PASS now PASS {len(fixed)}; {OLD} PASS absent from {NEW} rows {len(missing)}")
    print('   ', collections.Counter(r['new'][:70] for r in reg).most_common(12))
json.dump(out, open(f'regress-{NEW}.json', 'w'), indent=1)
