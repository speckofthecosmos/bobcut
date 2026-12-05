"""mincr_every.py TAG : mincr4.check over every produced every-N cut (results-every-TAG.jsonl, MP4s in work-run-TAG/) and over
each every-N source MP4 (baseline), as the v5 pass's mincr4-every-v5.json (validator, v6 pass, 2026-11-22). Lists every
nonconforming cut with its violations and whether its source conforms. Run with the spike venv's Python (PyAV).
Writes mincr4-every-TAG.json (list of [src, N, violations]) and mincr4-every-TAG-full.json (counts)."""
import json, os, sys
D = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, D)
import mincr4

tag = sys.argv[1]
rows = [json.loads(l) for l in open(os.path.join(D, f'results-every-{tag}.jsonl'))]
bad, n, srcok = [], 0, {}
for r in rows:
    mp4 = os.path.join(D, f'work-run-{tag}', r['src'], f"cut_{r['N']}.mp4")
    if 'tool' not in r or not os.path.exists(mp4):
        continue
    n += 1
    if r['src'] not in srcok:
        srcok[r['src']] = mincr4.check(os.path.join(D, 'src', r['src'] + '.mp4'))['conforms']
    o = mincr4.check(mp4)
    if not o['conforms']:
        bad.append([r['src'], r['N'], o['violations']])
json.dump(bad, open(os.path.join(D, f'mincr4-every-{tag}.json'), 'w'))
json.dump(dict(cuts=n, nonconforming=len(bad), sources_conform=srcok, tool_sha256=sorted({json.dumps(r.get('tool_sha256'), sort_keys=True) for r in rows})),
          open(os.path.join(D, f'mincr4-every-{tag}-full.json'), 'w'), indent=1)
print('every-N cuts', n, 'nonconforming', len(bad), bad[:10], 'sources conform', srcok)
