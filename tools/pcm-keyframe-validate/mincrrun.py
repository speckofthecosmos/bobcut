"""mincrrun.py RESULTS.jsonl TAG : mincr4.py over the 577 (source, N) cases of pass 2's sampled MinCR set
(results-sampled-mine-conformance.json) as produced by the tool under test in RESULTS.jsonl (cut MP4s in work-run-TAG/),
plus the same cut re-muxed with mux.py --no-space (decode-lead comparison) and every source MP4 (baseline).
Run with the spike venv's Python (PyAV). Writes results-mincr4-TAG.json."""
import json, os, sys, subprocess, statistics
from fractions import Fraction as F
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mincr4, av
D = os.path.dirname(os.path.abspath(__file__))
rows = {(r['src'], r['N']): r for r in map(json.loads, open(sys.argv[1]))}
tag = sys.argv[2]
SPIKE = os.environ['PCM_TOOL_DIR']
want = [(r['src'], r['N']) for r in json.load(open(os.path.join(D, 'results-sampled-mine-conformance.json')))['rows']]
wd = os.path.join(D, f'work-D-{tag}'); os.makedirs(wd, exist_ok=True)


def dts_s(path):
    with av.open(path) as c:
        vs = c.streams.video[0]; tb = F(vs.time_base.numerator, vs.time_base.denominator)
        return [F(p.dts) * tb for p in c.demux(vs) if p.size]


out, srcs = [], {}
for s, N in want:
    r = rows.get((s, N)); o = dict(src=s, N=N)
    if not r or 'tool' not in r:
        o['status'] = 'not produced: ' + str((r or {}).get('refusal') or (r or {}).get('status')); out.append(o); continue
    o['tool_sha256'] = r.get('tool_sha256')
    cut = os.path.join(D, f'work-run-{tag}', s, f'cut_{N}.mp4'); h = cut[:-4] + '.h264'
    ns = os.path.join(wd, f'{s}_{N}_nospace.mp4')
    p = subprocess.run([os.path.join(D, '..', 'pcm-keyframe-spike', '.venv/bin/python'), os.path.join(SPIKE, 'mux.py'), h,
                        os.path.join(D, 'src', s + '.mp4'), ns, '--no-space'], capture_output=True, timeout=300)
    try:
        a = mincr4.check(cut); b = mincr4.check(ns) if not p.returncode else None
    except Exception as e:
        o['status'] = 'check-error ' + repr(e)[:200]; out.append(o); continue
    k = r['bytes'].get('synthesized_slices')  # first copied AU index (one slice per synthesized picture, validator's parser)
    d1, d0 = dts_s(cut), dts_s(ns)
    if k >= len(d1) or k >= len(d0):  # no copied access unit (every picture of the cut is synthesized)
        k = len(d1) - 1
    lead1, lead0 = d1[k] - d1[0], d0[k] - d0[0]
    o.update(status='ok', conforms=a['conforms'], violations=a['violations'], level=a['level'], profile=a['profile'],
             nospace_conforms=b and b['conforms'], nospace_violations=b and b['violations'], synthesized=k,
             lead_s=float(lead1), lead_nospace_s=float(lead0), extra_lead_s=float(lead1 - lead0))
    if s not in srcs:
        srcs[s] = mincr4.check(os.path.join(D, 'src', s + '.mp4'))
    o['source_conforms'] = srcs[s]['conforms']; o['source_violations'] = srcs[s]['violations']
    out.append(o)
ok = [o for o in out if o['status'] == 'ok']
ex = sorted(o['extra_lead_s'] for o in ok)
summ = dict(cases=len(out), produced=len(ok), conform=sum(o['conforms'] for o in ok),
            conform_nospace=sum(bool(o['nospace_conforms']) for o in ok),
            nonconform_where_source_conforms=sum(1 for o in ok if not o['conforms'] and o['source_conforms']),
            sources_nonconforming=sorted(s for s, v in srcs.items() if not v['conforms']),
            extra_lead_zero=sum(1 for x in ex if x == 0), extra_lead_median=statistics.median(ex) if ex else None,
            extra_lead_p90=ex[int(0.9 * (len(ex) - 1))] if ex else None, extra_lead_max=ex[-1] if ex else None,
            violation_clauses=dict(__import__('collections').Counter(k for o in ok for k in o['violations'])))
json.dump(dict(summary=summ, rows=out, sources=srcs), open(os.path.join(D, f'results-mincr4-{tag}.json'), 'w'), indent=1)
print(json.dumps(summ, indent=1))
