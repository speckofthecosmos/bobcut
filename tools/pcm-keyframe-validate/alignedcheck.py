"""alignedcheck.py SRC REF_KIND [N...] : every-N check of the pinned pcmcut (PCM_TOOL_DIR) against an explicitly
display-aligned reference, raw and in three MP4 decoders, for sources whose default ffmpeg decode does not give one
frame per coded picture (validator pass 3, 2026-11-22).
  REF_KIND = showall:K  reference frame for display index d = showall decode frame d+K, and only d >= the first index the
                        normal decode outputs is decodable (normal decode must equal showall[K+first:]; asserted).
             strict     reference = '-strict 1' decode.
Reference and every cut decode are hashed as NV12 (sw decodes converted with -vf format=nv12, VideoToolbox frames
downloaded as nv12, AVFoundation hashes NV12 rows), so all three decoders are compared to one reference.
Per N: pcmcut -> raw sw decode (tail after the tool's hidden count must equal the reference from N, count exact);
mux.py with SRC.mp4 -> sw, VT, AVF decodes (must equal the reference from N, same count).
AVFoundation's decoder output is NOT bit-identical to ffmpeg's on every stream (r_intra_refresh: 0 of 284 frames equal,
measured), so --avf-ref MP4:D0 gives an AVFoundation reference instead: an MP4 (built by mkmp4.py from the source
starting at an IDR) whose AVF frame j is display D0+j; cut AVF frames at displays >= D0 are compared to it, and frames
before D0 are reported as not checkable in AVF.
Every row carries the tool checksums. Output: work-B<suffix>/SRC/aligned-SRC.jsonl"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V


def fm(path, extra_in=(), hw=False, nv12=True, timeout=120):
    cmd = [V.FF, '-hide_banner', '-nostdin', '-v', 'warning'] + list(extra_in)
    if hw:
        cmd += ['-hwaccel', 'videotoolbox', '-hwaccel_output_format', 'videotoolbox_vld']
    cmd += ['-i', path, '-map', '0:v:0', '-fps_mode', 'passthrough']
    if hw:
        cmd += ['-vf', 'hwdownload,format=nv12']
    elif nv12:
        cmd += ['-vf', 'format=nv12']
    cmd += ['-f', 'framemd5', '-']
    rc, out, err = V.run(cmd, timeout)
    return [l.split(',')[5].strip() for l in out.splitlines() if l and not l.startswith('#')], rc, err.strip()


def main():
    argv = sys.argv[1:]
    avf_ref = None
    if '--avf-ref' in argv:
        i = argv.index('--avf-ref'); f_, d0 = argv[i + 1].rsplit(':', 1); del argv[i:i + 2]
        avf_ref = (int(d0), V.avf_frames(f_)['hashes'])
    src, kind = argv[0], argv[1]
    Ns = [int(x) for x in argv[2:]] or None
    tag = os.environ.get('PCM_RESULT_SUFFIX', '-v4')
    wd = os.path.join(V.D, 'work-B' + tag, src); os.makedirs(wd, exist_ok=True)
    h264, mp4 = os.path.join(V.SRC, src + '.h264'), os.path.join(V.SRC, src + '.mp4')
    normal, _, _ = fm(h264)
    if kind.startswith('showall'):
        K = int(kind.split(':')[1])
        allf, _, _ = fm(h264, ['-flags2', '+showall'])
        first = len(allf) - len(normal) - K
        assert allf[K + first:] == normal, 'normal decode is not the showall tail'
        ref = allf[K:]; decodable_from = first
    else:
        ref, _, _ = fm(h264, ['-strict', '1']); decodable_from = 0
    print(f'{src}: reference {len(ref)} frames, decodable from display {decodable_from}', flush=True)
    sha = {'pcmcut': V._sha(os.path.join(V.SPIKE, 'pcmcut.py')), 'mux': V._sha(os.path.join(V.SPIKE, 'mux.py')), 'dir': V.SPIKE}
    outp = os.path.join(wd, f'aligned-{src}.jsonl')
    with open(outp, 'w') as f:
        for N in (Ns if Ns is not None else range(len(ref))):
            cut = os.path.join(wd, f'cut_{N}.h264')
            row = dict(src=src, N=N, ref_kind=kind, ref_frames=len(ref), decodable_from=decodable_from, tool_sha256=sha)
            rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'pcmcut.py'), h264, str(N), cut], 300)
            if rc == 4:
                row['hrd_exit4'] = True; rc = 0  # v5: written, HRD violation stated
            if rc:
                row['status'] = 'refused' if N < decodable_from else 'refused-decodable'
                row['refusal'] = (se.strip().splitlines() or ['?'])[-1][:200]
            else:
                tool = json.loads(so); H = tool['hidden']; exp = ref[N:]
                row['hidden'] = H
                got, rc2, err = fm(cut)
                res = dict(raw=got[H:] == exp and len(got) - H == len(exp))
                row['raw_frames'] = [len(got), H, len(exp)]; row['raw_stderr'] = err[:200]
                m = cut[:-5] + '.mp4'
                rcm, _, sem = V.run([V.PY, os.path.join(V.SPIKE, 'mux.py'), cut, mp4, m], 300)
                if rcm:
                    row['mux_error'] = sem.strip()[-200:]
                else:
                    for k, (g, _, e) in (('sw', fm(m)), ('vt', fm(m, hw=True))):
                        res[k] = g == exp; row[k + '_frames'] = len(g)
                        if g != exp:
                            row[k + '_first_diff'] = next((i for i, (a, b) in enumerate(zip(g, exp)) if a != b), min(len(g), len(exp)))
                    a = V.avf_frames(m); row['avf_frames'] = len(a['hashes']); row['avf_stderr'] = a['stderr'][:150]
                    if avf_ref is None:
                        res['avf'] = a['hashes'] == exp
                    else:
                        d0, rh = avf_ref; k0 = max(d0 - N, 0)  # first cut index at display >= d0
                        want = rh[N + k0 - d0:]
                        res['avf'] = len(a['hashes']) == len(exp) and a['hashes'][k0:] == want
                        row['avf_checked_from_display'] = N + k0; row['avf_unchecked_frames'] = k0
                row['ok'] = res
                if N < decodable_from:
                    row['status'] = 'WRONG-produced-before-decodable'
                else:
                    row['status'] = 'PASS' if all(res.values()) and 'mux_error' not in row else 'FAIL'
            f.write(json.dumps(row) + '\n'); f.flush()
            print(json.dumps({k: row.get(k) for k in ('N', 'status', 'ok', 'refusal')}), flush=True)


if __name__ == '__main__':
    main()
