"""bytecheck2.py : stricter kept-slice check for the rewritten pcmcut (which now also re-synthesizes some pictures
after the first copied one and drops some). Every source slice from picture first_copied_decode on, except pictures
the tool says it re-synthesized (pcm_after_copy) or dropped (dropped_after_copy), must appear in the cut, in order,
with identical RBSP apart from frame_num / pic_order_cnt_lsb bits; the cut's other VCL NAL units must number exactly
the tool's 'synthesized' count (one slice per synthesized picture). Also checks that each copied picture's non-VCL
prefix NAL units (SEI etc.) are carried. Uses only h264p.py.
usage: bytecheck2.py RESULTS.jsonl   (re-reads work/SRC/cut_N.h264 as currently on disk)"""
import json, os, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import h264p
D = os.path.dirname(os.path.abspath(__file__))


def same_mod_fields(a, b):
    ra, rb = a['rbsp'], b['rbsp']
    if len(ra) != len(rb) or a['type'] != b['type']:
        return False
    if ra == rb:
        return True
    h = a['h']
    allowed = set(range(h['fn_pos'], h['fn_pos'] + h['fn_len']))
    if 'lsb_pos' in h:
        allowed |= set(range(h['lsb_pos'], h['lsb_pos'] + h['lsb_len']))
    for i, (x, y) in enumerate(zip(ra, rb)):
        if x != y:
            for bit in range(8):
                if (x ^ y) >> (7 - bit) & 1 and i * 8 + bit not in allowed:
                    return False
    return True


# Sources whose first coded picture h264p counts but pcmcut (ffmpeg's CBS trace) does not: r_intra_refresh starts with a
# 92-byte type-1 NAL fragment that ffmpeg does not trace (pass 3: showall decode has 449 frames, the normal decode equals
# showall[57:], and pcmcut's display d = showall frame d+1). Picture indices from the tool are shifted by this offset.
PIC_OFFSET = {'r_intra_refresh': 1}


def check(src_h264, cut_h264, tool):
    s_nals, s_pics, s_sps, _, _ = h264p.parse_stream(open(src_h264, 'rb').read())
    h264p.display_order(s_pics, s_sps)
    c_nals, _, _, _, _ = h264p.parse_stream(open(cut_h264, 'rb').read())
    off = PIC_OFFSET.get(os.path.basename(src_h264)[:-5], 0)
    E = tool.get('first_copied_decode', tool['first_kept_decode']) + off
    skip = {d + off for d in set(tool.get('pcm_after_copy', [])) | set(tool.get('dropped_after_copy', []))}
    expect, prefix_expect = [], collections.Counter()
    for j in range(E, len(s_pics)):
        p = s_pics[j]
        if p['disp'] in skip:
            continue
        expect += [s_nals[k] for k in p['nals']]
        start = s_pics[j - 1]['nals'][-1] + 1 if j else 0
        for e in s_nals[start:p['first_nal']]:
            prefix_expect[e['type']] += 1
    c_vcl = [e for e in c_nals if e['type'] in (1, 5)]
    # greedy in-order subsequence match from the end
    i, unmatched = len(expect) - 1, 0
    for e in reversed(c_vcl):
        if i >= 0 and same_mod_fields(expect[i], e):
            i -= 1
        else:
            unmatched += 1
    c_types = collections.Counter(e['type'] for e in c_nals if e['type'] not in (1, 5))
    missing_nonvcl = {t: n - c_types.get(t, 0) for t, n in prefix_expect.items() if t not in (7, 8) and n > c_types.get(t, 0)}
    return dict(ok=i < 0 and unmatched == tool['synthesized'], expected_copied=len(expect), matched=len(expect) - 1 - i,
                unmatched_cut_slices=unmatched, tool_synthesized=tool['synthesized'], missing_prefix_nonvcl=missing_nonvcl)


def one(args):
    src, N, extra = args
    import subprocess, tempfile
    from validate import PY, SPIKE
    with tempfile.TemporaryDirectory() as td:
        cut = os.path.join(td, 'c.h264')
        p = subprocess.run([PY, os.path.join(SPIKE, 'pcmcut.py'), os.path.join(D, 'src', src + '.h264'), str(N), cut] + extra,
                           capture_output=True, text=True, timeout=300)
        if p.returncode not in (0, 4):  # v5: exit 4 = written, HRD violation stated
            return dict(src=src, N=N, refused=(p.stderr.strip().splitlines() or ['?'])[-1][:120])
        tool = json.loads(p.stdout)
        res = check(os.path.join(D, 'src', src + '.h264'), cut, tool)
    from validate import TOOL
    res.update(src=src, N=N, tool_sha256=TOOL)
    return res


if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    rows = [json.loads(l) for l in open(sys.argv[1])]
    extra = sys.argv[2:]
    todo = sorted({(r['src'], r['N']) for r in rows if 'tool' in r})
    with ProcessPoolExecutor(int(os.environ.get('PCM_JOBS', '4'))) as ex:
        out = list(ex.map(one, [(s, n, extra) for s, n in todo]))
    bad = [o for o in out if not o.get('ok') and 'refused' not in o]
    for b in bad[:20]:
        print('BAD', b)
    json.dump(out, open(sys.argv[1].replace('.jsonl', '-bytecheck2.json'), 'w'), indent=1)
    done = [o for o in out if 'refused' not in o]
    print(f'{len(done) - len(bad)}/{len(done)} ok; prefix non-VCL missing in',
          sum(1 for o in done if o['missing_prefix_nonvcl']), 'cases:', collections.Counter(t for o in done for t in o['missing_prefix_nonvcl']))
