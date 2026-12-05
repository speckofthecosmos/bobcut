"""hrdrun5.py TAG [--jobs J] : the validator's hrdcheck (own C.1 model) on cuts of every HRD-signalling source at EVERY N,
default spacing and --no-space (validator, v5 pass, 2026-11-22). Per cut: pcmcut exit code and its stderr WARNING, my
model's underflow / overflow per HRD set, and whether the tool's verdict (exit 4) agrees with mine (exit 4 <=> my model
finds an underflow or overflow, or an AU larger than the CPB). Sources: every source whose SPS has nal/vcl HRD
parameters (seicheck's flags). Writes results-hrd-TAG.jsonl (rows carry tool checksums), cuts in work-hrd-TAG/."""
import json, os, sys
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V, hrdcheck

SRCS = ['r_wwwq_cut', 's21_nalhrd_cbr', 'c_CVSE2_Sony_B', 'r_SonyXAVC_LongGOP_green_pixel', 'r_displaymatrix', 'r_mixed_nal_coding',
        'r_thezerotheorem_cut', 'r_white_zombie_scrunch_part']
TAG = sys.argv[1]
WD = os.path.join(V.D, f'work-hrd-{TAG}')
SHA = {'pcmcut': V._sha(os.path.join(V.SPIKE, 'pcmcut.py')), 'mux': V._sha(os.path.join(V.SPIKE, 'mux.py')), 'dir': V.SPIKE}


def one(a):
    s, N, mode = a
    os.makedirs(os.path.join(WD, s), exist_ok=True)
    out = os.path.join(WD, s, f'cut_{N}{mode}.h264')
    row = dict(src=s, N=N, mode=mode or 'default', tool_sha256=SHA)
    rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'pcmcut.py'), os.path.join(V.SRC, s + '.h264'), str(N), out] + ([mode] if mode else []), 300)
    row['rc'] = rc; row['warnings'] = [l for l in se.splitlines() if l.startswith('WARNING')]
    if rc not in (0, 4):
        row['status'] = 'refused'; row['refusal'] = (se.strip().splitlines() or ['?'])[-1][:200]; return row
    try:
        row['tool_hrd'] = json.loads(so).get('timing_sei')
    except Exception:
        pass
    try:
        h = hrdcheck.check(out)
    except Exception as e:
        row['status'] = 'check-error'; row['error'] = repr(e)[:300]; return row
    row['sets'] = [dict(set=r['set'], cbr=r['cbr'], underflow=len(r['underflow']), first_underflow=r['underflow'][:3], overflow=len(r['overflow']),
                        larger_than_cpb=r['aus_larger_than_cpb'], bp_sum_constant=r['bp_sum_constant'], c15_c16=r['c15_c16_count'],
                        out_order_mismatch=r.get('output_order_vs_poc_mismatch_periods'), conforms=r['conforms']) for r in h['results']]
    row['warning_model'] = h.get('warning')
    mine_bad = any(x['underflow'] or x['overflow'] or x['larger_than_cpb'] for x in row['sets'])
    row['mine_bad'] = mine_bad
    row['agree'] = (rc == 4) == mine_bad
    row['status'] = ('exit4' if rc == 4 else 'exit0') + ('-model-bad' if mine_bad else '-model-ok')
    return row


if __name__ == '__main__':
    jobs = int(sys.argv[sys.argv.index('--jobs') + 1]) if '--jobs' in sys.argv else 1
    only = [a for i, a in enumerate(sys.argv) if i and sys.argv[i - 1] == '--only']
    todo = []
    for s in SRCS:
        if only and s not in only:
            continue
        T = len(V.source_info(s)['raw']['hashes'])
        todo += [(s, N, m) for m in ('', '--no-space') for N in range(T)]
    print(len(todo), 'cuts', flush=True)
    with ProcessPoolExecutor(jobs) as ex, open(os.path.join(V.D, f'results-hrd-{TAG}.jsonl'), 'a') as f:
        for r in ex.map(one, todo):
            f.write(json.dumps(r) + '\n'); f.flush()
            print(r['src'], r['N'], r['mode'], r['status'], r.get('agree'), [(x['set'], x['underflow'], x['overflow'], x['larger_than_cpb']) for x in r.get('sets', [])], r.get('refusal', '')[:80], flush=True)
