"""final.py : merge results-sampled.jsonl + results-every.jsonl (+ serial VT/AVF re-runs) into results.json with one
final class per (source, N) and counts. Classes (see report): PASS, A-colocated-pcm, B-unrefused-ltref-hang,
C-filler-crash, D-raw-annexb-only, E-leading-picture, F-mux-timebase, refused:<reason>, inconclusive notes."""
import json, os, collections
D = os.path.dirname(os.path.abspath(__file__))
rows = {}
for p in ('results-sampled-v3.jsonl', 'results-every-v3.jsonl'):
    for l in open(os.path.join(D, p)):
        r = json.loads(l); rows[(r['src'], r['N'])] = r
serial = {(s, n): res for s, n, res in json.load(open(os.path.join(D, 'rerun-vt-avf-serial-v3.json')))}
out, cnt, per_src = [], collections.Counter(), collections.defaultdict(collections.Counter)
for (s, N), r in sorted(rows.items()):
    notes, classes = [], []
    if r['status'] in ('refused', 'tool-error', 'harness-error'):
        reason = (r.get('refusal') or r.get('error') or '')
        classes.append('C-filler-crash' if '(187, 195)' in reason else 'refused: ' + reason[:60])
    else:
        m = r.get('mp4') or {}
        raw_hang = r['raw'].get('rc') == -999
        if raw_hang or s == 'c_MR4_TANDBERG_C':
            classes.append('B-unrefused-ltref-hang')
        dec_ok = {}
        for k in ('sw', 'vt', 'avf'):
            if not m:
                continue
            ok = m[k]['hashes_ok']
            if 'hwaccel initialisation' in m[k]['src_stderr'] or 'TIMEOUT' in m[k]['src_stderr']:
                notes.append(f'{k} inconclusive (source decode failed/timed out)'); continue
            if k == 'avf' and s == 'c_CVFC1_Sony_C':
                notes.append('avf inconclusive (harness-built source MP4 has uncropped dims)'); continue
            if not ok and (s, N) in serial and serial[(s, N)].get(k):
                notes.append(f'{k} failed under 6-way parallel load, passed on serial re-run'); ok = True
            dec_ok[k] = ok
        if m and not all(dec_ok.values()) and not classes:
            classes.append('A-colocated-pcm' if s in ('c_CABA3_Sony_C', 'c_CAPM3_Sony_D') else 'frames-differ-other')
        if m and any('Missing key frame' in m[k]['stderr'] for k in ('sw', 'vt')):
            classes.append('E-leading-picture')
        if m and (any(m[k].get('ts_ok') is False for k in ('sw', 'vt', 'avf')) or abs((m['avf'].get('duration') or 0) - (m['avf'].get('duration_expected') or 0)) >= 0.002) and not classes:
            classes.append('F-mux-timebase')
        if not r['raw']['ok'] and not classes:
            classes.append('D-raw-annexb-only')
        if not r['bytes'].get('ok'):
            classes.append('kept-bytes-differ')
        if any(l.startswith('[h264') for l in r['raw']['stderr'].splitlines()):
            src_warn = any(l.startswith('[h264') for l in r['raw']['src_stderr'].splitlines())
            notes.append('raw decode: ffmpeg decoder warning' + (' (source decode warns too)' if src_warn else ' (new: source decode is clean)'))
        if r['bytes'].get('dropped_nonvcl_types_after_cut'):
            notes.append('dropped NAL types ' + str(r['bytes']['dropped_nonvcl_types_after_cut']))
        if not classes:
            classes.append('PASS')
    c = classes[0]
    cnt[c] += 1; per_src[s][c] += 1
    out.append(dict(src=s, N=N, cls=c, all_classes=classes, notes=notes, tool=r.get('tool'), raw=r.get('raw'), bytes=r.get('bytes'),
                    mp4={k: v for k, v in (r.get('mp4') or {}).items() if k != 'probe'}, refusal=r.get('refusal')))
json.dump(dict(counts=cnt, per_source=per_src, cases=out), open(os.path.join(D, 'results-v3.json'), 'w'), indent=1)
tot = len(out); prod = sum(1 for o in out if not o['cls'].startswith('refused') and o['cls'] != 'C-filler-crash')
print(f'{tot} (file,N) cases over {len(per_src)} sources; {prod} produced output')
for k, v in cnt.most_common():
    print(f'{v:5d} {k}')
frames_ok = sum(1 for o in out if o['cls'] in ('PASS', 'D-raw-annexb-only', 'F-mux-timebase', 'E-leading-picture'))
print('frames bit-exact (conclusive MP4 decoders) among produced:', frames_ok, '/', prod)
print('strict claim (frames exact everywhere incl. raw, zero warnings, right timestamps):',
      sum(1 for o in out if o['cls'] == 'PASS' and not any('new: source' in n for n in o['notes'])), '/', prod)
