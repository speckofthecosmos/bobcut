"""ctscheck.py RESULTS.jsonl WORKDIR : timestamp check for sources whose harness-built source MP4 cannot serve as the
timestamp reference (its pts, from h264p's display order, are not monotonic in ffmpeg's output order: MMCO 5 streams such
as c_MR4/MR5_TANDBERG_C). The source MP4's sorted presentation times are a uniform 1/30 s grid (mkmp4.py), so the cut's
frames, in ffmpeg's output order, must be at k/30 s exactly (tolerance 1.1 ms, as everywhere) and strictly increasing.
Validator pass 3, 2026-11-22."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V
rows = [json.loads(l) for l in open(sys.argv[1])]
wd = sys.argv[2]
out = []
for r in rows:
    if 'mp4' not in r:
        continue
    info = V.source_info(r['src'])
    sp = sorted(info['mp4_sw_dtb']['pts'])
    uniform = all(abs((b - a) - 1 / 30) <= 0.0011 for a, b in zip(sp, sp[1:]))
    mono = all(b > a for a, b in zip(info['mp4_sw_dtb']['pts'], info['mp4_sw_dtb']['pts'][1:]))
    c = V.framemd5(os.path.join(wd, r['src'], f"cut_{r['N']}.mp4"), mp4=True, demux_tb=True)
    p = c['pts']
    ok = bool(p) and all(abs(t - k / 30) <= 0.0011 for k, t in enumerate(p))
    out.append(dict(src=r['src'], N=r['N'], src_sorted_uniform=uniform, src_output_order_monotonic=mono, cut_ts_ok=ok,
                    first_bad=next(((k, t) for k, t in enumerate(p) if abs(t - k / 30) > 0.0011), None), tool_sha256=r.get('tool_sha256')))
json.dump(out, open(sys.argv[1].replace('.jsonl', '-ctscheck.json'), 'w'), indent=1)
import collections
print(collections.Counter((o['src'], o['src_output_order_monotonic'], o['cut_ts_ok']) for o in out))
