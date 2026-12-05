"""n0all.py TAG : N=0 on EVERY source in src/ (validator, v6 pass, 2026-11-22). Per source: validate.case(src, 0, mp4=True)
(the full per-case checks: raw decode, kept bytes, MP4 in ffmpeg sw / VideoToolbox / AVFoundation, image generator, ffmpeg
seek), with the pinned tool (PCM_TOOL_DIR), cuts in work-n0-TAG/. Plus, per produced cut, an own byte comparison of the cut
.h264 with the source .h264: NAL units in order, which differ (expected: only SPS units, by the reorder declaration), and
pcmcut's summary flag copied_unchanged. Serial. Writes results-n0-TAG.jsonl (rows carry tool checksums)."""
import json, os, sys
D = os.path.dirname(os.path.abspath(__file__))
TAG = sys.argv[1]
os.environ['PCM_WORK'] = os.path.join(D, f'work-n0-{TAG}')
sys.path.insert(0, D)
import validate as V, h264p

out = os.path.join(D, f'results-n0-{TAG}.jsonl')
done = {json.loads(l)['src'] for l in open(out)} if os.path.exists(out) else set()
names = sorted(f[:-5] for f in os.listdir(V.SRC) if f.endswith('.h264'))
with open(out, 'a') as fo:
    for n in names:
        if n in done:
            continue
        r = V._case((n, 0, True))
        cut = os.path.join(V.WORK, n, 'cut_0.h264')
        if os.path.exists(cut) and r.get('status') not in ('refused',):
            try:
                a = [x for _, x in h264p.split_annexb(open(os.path.join(V.SRC, n + '.h264'), 'rb').read())]
                b = [x for _, x in h264p.split_annexb(open(cut, 'rb').read())]
                diff = [k for k in range(min(len(a), len(b))) if a[k] != b[k]]
                r['n0_bytes'] = dict(src_nals=len(a), cut_nals=len(b), differing=len(diff),
                                     differing_types=sorted({a[k][0] & 31 for k in diff}),
                                     first_diffs=diff[:5], identical=a == b)
            except Exception as e:
                r['n0_bytes'] = dict(error=repr(e)[:200])
        fo.write(json.dumps(r) + '\n'); fo.flush()
        print(n, r.get('status'), (r.get('refusal') or '')[:80], r.get('n0_bytes'), flush=True)
