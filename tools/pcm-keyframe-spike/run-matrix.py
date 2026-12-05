"""Run pcmcut over the case matrix. Per case: raw Annex B stream verified with ffmpeg software decode, then muxed
to MP4 (mux.py) and verified with ffmpeg software, ffmpeg+VideoToolbox and AVFoundation. Writes work/results.json."""
import json, subprocess, sys
PY = '.venv/bin/python'
CASES = [  # (source, cut display index, extra args)
    ('a_cabac_r1', 1, []), ('a_cabac_r1', 45, []), ('a_cabac_r1', 89, []),
    ('b_cavlc_r1', 45, []), ('a_cabac_r1', 45, ['--new-pps']), ('b_cavlc_r1', 45, ['--new-pps']),
    ('e_1080_r1', 45, []),
    ('f_slices4_r1', 45, []),
    ('h_vt', 45, []), ('h_vt', 13, []),
    ('c_cabac_r3', 45, ['--only-cut']), ('c_cabac_r3', 45, []),
    ('g_r16', 45, ['--only-cut']), ('g_r16', 45, []),
    ('i_bf2_nopyr_r1', 45, []), ('i_bf2_nopyr_r1', 46, []), ('i_bf2_nopyr_r1', 47, []),
    ('d_x264default', 44, ['--only-cut']), ('d_x264default', 45, []), ('d_x264default', 46, []), ('d_x264default', 47, []), ('d_x264default', 48, []), ('d_x264default', 77, []),
    ('j_open', 45, []), ('j_open', 50, []), ('j_open', 31, []),
]
only = sys.argv[1:]
res = []
def ver(src, f, n, h, m):
    q = subprocess.run([PY, 'verify.py', f'src/{src}.h264', f, str(n), str(h), m], capture_output=True, text=True)
    r = json.loads(q.stdout) if q.stdout.strip() else {'error': q.stderr[-300:]}
    return ('OK' if r.get('identical') else f"DIFF({r.get('n_diff')} first={r.get('first_diff')} got={r.get('frames_got')}/{r.get('frames_expected')})") + (f" warn={r['warnings']}:{r['warn_sample'][:1]}" if r.get('warnings') else '')
for src, n, extra in CASES:
    tag = f"{src}_{n}" + ''.join(e.replace('--', '_').replace('-', '') for e in extra)
    if only and not any(o in tag for o in only):
        continue
    out = f'work/{tag}.h264'
    p = subprocess.run([PY, 'pcmcut.py', f'src/{src}.h264', str(n), out, *extra], capture_output=True, text=True)
    row = {'case': tag}
    if p.returncode:
        row['build_error'] = (p.stderr.strip().splitlines() or ['?'])[-1]
        res.append(row); print(json.dumps(row)); continue
    c = row['cut'] = json.loads(p.stdout)
    row['raw_sw'] = ver(src, out, n, c['hidden'], 'sw')
    mp4 = out.replace('.h264', '.mp4')
    m = subprocess.run([PY, 'mux.py', out, f'src/{src}.mp4', mp4], capture_output=True, text=True)
    if m.returncode:
        row['mux_error'] = m.stderr[-300:]
    else:
        for mode in ('sw', 'vt', 'avf'):
            row['mp4_' + mode] = ver(src, mp4, n, 0, mode)
    res.append(row)
    print(json.dumps({k: row[k] for k in row if k != 'cut'} | {'plan': c['synthesized_types'], 'hidden': c['hidden'], 'leading': c['leading_pictures'], 'bytes': c['pcm_bytes'], 's': c['seconds_total']}))
json.dump(res, open('work/results' + ('-' + '-'.join(only) if only else '') + '.json', 'w'), indent=1)
