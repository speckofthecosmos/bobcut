"""conformance.py RESULTS.jsonl : Annex A level-limit check of pcmcut outputs (Rec. ITU-T H.264 (02/2016)).
 - A.3.1 d) / A.3.3 j): bytes of access unit n>0 <= 384 * MaxMBPS * (tr(n) - tr(n-1)) / MinCR. tr spacing taken as the
   source frame interval (the MP4 the author's mux.py writes gives every hidden picture one frame interval of dts).
 - A.3.1 n) / A.3.3 j): macroblock_layer() bits <= 3200 (= 128 + RawMbBits for 8-bit 4:2:0). I_PCM CAVLC: ue(25) 9 bits
   + <=7 alignment + 3072 sample bits = <=3088; computed, not measured per macroblock.
 - HRD/CPB burst (A.3.1 i / A.3.3 h with Annex C): synthesized bits vs MaxCPB (cpbBrNalFactor: 1200 Baseline/Main,
   1500 High), and the time to deliver them at MaxBR versus the frame slots they get.
Table A-1 values copied from the spec text (dl/spec/h264.txt, Table A-1)."""
import json, os, sys, collections
D = os.path.dirname(os.path.abspath(__file__))
# level_idc: (MaxMBPS, MaxFS, MaxBR kbit, MaxCPB kbit, MinCR)
A1 = {10: (1485, 99, 64, 175, 2), 9: (1485, 99, 128, 350, 2), 11: (3000, 396, 192, 500, 2), 12: (6000, 396, 384, 1000, 2),
      13: (11880, 396, 768, 2000, 2), 20: (11880, 396, 2000, 2000, 2), 21: (19800, 792, 4000, 4000, 2),
      22: (20250, 1620, 4000, 4000, 2), 30: (40500, 1620, 10000, 10000, 2), 31: (108000, 3600, 14000, 14000, 4),
      32: (216000, 5120, 20000, 20000, 4), 40: (245760, 8192, 20000, 25000, 4), 41: (245760, 8192, 50000, 62500, 2),
      42: (522240, 8704, 50000, 62500, 2), 50: (589824, 22080, 135000, 135000, 2), 51: (983040, 36864, 240000, 240000, 2),
      52: (2073600, 36864, 240000, 240000, 2)}
rows = [json.loads(l) for l in open(sys.argv[1])]
out, stats = [], collections.Counter()
for r in rows:
    if 'bytes' not in r or not r['bytes'].get('synthesized_slices'):
        continue
    info = json.load(open(os.path.join(D, 'work', r['src'], 'orig.json')))
    sps = info.get('sps')
    if not sps or sps['level_idc'] not in A1:
        continue
    pts = info.get('mp4_sw', {}).get('pts') or []
    dt = (pts[-1] - pts[0]) / (len(pts) - 1) if len(pts) > 1 and pts[-1] > pts[0] else 1 / 30
    MaxMBPS, MaxFS, MaxBR, MaxCPB, MinCR = A1[sps['level_idc']]
    high = sps['profile_idc'] >= 100
    f = 1500 if high else 1200
    au_limit = 384 * MaxMBPS * dt / MinCR
    big = r['bytes']['max_synth_nal_bytes'] + 4
    tot_bits = r['bytes']['synthesized_bytes'] * 8
    k = r['bytes']['synthesized_slices']
    deliver_s = tot_bits / (MaxBR * f)
    row = dict(src=r['src'], N=r['N'], level=sps['level_idc'] / 10, profile=sps['profile_idc'], pic_mbs=sps['wmb'] * sps['hmap'],
               pcm_pics=k, max_au_bytes=big, au_limit_bytes=round(au_limit), mincr_ratio=round(big / au_limit, 2),
               synth_bits_over_maxcpb=round(tot_bits / (MaxCPB * f), 2), seconds_to_deliver_at_maxbr=round(deliver_s, 3),
               frame_slots_s=round(k * dt, 3))
    row['violates_mincr'] = big > au_limit
    row['violates_cpb_burst'] = tot_bits > MaxCPB * f + MaxBR * f * k * dt
    stats['cases'] += 1; stats['mincr'] += row['violates_mincr']; stats['cpb_burst'] += row['violates_cpb_burst']
    out.append(row)
json.dump(dict(stats=stats, rows=out), open(os.path.join(D, 'conformance.json'), 'w'), indent=1)
print(dict(stats))
worst = sorted(out, key=lambda x: -x['mincr_ratio'])[:8]
for w in worst:
    print(w)
print('I_PCM macroblock_layer bits, CAVLC worst case: 9 (ue(25)) + 7 (pcm_alignment_zero_bit) + 3072 = 3088 <= 3200')
