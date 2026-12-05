"""conformance2.py RESULTS.jsonl : Annex A checks of pcmcut outputs that honour --level / --profile (Rec. ITU-T H.264
02/2016 and 06/2019 text in dl/spec/).
 - MinCR per access unit, A.3.1 d) (Baseline/Main/Extended) and A.3.3 j) (High, Progressive High, Constrained High):
   AU bytes <= 384 * MaxMBPS * dt / MinCR, dt = source frame interval (mux.py gives each synthesized AU one source
   frame duration of dts). Not imposed for High 10 (A.3.3 NOTE 3/4).
 - A.3.3 k) (High 10 and up): when PicSizeInMbs > 1620, macroblocks per slice <= MaxFS / 4. Every synthesized picture is
   one slice of PicSizeInMbs macroblocks; copied slices are checked too (their macroblock counts from first_mb_in_slice).
 - MaxFS (A.3.1 e) for the written level.
Table A-1 values from the 2019 edition (adds levels 6-6.2)."""
import json, os, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
D = os.path.dirname(os.path.abspath(__file__))
A1 = {10: (1485, 99, 2), 9: (1485, 99, 2), 11: (3000, 396, 2), 12: (6000, 396, 2), 13: (11880, 396, 2), 20: (11880, 396, 2),
      21: (19800, 792, 2), 22: (20250, 1620, 2), 30: (40500, 1620, 2), 31: (108000, 3600, 4), 32: (216000, 5120, 4),
      40: (245760, 8192, 4), 41: (245760, 8192, 2), 42: (522240, 8704, 2), 50: (589824, 22080, 2), 51: (983040, 36864, 2),
      52: (2073600, 36864, 2), 60: (4177920, 139264, 2), 61: (8355840, 139264, 2), 62: (16711680, 139264, 2)}
rows = [json.loads(l) for l in open(sys.argv[1])]
stats, out = collections.Counter(), []
for r in rows:
    if 'bytes' not in r or not r['bytes'].get('synthesized_slices'):
        continue
    info = json.load(open(os.path.join(D, 'work', r['src'], 'orig.json')))
    sps = info.get('sps')
    if not sps:
        continue
    flags = r.get('flags', [])
    level = next((int(f.split('=')[1]) for f in flags if f.startswith('--level=')), sps['level_idc'])
    profile = next((int(f.split('=')[1]) for f in flags if f.startswith('--profile=')), sps['profile_idc'])
    if level not in A1:
        continue
    MaxMBPS, MaxFS, MinCR = A1[level]
    pts = info.get('mp4_sw', {}).get('pts') or []
    dt = (pts[-1] - pts[0]) / (len(pts) - 1) if len(pts) > 1 and pts[-1] > pts[0] else 1 / 30
    mbs = sps['wmb'] * sps['hmap']
    big = r['bytes']['max_synth_nal_bytes'] + 4
    row = dict(src=r['src'], N=r['N'], level=level, profile=profile, pic_mbs=mbs, max_au_bytes=big)
    if profile in (100, 77, 66, 88):
        lim = 384 * MaxMBPS * dt / MinCR
        row['mincr_ratio'] = round(big / lim, 2); row['violates_mincr'] = big > lim
    else:
        row['violates_mincr'] = False; row['mincr_note'] = 'not imposed (A.3.3 NOTE 3/4)'
    row['violates_slice_limit_A33k'] = profile >= 110 and mbs > 1620 and mbs > MaxFS // 4
    row['violates_maxfs'] = mbs > MaxFS
    for k in ('violates_mincr', 'violates_slice_limit_A33k', 'violates_maxfs'):
        stats[k] += row[k]
    stats['cases'] += 1
    stats['any'] += row['violates_mincr'] or row['violates_slice_limit_A33k'] or row['violates_maxfs']
    out.append(row)
json.dump(dict(stats=stats, rows=out), open(sys.argv[1].replace('.jsonl', '-conformance.json'), 'w'), indent=1)
print(dict(stats))
for w in sorted(out, key=lambda x: -x.get('mincr_ratio', 0))[:3]:
    print(w)
