"""analyze.py RESULTS.jsonl [...] : reclassify rows and print failure classes with counts and examples."""
import json, sys, collections, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validate import classify

rows = []
for p in sys.argv[1:]:
    rows += [json.loads(l) for l in open(p)]
seen = {}
for r in rows:
    seen[(r['src'], r['N'])] = r
rows = list(seen.values())


def frames_ok(r):
    """decisive frame verdict: every decoder of the MP4 gives source[N:] exactly (hashes)"""
    m = r.get('mp4')
    return bool(m) and all(m[k]['hashes_ok'] for k in ('sw', 'vt', 'avf'))


cls = collections.Counter(); ex = collections.defaultdict(list)
per_src = collections.defaultdict(collections.Counter)
for r in rows:
    if r.get('status') in ('refused', 'tool-error', 'harness-error'):
        k = r['status'] + ': ' + (r.get('refusal') or r.get('error') or '')[:70]
    else:
        r['status'] = classify(r)
        m = r.get('mp4') or {}
        tags = []
        if r['raw'].get('rc') == -999:
            tags.append('raw-decode-HANG')
        elif not r['raw']['ok']:
            tags.append('raw-annexb-mismatch')
        if any(l.startswith('[h264') for l in r['raw']['stderr'].splitlines()):
            tags.append('raw-decoder-warning')
        if not r['bytes'].get('ok'):
            tags.append('kept-bytes-differ')
        if 'mux_error' in r:
            tags.append('mux-error')
        for d in ('sw', 'vt', 'avf'):
            if m and not m[d]['hashes_ok']:
                tags.append(f'mp4-{d}-frames-differ')
            if m and m[d]['stderr']:
                tags.append(f'mp4-{d}-SOURCE-decode-timeout(inconclusive)' if 'TIMEOUT' in m[d]['src_stderr'] else f'mp4-{d}-stderr')
        if m and any(m[d].get('ts_ok') is False for d in ('sw', 'vt', 'avf')):
            info = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work', r['src'], 'orig.json')))
            pts = info['mp4_sw']['pts']; dt = (pts[-1] - pts[0]) / max(1, len(pts) - 1)
            tags.append('mp4-timestamps-wrong(src fps %.3f; mux.py fixes 1/30)' % (1 / dt) if abs(dt - 1 / 30) > 1e-4 else 'mp4-timestamps-wrong')
        g = m.get('gen')
        if g:
            src_bad = any(x[0] == 'error' for x in g['src']) or any(len(a) > 2 and len(b) > 2 and a[2:] != b[2:] for a, b in zip(g['cut'], g['src']))
            if src_bad:
                tags.append('avf-imagegen-inconclusive(source not renderable/dims differ)')
            else:
                if not g['start_ok']:
                    tags.append('avf-imagegen-t0-wrong')
                if not g['mid_ok']:
                    tags.append('avf-imagegen-mid-wrong')
        if m.get('ff_seek_mid_ok') is False and not m.get('ff_seek_mid_expected_frame'):
            tags.append('ffmpeg-seek-mid-wrong' + ('(follows wrong timestamps)' if any('timestamps' in t for t in tags) else ''))
        if m and 'hwaccel initialisation returned error' in m['vt']['src_stderr']:
            tags = [t for t in tags if not t.startswith('mp4-vt')] + ['vt-cannot-decode-this-size(source too; inconclusive)']
        k = 'PASS' if not tags else ','.join(tags)
    cls[k] += 1; per_src[r['src']][k] += 1
    if len(ex[k]) < 4:
        ex[k].append((r['src'], r['N']))
n = len(rows)
decided = [r for r in rows if r.get('status') not in ('refused', 'tool-error', 'harness-error')]
print(f'{n} cases; {len(decided)} produced output; refused {n - len(decided)}')
print('frames bit-exact in all three MP4 decoders (sw, VT, AVF):', sum(frames_ok(r) for r in decided), '/', len(decided))
print('raw Annex B sw decode exact:', sum(r['raw']['ok'] for r in decided), '/', len(decided))
print('kept-slice byte check ok:', sum(bool(r['bytes'].get('ok')) for r in decided), '/', len(decided))
dropped = collections.Counter(t for r in decided for t in r['bytes'].get('dropped_nonvcl_types_after_cut', []))
print('non-VCL NAL types present after the cut in the source but dropped in the output (count of cases):', dict(dropped))
for k, v in cls.most_common():
    print(f'{v:5d}  {k}   e.g. {ex[k]}')
json.dump({'classes': cls, 'examples': ex, 'per_source': per_src}, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'summary-' + os.path.basename(sys.argv[1]).replace('.jsonl', '.json')), 'w'), indent=1)
