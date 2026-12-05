"""final.py : merge results-sampled.jsonl + results-every.jsonl (+ serial VT/AVF re-runs) into results.json with one
final class per (source, N) and counts. Classes (see report): PASS, A-colocated-pcm, B-unrefused-ltref-hang,
C-filler-crash, D-raw-annexb-only, E-leading-picture, F-mux-timebase, refused:<reason>, inconclusive notes."""
import json, os, collections
D = os.path.dirname(os.path.abspath(__file__))
rows = {}
import sys
args = sys.argv[1:]
INP = args[args.index('--in') + 1] if '--in' in args else None   # one .jsonl instead of the sampled + every pair
OUTP = args[args.index('--out') + 1] if '--out' in args else None
TAG = '' if INP else (args[0] if args else '')
for p in ([INP] if INP else (f'results-sampled{TAG}.jsonl', f'results-every{TAG}.jsonl')):
    for l in open(os.path.join(D, p)):
        r = json.loads(l); rows[(r['src'], r['N'])] = r
sp = os.path.join(D, f'rerun-vt-avf-serial{TAG}.json')
serial = {(s, n): res for s, n, res in json.load(open(sp))} if os.path.exists(sp) else {}
out, cnt, per_src = [], collections.Counter(), collections.defaultdict(collections.Counter)
for (s, N), r in sorted(rows.items()):
    notes, classes = [], []
    if r['status'] in ('refused', 'tool-error', 'harness-error'):
        reason = (r.get('refusal') or r.get('error') or '')
        classes.append('C-filler-crash' if '(187, 195)' in reason else 'refused: ' + reason[:60])
    else:
        m = r.get('mp4') or {}
        raw_hang = r['raw'].get('rc') == -999
        # (v1-v3: every produced c_MR4_TANDBERG_C row was put in this class by name, because v1 hung on it. v4 accepts
        # MR4 cuts on purpose; from 2026-11-22 they are judged by the same per-decoder checks as every other row, and
        # only a real raw-decode hang is put here.)
        if raw_hang:
            classes.append('B-unrefused-ltref-hang')
        dec_ok, inconc = {}, set()
        for k in ('sw', 'vt', 'avf'):
            if not m:
                continue
            ok = m[k]['hashes_ok']
            if 'hwaccel initialisation' in m[k]['src_stderr'] or 'TIMEOUT' in m[k]['src_stderr'] or 'reader failed' in m[k]['src_stderr'] or m[k]['frames_exp'] == 0:
                # every frame the source decode did give must still match: same position, same content (prefix)
                prefix = m[k]['frames_exp'] > 0 and m[k].get('first_diff') is None and m[k]['frames_got'] >= m[k]['frames_exp']
                notes.append(f'{k} inconclusive (source decode failed/timed out)' + (f"; the {m[k]['frames_exp']} frames the source gave all match" if prefix else ('; no source frames to compare' if m[k]['frames_exp'] == 0 else '; PREFIX MISMATCH')))
                if m[k]['frames_exp'] > 0 and not prefix:
                    dec_ok[k] = False
                inconc.add(k)
                continue
            g = m.get('gen') or {}
            if k == 'avf' and (s == 'c_CVFC1_Sony_C' or (g.get('cut') and g.get('src') and g['cut'][0][-2:] != g['src'][0][-2:])):
                # AVF hands back buffers of the container's size; a harness-built source MP4 with uncropped tkhd size
                # (n07: 640x368 vs SPS crop 640x360) cannot be hash-compared. n07 was checked by hand against a
                # correctly sized remux of the source: 97/97 cuts exact (checked during the v3 re-check)
                notes.append('avf inconclusive (source MP4 frame size differs from the cut: harness-built source)'); inconc.add(k); continue
            if not ok and (s, N) in serial and serial[(s, N)].get(k):
                notes.append(f'{k} failed under 6-way parallel load, passed on serial re-run'); ok = True
            dec_ok[k] = ok
        if m and not all(dec_ok.values()) and not classes:
            classes.append('A-colocated-pcm' if s in ('c_CABA3_Sony_C', 'c_CAPM3_Sony_D') else 'frames-differ-other')
        if m and any('Missing key frame' in m[k]['stderr'] for k in ('sw', 'vt')):
            classes.append('E-leading-picture')
        # a decoder whose source decode failed part-way is held to the frames it did give: a timestamp error inside that
        # common prefix (ts_first_bad) still counts; a pure length difference and its duration do not (2026-11-22)
        ts_bad = any(m[k].get('ts_ok') is False and (k not in inconc or m[k].get('ts_first_bad') is not None) for k in ('sw', 'vt', 'avf')) if m else False
        dur_bad = bool(m) and 'avf' not in inconc and m['avf'].get('duration_expected') is not None and abs((m['avf'].get('duration') or 0) - m['avf']['duration_expected']) >= 0.002
        if m and (ts_bad or dur_bad) and not classes:
            classes.append('F-mux-timebase')
        if 'src-decode-count' in r['status'] or (r['raw'].get('src_pictures') and r['raw']['frames_src'] != r['raw']['src_pictures']):
            classes.append('src-decode-count')  # source decode gives fewer frames than coded pictures: index N ambiguous
        if not r['raw']['ok'] and not classes:
            classes.append('D-raw-annexb-only')
        if not r['bytes'].get('ok'):
            classes.append('kept-bytes-differ')
        # v6 pass (2026-11-22, review finding 1): a row whose mux.py failed (validate.py: 'mux_error', no 'mp4') has no
        # decoder results at all; before this line it could fall through to PASS on the raw and byte checks alone.
        # Also a row with neither 'mp4' nor 'mux_error' although the source MP4 exists. STRICTER.
        if 'mux_error' in r:
            classes.append('MUX-ERROR')
            notes.append('mux.py failed: ' + (r['mux_error'] or '')[-160:])
        elif not m and os.path.exists(os.path.join(D, 'src', s + '.mp4')):
            classes.append('MP4-NOT-CHECKED')
        if m and m.get('ff_seek_mid_ok') is False:
            notes.append('ffmpeg mid seek differs from source seek' + (' (cut lands on the expected frame)' if m.get('ff_seek_mid_expected_frame') else ' (cut lands on a WRONG frame)'))
        g = m.get('sw_guessed_tb') if m else None
        if g and g.get('ts_ok') is not None and g['ts_ok'] != m['sw'].get('ts_ok'):
            notes.append(f"sw timestamps: guessed-time-base reading (tb {g.get('tb')}) says {g['ts_ok']}, container-time-base reading says {m['sw'].get('ts_ok')}")
        if r.get('tool_sha256'):
            notes.append('tool ' + r['tool_sha256']['pcmcut'][:12] + '/' + r['tool_sha256']['mux'][:12])
        if any(l.startswith('[h264') for l in r['raw']['stderr'].splitlines()):
            src_warn = any(l.startswith('[h264') for l in r['raw']['src_stderr'].splitlines())
            notes.append('raw decode: ffmpeg decoder warning' + (' (source decode warns too)' if src_warn else ' (new: source decode is clean)'))
        if r['bytes'].get('dropped_nonvcl_types_after_cut'):
            notes.append('dropped NAL types ' + str(r['bytes']['dropped_nonvcl_types_after_cut']))
        if r.get('hrd_exit4'):  # v5: pcmcut exit 4 = output written with a stated HRD violation (own class, not PASS)
            classes.append('HRD-VIOLATION')
            notes.append('pcmcut exit 4: ' + ' | '.join(r.get('tool_warnings') or [])[:200])
        if r.get('mux_warnings'):
            notes.append('mux WARNING: ' + ' | '.join(r['mux_warnings'])[:200])
        if not classes:
            classes.append('PASS')
    c = classes[0]
    cnt[c] += 1; per_src[s][c] += 1
    out.append(dict(src=s, N=N, cls=c, all_classes=classes, notes=notes, tool=r.get('tool'), hrd_exit4=bool(r.get('hrd_exit4')), raw=r.get('raw'), bytes=r.get('bytes'),
                    mp4={k: v for k, v in (r.get('mp4') or {}).items() if k != 'probe'}, refusal=r.get('refusal')))
shas = sorted({json.dumps(r.get('tool_sha256'), sort_keys=True) for r in rows.values()})
json.dump(dict(tool_sha256=[json.loads(x) for x in shas], counts=cnt, per_source=per_src, cases=out),
          open(os.path.join(D, OUTP or f'results{TAG}.json'), 'w'), indent=1)
print('tool versions in these rows:', shas)
tot = len(out); prod = sum(1 for o in out if not o['cls'].startswith('refused') and o['cls'] != 'C-filler-crash')
print(f'{tot} (file,N) cases over {len(per_src)} sources; {prod} produced output')
for k, v in cnt.most_common():
    print(f'{v:5d} {k}')
frames_ok = sum(1 for o in out if o['cls'] in ('PASS', 'HRD-VIOLATION', 'D-raw-annexb-only', 'F-mux-timebase', 'E-leading-picture'))
print('frames bit-exact (conclusive MP4 decoders) among produced:', frames_ok, '/', prod)
print('strict claim (frames exact everywhere incl. raw, zero warnings, right timestamps):',
      sum(1 for o in out if o['cls'] == 'PASS' and not any('new: source' in n for n in o['notes'])), '/', prod)
