"""seicheck.py [--only SUBSTR ...] [--max-per-src K] : HRD timing SEI on pcmcut outputs (Rec. ITU-T H.264 D.2.1/D.2.2,
C.1). For every source whose SPS signals NAL or VCL HRD parameters (CpbDpbDelaysPresentFlag = 1) or pic_struct_present_flag:
 - a buffering-period SEI (payload 0) is required in every IDR access unit (and recovery-point AUs);
 - a picture-timing SEI (payload 1) is required in every access unit.
Runs the pinned pcmcut (validate.SPIKE, i.e. PCM_TOOL_DIR) at up to K cut points per source, splits source and cut into
access units with ffmpeg's trace_headers (one 'Packet:' per AU from the h264 parser) and counts AUs missing the SEI, in the
source and in the cut. Writes seicheck.json with the tool checksums."""
import json, os, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V

FIELD = re.compile(r'\] \d+\s+(\S+)\s+[01]+ = (-?\d+)$')


def trace(path):
    """-> (sps flags dict, list of AUs: dict(idr, sei_types))"""
    try:
        p = subprocess.run([V.FF, '-hide_banner', '-v', 'info', '-i', path, '-c', 'copy', '-bsf:v', 'trace_headers', '-f', 'null', '-'],
                           capture_output=True, text=True, timeout=300)
    except subprocess.TimeoutExpired:
        return None, None
    sps, aus, cur, sect = {}, [], None, None
    for line in p.stderr.splitlines():
        if '] Packet:' in line:
            cur = dict(idr=False, sei=[], vcl=0); aus.append(cur); continue
        if line.endswith('Sequence Parameter Set'):
            sect = 'sps'; continue
        if line.endswith('Supplemental Enhancement Information'):
            sect = 'sei'; continue
        if line.endswith('Slice Header'):
            sect = 'slice'; continue
        if line.endswith('Picture Parameter Set') or line.endswith('Access Unit Delimiter'):
            sect = None; continue
        m = FIELD.search(line)
        if not m:
            continue
        k, val = m[1], int(m[2])
        if sect == 'sps' and k in ('nal_hrd_parameters_present_flag', 'vcl_hrd_parameters_present_flag', 'pic_struct_present_flag'):
            sps[k] = sps.get(k, 0) | val
        if sect == 'sei' and k == 'last_payload_type_byte' and cur is not None:
            cur['sei'].append(val)
        if sect == 'slice' and k == 'nal_unit_type' and cur is not None:
            cur['vcl'] += 1
            cur['idr'] |= val == 5
    # trace_headers prints the first packet's parameter sets before its 'Packet:' line: SEI seen before any packet
    # would be lost; the h264 parser attaches SPS/PPS/SEI to the following AU, so the order above is correct.
    return sps, [a for a in aus if a['vcl']]


def missing(aus, need_pt, need_bp):
    return dict(aus=len(aus),
                missing_pt=[k for k, a in enumerate(aus) if need_pt and 1 not in a['sei']],
                idr_missing_bp=[k for k, a in enumerate(aus) if need_bp and a['idr'] and 0 not in a['sei']])


def one(a):
    name, N = a
    src = os.path.join(V.SRC, name + '.h264')
    sps, saus = trace(src)
    need_pt = bool(sps.get('nal_hrd_parameters_present_flag') or sps.get('vcl_hrd_parameters_present_flag') or sps.get('pic_struct_present_flag'))
    need_bp = bool(sps.get('nal_hrd_parameters_present_flag') or sps.get('vcl_hrd_parameters_present_flag'))
    out = os.path.join(V.D, 'work-sei' + os.environ.get('PCM_RESULT_SUFFIX', ''), name, f'cut_{N}.h264')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'pcmcut.py'), src, str(N), out], timeout=300)
    row = dict(src=name, N=N, sps=sps, need_pt=need_pt, need_bp=need_bp, source=missing(saus, need_pt, need_bp))
    if rc == 4:
        row['hrd_exit4'] = [l for l in se.splitlines() if l.startswith('WARNING')][:3]  # v5: output written, HRD violation stated
    elif rc:
        row['refused'] = (se.strip().splitlines() or ['?'])[-1][:200]
        return row
    tool = json.loads(so)
    _, caus = trace(out)
    row['tool'] = {k: tool[k] for k in ('synthesized', 'hidden', 'synthesized_types')}
    row['cut'] = missing(caus, need_pt, need_bp)
    row['cut_first_au_sei'] = caus[0]['sei'] if caus else None
    return row


if __name__ == '__main__':
    args = sys.argv[1:]
    only = [a for i, a in enumerate(args) if i and args[i - 1] == '--only']
    K = int(args[args.index('--max-per-src') + 1]) if '--max-per-src' in args else 3
    names = sorted(f[:-5] for f in os.listdir(V.SRC) if f.endswith('.h264'))
    names = [n for n in names if any(o in n for o in only)] if only else names
    # which sources signal HRD / pic_struct at all
    flags, todo = {}, []
    for n in names:
        sps, _ = trace(os.path.join(V.SRC, n + '.h264'))
        flags[n] = sps
        if not sps or not any(sps.values()):
            continue
        ns = V.pick_ns(V.source_info(n))
        if len(ns) > K:
            ns = [ns[(len(ns) - 1) * k // (K - 1)] for k in range(K)]
        todo += [(n, N) for N in ns]
    print(len(todo), 'cases over', len({t[0] for t in todo}), 'HRD/pic_struct sources', flush=True)
    with ProcessPoolExecutor(int(os.environ.get('PCM_JOBS', '4'))) as ex:
        rows = list(ex.map(one, todo))
    for r in rows:
        r['tool_sha256'] = V.TOOL
        c = r.get('cut')
        print(r['src'], r['N'], 'refused' if 'refused' in r else
              f"cut AUs {c['aus']} missing PT {len(c['missing_pt'])} (first {c['missing_pt'][:6]}), IDR missing BP {c['idr_missing_bp']}; "
              f"source missing PT {len(r['source']['missing_pt'])}, IDR missing BP {len(r['source']['idr_missing_bp'])}; synth {r['tool']['synthesized']}")
    json.dump(dict(tool=V.TOOL, sps_flags=flags, rows=rows), open(os.path.join(V.D, f"seicheck{os.environ.get('PCM_RESULT_SUFFIX', '')}.json"), 'w'), indent=1)
