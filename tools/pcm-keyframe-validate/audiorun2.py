"""audiorun2.py TAG : audio over every audio-carrying source (validator pass 3, 2026-11-22). Per (h264, original, N):
pinned pcmcut (PCM_TOOL_DIR) -> mux.py -> audiocheck.check (packets: copied, A/V offset, start, end; 1-sample tolerance)
and avsync.check (decoded samples in ffmpeg and AVFoundation: lag error in samples, 0 = the source's A/V relation).
Sources: the FATE/real originals (n09, thezerotheorem at every N, wwwq) and the validator's own src-audio/ (gen-audio.sh).
Writes results-audio2-TAG.jsonl (each row with the tool checksums). Serial (one decode job)."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V, audiocheck, avsync

cases = [('src/n09_vfr_with_audio.h264', 'src/n09_vfr_with_audio.av.mp4', n) for n in (1, 10, 23, 24, 47, 60, 70, 71)]
cases += [('src/r_thezerotheorem_cut.h264', 'dl/fate2/h264_thezerotheorem-cut.mp4', n) for n in range(0, 13)]
cases += [('src/r_wwwq_cut.h264', 'dl/fate2/h264_wwwq_cut.mp4', 22)]
for f in sorted(os.listdir(os.path.join(V.D, 'src-audio'))):
    if f.endswith('.h264'):
        b = f[:-5]; orig = next(f'src-audio/{b}{e}' for e in ('.mp4', '.mov') if os.path.exists(os.path.join(V.D, 'src-audio', b + e)))
        cases += [(f'src-audio/{f}', orig, n) for n in (1, 14, 29, 30, 31, 75, 179)]
tag = sys.argv[1]
if '--resync' in sys.argv:  # recompute avsync only, on the cut files already made (after an avsync.py fix)
    fn = os.path.join(V.D, f'results-audio2-{tag}.jsonl'); rows = [json.loads(l) for l in open(fn)]
    for row in rows:
        if 'avsync' in row or 'avsync_error' in row:
            mp4 = os.path.join(V.D, 'work-audio', tag + '-2', f"{os.path.basename(row['h264'])[:-5]}_{row['N']}.mp4")
            try:
                row['avsync'] = avsync.check(mp4, os.path.join(V.D, row['orig']), row['N']); row.pop('avsync_error', None)
            except Exception as e:
                row['avsync_error'] = repr(e)[:300]
            s = row.get('avsync') or {}
            print(os.path.basename(mp4), row['status'], {d: (s.get(d) or {}).get('error_samples', (s.get(d) or {}).get('error')) for d in ('ffmpeg', 'avf')}, flush=True)
    open(fn, 'w').write(''.join(json.dumps(r) + '\n' for r in rows)); sys.exit(0)
wd = os.path.join(V.D, 'work-audio', tag + '-2'); os.makedirs(wd, exist_ok=True)
sha = {'pcmcut': V._sha(os.path.join(V.SPIKE, 'pcmcut.py')), 'mux': V._sha(os.path.join(V.SPIKE, 'mux.py')), 'dir': V.SPIKE}
with open(os.path.join(V.D, f'results-audio2-{tag}.jsonl'), 'w') as fo:
    for h264, orig, N in cases:
        h264a, origa = os.path.join(V.D, h264), os.path.join(V.D, orig)
        base = os.path.join(wd, f'{os.path.basename(h264)[:-5]}_{N}')
        row = dict(h264=h264, orig=orig, N=N, tool_sha256=sha)
        rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'pcmcut.py'), h264a, str(N), base + '.h264'], 300)
        if rc == 4:
            row['hrd_exit4'] = True; rc = 0  # v5: written, HRD violation stated
        if rc:
            row['status'] = 'refused'; row['refusal'] = (se.strip().splitlines() or ['?'])[-1][:200]
        else:
            rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'mux.py'), base + '.h264', origa, base + '.mp4'], 300)
            row['mux_stdout'] = so.strip()[-600:]
            row['mux_warnings'] = [l for l in se.splitlines() if l.startswith('WARNING')][:6]
            if rc:
                row['status'] = 'mux-refused' if rc == 3 else 'mux-error'; row['mux_error'] = se.strip()[-300:]
            else:
                try:
                    a = audiocheck.check(base + '.mp4', origa, N); row['audiocheck'] = a; row['status'] = a['status']
                except Exception as e:
                    row['status'] = 'check-error'; row['error'] = repr(e)[:300]
                try:
                    row['avsync'] = avsync.check(base + '.mp4', origa, N)
                except Exception as e:
                    row['avsync_error'] = repr(e)[:300]
        fo.write(json.dumps(row) + '\n'); fo.flush()
        s = row.get('avsync') or {}
        print(os.path.basename(base), row['status'], row.get('refusal', '') or row.get('mux_error', '')[-120:],
              {d: (s.get(d) or {}).get('error_samples', (s.get(d) or {}).get('error')) for d in ('ffmpeg', 'avf')}, flush=True)
