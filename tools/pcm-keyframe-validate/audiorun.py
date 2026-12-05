"""audiorun.py TAG : audio baseline over sources that carry audio. For each (h264, audio-carrying original, N) case:
pinned pcmcut (validate.SPIKE = PCM_TOOL_DIR) -> mux.py with the audio-carrying original -> audiocheck.check.
Outputs in work-audio/TAG/, results in results-audio-TAG.json (with tool checksums). Exit 1 if any case is not PASS."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V
import audiocheck

CASES = [  # (pcmcut input, original with audio, N)
    ('src/n09_vfr_with_audio.h264', 'src/n09_vfr_with_audio.av.mp4', 1),
    ('src/n09_vfr_with_audio.h264', 'src/n09_vfr_with_audio.av.mp4', 47),
    ('src/n09_vfr_with_audio.h264', 'src/n09_vfr_with_audio.av.mp4', 70),
    ('src/r_thezerotheorem_cut.h264', 'dl/fate2/h264_thezerotheorem-cut.mp4', 5),
    ('src/r_thezerotheorem_cut.h264', 'dl/fate2/h264_thezerotheorem-cut.mp4', 12),
    ('src/r_wwwq_cut.h264', 'dl/fate2/h264_wwwq_cut.mp4', 22),  # truncated FATE file: audio runs past the last video frame
]

if __name__ == '__main__':
    tag = sys.argv[1] if len(sys.argv) > 1 else 'run'
    wd = os.path.join(V.D, 'work-audio', tag)
    os.makedirs(wd, exist_ok=True)
    rows = []
    for h264, orig, N in CASES:
        h264, orig = os.path.join(V.D, h264), os.path.join(V.D, orig)
        base = os.path.join(wd, f'{os.path.basename(h264)[:-5]}_{N}')
        row = dict(h264=h264, orig=orig, N=N, tool_sha256=V._sha(os.path.join(V.SPIKE, 'pcmcut.py')) and {'pcmcut': V._sha(os.path.join(V.SPIKE, 'pcmcut.py')), 'mux': V._sha(os.path.join(V.SPIKE, 'mux.py'))})
        rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'pcmcut.py'), h264, str(N), base + '.h264'], timeout=300)
        if rc == 4:
            row['hrd_exit4'] = True; rc = 0  # v5: written, HRD violation stated
        if rc:
            row['status'] = 'refused'; row['refusal'] = (se.strip().splitlines() or ['?'])[-1][:200]; rows.append(row); continue
        rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'mux.py'), base + '.h264', orig, base + '.mp4'], timeout=300)
        row['mux_stdout'] = so.strip()[-400:]
        if rc:
            row['status'] = 'mux-error'; row['mux_error'] = se.strip()[-300:]; rows.append(row); continue
        try:
            r = audiocheck.check(base + '.mp4', orig, N)
        except Exception as e:
            row['status'] = 'check-error'; row['error'] = repr(e)[:300]; rows.append(row); continue
        row.update(status=r['status'], audio=r)
        rows.append(row)
        print(os.path.basename(base), r['status'], [(a.get('present'), a.get('copied'), a.get('offset_s'), a.get('start_s'), a.get('duration_s'), a.get('duration_expected_s')) for a in r['streams']], flush=True)
    json.dump(dict(tool=V.TOOL, rows=rows), open(os.path.join(V.D, f'results-audio-{tag}.json'), 'w'), indent=1)
    ok = sum(r['status'] == 'PASS' for r in rows)
    print(f'{ok}/{len(rows)} PASS; tool {V.TOOL}')
    sys.exit(0 if ok == len(rows) else 1)
