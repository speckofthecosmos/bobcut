"""bscheck.py TAG : bitstring 4.4.0 vs 5.0.0 output identity (validator, v5 pass, 2026-11-22). Two separate venvs made by
the validator (venv-bs440, venv-bs500: uv venv on Homebrew Python 3.15.2, av==19.0.2 + bitstring==X). Per case: pinned
pcmcut + mux.py run under each venv into separate dirs; compares .h264, .aus.json, .mp4 bytes, pcmcut exit code, and its
JSON summary with the timing fields (seconds_*) removed. Cases: every 11th produced row of results-sampled-v4.jsonl plus
every HRD source, MinCR fix and audio cases named below. Writes results-bitstring-TAG.jsonl."""
import json, os, subprocess, sys, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V

D = V.D
VENVS = {'4.4.0': os.path.join(D, 'venv-bs440/bin/python'), '5.0.0': os.path.join(D, 'venv-bs500/bin/python')}
rows = [json.loads(l) for l in open(os.path.join(D, 'results-sampled-v4.jsonl'))]
prod = [r for r in rows if 'tool' in r]
cases = [(r['src'], r['N'], f'src/{r["src"]}.h264', f'src/{r["src"]}.mp4', []) for r in prod[::11]]
cases += [(s, n, f'src/{s}.h264', f'src/{s}.mp4', []) for s, n in [('s21_nalhrd_cbr', 1), ('s21_nalhrd_cbr', 29), ('r_wwwq_cut', 2), ('r_wwwq_cut', 14),
                                                                      ('c_CVSE2_Sony_B', 2), ('s08_bf3_normal_wp1_r4', 5), ('s09_bf3_none_wp1', 39)]]
cases += [('r_wwwq_cut', 3, 'src/r_wwwq_cut.h264', 'src/r_wwwq_cut.mp4', ['--no-space'])]
cases += [(os.path.basename(h)[:-5], n, h, o, []) for h, o, n in [('src-audio/a02_aac_noelst.h264', 'src-audio/a02_aac_noelst.mp4', 30),
                                                                   ('src-audio/a04_ac3.h264', 'src-audio/a04_ac3.mp4', 179),
                                                                   ('src-audio-v5/b02_three_tracks.h264', 'src-audio-v5/b02_three_tracks.mp4', 31)]]
cases += [('r_thezerotheorem_cut', 5, 'src/r_thezerotheorem_cut.h264', 'dl/fate2/h264_thezerotheorem-cut.mp4', ['--match-implicit-priming'])]


def md5(p):
    try:
        return hashlib.md5(open(p, 'rb').read()).hexdigest()
    except OSError:
        return None


def run(py, a, t=300):
    try:
        p = subprocess.run([py] + a, capture_output=True, text=True, timeout=t)
        return p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired:
        return -999, '', 'TIMEOUT'


if __name__ == '__main__':
    tag = sys.argv[1]
    sha = {'pcmcut': V._sha(os.path.join(V.SPIKE, 'pcmcut.py')), 'mux': V._sha(os.path.join(V.SPIKE, 'mux.py')), 'dir': V.SPIKE}
    wd = os.path.join(D, 'work-bitstring', tag)
    s = set(); cases = [c for c in cases if not ((c[0], c[1], tuple(c[4])) in s or s.add((c[0], c[1], tuple(c[4]))))]
    print(len(cases), 'cases', flush=True)
    with open(os.path.join(D, f'results-bitstring-{tag}.jsonl'), 'w') as fo:
        for name, N, h, o, flags in cases:
            row = dict(src=name, N=N, flags=flags, tool_sha256=sha, res={})
            for ver, py in VENVS.items():
                od = os.path.join(wd, ver, name); os.makedirs(od, exist_ok=True)
                cut = os.path.join(od, f'cut_{N}{"".join(flags)}.h264')
                pf = [f for f in flags if f == '--no-space']
                rc, so, se = run(py, [os.path.join(V.SPIKE, 'pcmcut.py'), os.path.join(D, h), str(N), cut] + pf)
                try:
                    j = json.loads(so); summ = {k: v for k, v in j.items() if not k.startswith('seconds')}
                except Exception:
                    summ = None
                r = dict(rc=rc, summary=summ, h264=md5(cut), aus=md5(cut + '.aus.json'), err_tail=se.strip()[-160:])
                if rc in (0, 4) and os.path.exists(os.path.join(D, o)):
                    mp4 = cut[:-5] + '.mp4'
                    r['mux_rc'], _, mse = run(py, [os.path.join(V.SPIKE, 'mux.py'), cut, os.path.join(D, o), mp4] + flags)
                    r['mp4'] = md5(mp4); r['mux_err_tail'] = mse.strip()[-160:]
                row['res'][ver] = r
            a, b = row['res']['4.4.0'], row['res']['5.0.0']
            row['identical'] = all(a.get(k) == b.get(k) for k in ('rc', 'summary', 'h264', 'aus', 'mux_rc', 'mp4'))
            row['produced'] = a['rc'] in (0, 4)
            fo.write(json.dumps(row) + '\n'); fo.flush()
            print(name, N, flags, 'rc', a['rc'], b['rc'], 'identical', row['identical'], 'mp4', a.get('mp4') == b.get('mp4'), flush=True)
