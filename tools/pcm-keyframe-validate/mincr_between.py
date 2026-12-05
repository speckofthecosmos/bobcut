"""mincr_between.py TAG : per violating access unit of results-mincr4-TAG.json, is the violation only between pictures copied
from the source, and is that interval the source's own? (validator, v5 pass, 2026-11-22; tests the author's claim per case,
not by source name). For each cut that mincr4 says does not conform, for every violation (clause, AU n):
  kinds    : AU n-1 and AU n are 'synth' (index < synthesized_aus, or in pcm_after_aus, from the tool's .aus.json) or 'copy';
  source   : for a copied AU, the source picture it holds (display index from .aus.json) -> that picture's dts in the source MP4
             (packet whose pts has that display rank); the source interval dts(d_n) - dts(d_{n-1}) and whether the two
             source pictures are consecutive in the source's decode order;
  verdict  : 'copied-inherited' (both copied, consecutive in the source, cut interval == source interval, and the source's
             interval breaks the same A.3.1 a minimum), 'copied-other' (both copied but not that), 'involves-synth'.
For clause d/j (size) and c/i the same classification by AU n. Run with the spike venv's Python (PyAV)."""
import json, os, sys, collections
from fractions import Fraction as F
import av
D = os.path.dirname(os.path.abspath(__file__))
tag = sys.argv[1]
res = json.load(open(os.path.join(D, f'results-mincr4-{tag}.json')))


def src_times(path):
    with av.open(path) as c:
        vs = c.streams.video[0]; tb = F(vs.time_base.numerator, vs.time_base.denominator)
        pk = [(p.dts, p.pts) for p in c.demux(vs) if p.size]
    order = sorted(range(len(pk)), key=lambda i: pk[i][1])
    disp = {i: r for r, i in enumerate(order)}  # decode index -> display rank
    by_disp = {disp[i]: i for i in range(len(pk))}
    return [F(d) * tb for d, _ in pk], by_disp


def cut_times(path):
    with av.open(path) as c:
        vs = c.streams.video[0]; tb = F(vs.time_base.numerator, vs.time_base.denominator)
        return [F(p.dts) * tb for p in c.demux(vs) if p.size]


cache = {}
out = []
for o in res['rows']:
    if o.get('status') != 'ok' or o['conforms']:
        continue
    s, N = o['src'], o['N']
    cut = os.path.join(D, f'work-run-{tag}', s, f'cut_{N}.mp4')
    meta = json.load(open(cut[:-4] + '.h264.aus.json'))
    S = meta['synthesized_aus']; pa = set(meta.get('pcm_after_aus') or [])
    kind = lambda n: 'synth' if (n < S or n in pa) else 'copy'
    if s not in cache:
        cache[s] = src_times(os.path.join(D, 'src', s + '.mp4'))
    sdts, by_disp = cache[s]
    cdts = cut_times(cut)
    m = mincr4_min = None
    lvl = o['level']
    import mincr4
    MaxMBPS = mincr4.A1[lvl][0]
    fR = F(1, 300) if lvl in (60, 61, 62) else F(1, 172)
    with av.open(cut) as c:
        w, h = c.streams.video[0].codec_context.width, c.streams.video[0].codec_context.height
    pic = -(-w // 16) * -(-h // 16)
    mind = max(F(pic, MaxMBPS), fR)
    for clause, ns in o['violations'].items():
        for n in ns:
            r = dict(src=s, N=N, clause=clause, au=n, kinds=[kind(n - 1) if n else None, kind(n)])
            if n and kind(n - 1) == 'copy' and kind(n) == 'copy':
                d0, d1 = meta['aus'][n - 1][1], meta['aus'][n][1]
                i0, i1 = by_disp.get(d0), by_disp.get(d1)
                r['src_decode_idx'] = [i0, i1]
                if i0 is not None and i1 is not None:
                    sdt = sdts[i1] - sdts[i0]; cdt = cdts[n] - cdts[n - 1]
                    r.update(cut_dt=float(cdt), src_dt=float(sdt), equal=cdt == sdt, consecutive=i1 == i0 + 1,
                             src_breaks_a=sdt < mind, min_dt=float(mind))
                    r['verdict'] = 'copied-inherited' if (cdt == sdt and i1 == i0 + 1 and (clause != 'a' or sdt < mind)) else 'copied-other'
                else:
                    r['verdict'] = 'copied-other'
            else:
                r['verdict'] = 'involves-synth'
            out.append(r)
json.dump(out, open(os.path.join(D, f'mincr-between-{tag}.json'), 'w'), indent=1)
cases = collections.defaultdict(set)
for r in out:
    cases[(r['src'], r['N'])].add(r['verdict'])
print('nonconforming cuts', len(cases), '; violations', len(out), collections.Counter(r['verdict'] for r in out),
      collections.Counter(r['clause'] for r in out))
print('cuts with every violation copied-inherited:', sum(1 for v in cases.values() if v == {'copied-inherited'}))
print('cuts with a violation involving a synthesized AU:', sorted(k for k, v in cases.items() if 'involves-synth' in v))
print('cuts with copied-other:', sorted(k for k, v in cases.items() if 'copied-other' in v))
print('by source:', collections.Counter(k[0] for k in cases))
