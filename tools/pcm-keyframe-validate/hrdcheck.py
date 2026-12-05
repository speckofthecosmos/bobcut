"""hrdcheck.py FILE.h264 [...] : the validator's own HRD model (pass 3, 2026-11-22), written from Rec. ITU-T H.264 (06/2019)
Annex C text (dl/spec/h264-2019.txt lines 18974-19420) and D.2.2/D.2.3. Not a reference verifier: a hand-built C.1 model,
independent of the tool author's. For each HRD set present (NAL: Type II, all bytes of the byte stream counted; VCL: Type I,
VCL NAL units only), SchedSelIdx 0, HRD initialised at access unit 0 (must carry a buffering period SEI):
  C.1.2  tr,n(0) = initial_cpb_removal_delay/90000; tr,n(n) = tr,n(nb) + tc * cpb_removal_delay(n), nb = first AU of the
         buffering period (moved to n when n carries a buffering period SEI); tr = tr,n (low_delay_hrd_flag 0).
  C.1.1  tai(0)=0; CBR tai(n)=taf(n-1); VBR tai(n)=Max(taf(n-1), tai,earliest(n)) (C-4 / C-5); taf = tai + b/BitRate.
  C.3 1  C-15 (VBR) / C-16 (CBR) for every n>0 with a buffering period SEI.
  C.3 2  overflow: bits in the CPB just before each removal > CpbSize.
  C.3 3  underflow: tr,n(n) < taf(n).
  D.2.2  initial_cpb_removal_delay + initial_cpb_removal_delay_offset the same in every buffering period of the stream.
  D.2.3  output order by tr,n + tc*dpb_output_delay equals POC order (POC type 0, per IDR period).
  A.3 via C.3 4: A.3.1 a, c/i, d/j with these removal times (profiles 66/77/88/100).
AUs: one per 'Packet:' of ffmpeg's h264 parser (trace_headers); its byte count = the AU's bytes in the byte stream.
VCL bytes per AU from the validator's own Annex B parser (h264p.py), aligned by picture."""
import json, os, re, subprocess, sys
from fractions import Fraction as F
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import h264p
import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
FF = ROOT + '/lossless-cut/ffmpeg/darwin-arm64/ffmpeg'
FIELD = re.compile(r'\] \d+\s+(\S+)\s+[01]+ = (-?\d+)$')
A1 = {9: (1485, 99, 2), 10: (1485, 99, 2), 11: (3000, 396, 2), 12: (6000, 396, 2), 13: (11880, 396, 2), 20: (11880, 396, 2),
      21: (19800, 792, 2), 22: (20250, 1620, 2), 30: (40500, 1620, 2), 31: (108000, 3600, 4), 32: (216000, 5120, 4),
      40: (245760, 8192, 4), 41: (245760, 8192, 2), 42: (522240, 8704, 2), 50: (589824, 22080, 2), 51: (983040, 36864, 2),
      52: (2073600, 36864, 2), 60: (4177920, 139264, 2), 61: (8355840, 139264, 2), 62: (16711680, 139264, 2)}


def parse(path):
    p = subprocess.run([FF, '-hide_banner', '-v', 'info', '-i', path, '-c', 'copy', '-bsf:v', 'trace_headers', '-f', 'null', '-'],
                       capture_output=True, text=True, timeout=600)
    sps, hrd, aus, cur, sect, which, sei = {}, {}, [], None, None, None, None
    for line in p.stderr.splitlines():
        m = re.search(r'\] Packet: (\d+) bytes', line)
        if m:
            cur = dict(bytes=int(m[1]), bp=None, pt=None, idr=False, lsb=None, vcl=0); aus.append(cur); continue
        t = line.split('] ', 1)[-1].strip()
        if t in ('Sequence Parameter Set', 'Picture Parameter Set', 'Slice Header', 'Supplemental Enhancement Information',
                 'Access Unit Delimiter', 'Buffering Period', 'Picture Timing', 'Recovery Point', 'Filler Data', 'End of Sequence'):
            if t in ('Buffering Period', 'Picture Timing'):
                sei = t
            else:
                sect = t; sei = None
            if t == 'Buffering Period' and cur is not None:
                cur['bp'] = []
            continue
        m = FIELD.search(line)
        if not m:
            continue
        k, v = m[1], int(m[2])
        if sect == 'Sequence Parameter Set' and not sps.get('_done'):
            if k in ('nal_hrd_parameters_present_flag', 'vcl_hrd_parameters_present_flag'):
                which = k[:3] if v else None
            elif which and k in ('bit_rate_scale', 'cpb_size_scale', 'bit_rate_value_minus1[0]', 'cpb_size_value_minus1[0]', 'cbr_flag[0]'):
                hrd.setdefault(which, {})[k] = v
            if k in ('profile_idc', 'level_idc', 'constraint_set3_flag', 'num_units_in_tick', 'time_scale', 'low_delay_hrd_flag',
                     'pic_struct_present_flag', 'log2_max_pic_order_cnt_lsb_minus4', 'pic_order_cnt_type',
                     'pic_width_in_mbs_minus1', 'pic_height_in_map_units_minus1', 'frame_mbs_only_flag'):
                sps[k] = v
        elif sect == 'Slice Header':
            sps['_done'] = True
            if cur is not None and k == 'nal_unit_type':
                cur['vcl'] += 1; cur['idr'] |= v == 5
            if cur is not None and k == 'pic_order_cnt_lsb' and cur['lsb'] is None:
                cur['lsb'] = v
        elif sect == 'Supplemental Enhancement Information' and cur is not None:
            if sei == 'Buffering Period' and k.startswith('initial_cpb_removal_delay'):
                if k.startswith('initial_cpb_removal_delay_offset'):
                    cur['bp'][-1][1] = v
                else:
                    cur['bp'].append([v, 0])
            elif sei == 'Picture Timing' and k in ('cpb_removal_delay', 'dpb_output_delay'):
                cur.setdefault('ptv', {})[k] = v; cur['pt'] = True
    aus = [a for a in aus if a['vcl']]
    # VCL bytes per AU (Type I) from h264p, by picture in decode order
    nals, pics, _, _, _ = h264p.parse_stream(open(path, 'rb').read())
    vcl = [sum(len(nals[k]['nal']) for k in p['nals']) for p in pics]
    return sps, hrd, aus, vcl


def simulate(sps, hrd, aus, vclb, which):
    h = hrd[which]
    BR = (h['bit_rate_value_minus1[0]'] + 1) * 2 ** (6 + h['bit_rate_scale'])
    CPB = (h['cpb_size_value_minus1[0]'] + 1) * 2 ** (4 + h['cpb_size_scale'])
    cbr = h['cbr_flag[0]']
    idx = 0 if which == 'nal' or 'nal' not in hrd else 1  # BP lists the NAL set first, then the VCL set
    tc = F(sps['num_units_in_tick'], sps['time_scale'])
    b = [a['bytes'] * 8 for a in aus] if which == 'nal' else [x * 8 for x in vclb]
    res = dict(set=which, bit_rate=BR, cpb_size=CPB, cbr=cbr, aus=len(aus), max_au_bits=max(b))
    if not aus or not aus[0]['bp']:
        res['error'] = 'access unit 0 has no buffering period SEI: HRD cannot be initialised'; return res
    missing_pt = [n for n, a in enumerate(aus) if not a.get('ptv')]
    if missing_pt:
        res['error'] = f'{len(missing_pt)} AUs without picture timing SEI, first {missing_pt[:5]}'; return res
    trn, tai, taf = [], [], []
    nb_t = None; bp = None; sums = set()
    under, c1516, overflow = [], [], []
    for n, a in enumerate(aus):
        if a['bp']:
            sums.add(sum(a['bp'][idx]))
        if n == 0:
            t = F(a['bp'][idx][0], 90000)
        else:
            t = nb_t + tc * a['ptv']['cpb_removal_delay']
        trn.append(t)
        if n == 0:
            ai = F(0)
        elif cbr:
            ai = taf[-1]
        else:
            if a['bp']:
                early = t - F(a['bp'][idx][0], 90000)
            else:
                early = t - F(sum(bp), 90000)
            ai = max(taf[-1], early)
        af = ai + F(b[n], BR)
        if n > 0 and a['bp']:
            g = 90000 * (t - taf[-1]); ic = a['bp'][idx][0]
            import math
            lo, hi = math.floor(g), math.ceil(g)
            if (cbr and not (lo <= ic <= hi)) or (not cbr and ic > hi):
                c1516.append((n, ic, float(g)))
        tai.append(ai); taf.append(af)
        if t < af:
            under.append(n)
        if a['bp']:
            nb_t = t; bp = a['bp'][idx]
    removed = 0
    for n in range(len(aus)):
        arrived = sum(min(F(b[k]), max(F(0), (trn[n] - tai[k]) * BR)) for k in range(len(aus)) if tai[k] < trn[n])
        full = arrived - removed
        if full > CPB:
            overflow.append(n)
        removed += b[n]
    res.update(underflow=under, overflow=overflow, c15_c16=c1516[:5], c15_c16_count=len(c1516), bp_sum_values=sorted(sums),
               bp_sum_constant=len(sums) == 1, aus_larger_than_cpb=sum(1 for x in b if x > CPB), trn=[float(x) for x in trn[:10]])
    # output order vs POC order (POC type 0), per IDR period
    if sps.get('pic_order_cnt_type') == 0:
        maxlsb = 1 << (sps['log2_max_pic_order_cnt_lsb_minus4'] + 4)
        bad, prev_msb, prev_lsb, period = 0, 0, 0, []
        def flush(per):
            byt = [x[0] for x in sorted(per, key=lambda x: (x[1], x[0]))]; byp = [x[0] for x in sorted(per, key=lambda x: (x[2], x[0]))]
            return byt != byp
        for n, a in enumerate(aus):
            if a['idr']:
                if period and flush(period): bad += 1
                period, prev_msb, prev_lsb = [], 0, 0
            lsb = a['lsb'] or 0
            if lsb < prev_lsb and prev_lsb - lsb >= maxlsb // 2: msb = prev_msb + maxlsb
            elif lsb > prev_lsb and lsb - prev_lsb > maxlsb // 2: msb = prev_msb - maxlsb
            else: msb = prev_msb
            period.append((n, trn[n] + tc * a['ptv']['dpb_output_delay'], msb + lsb))
            prev_msb, prev_lsb = msb, lsb  # (reference pictures only in the spec; all pictures here: stricter for non-ref)
        if period and flush(period): bad += 1
        res['output_order_vs_poc_mismatch_periods'] = bad
    # A.3 with these removal times
    lv = sps['level_idc']; prof = sps['profile_idc']
    if lv in A1 and prof in (66, 77, 88, 100):
        MaxMBPS, MaxFS, MinCR = A1[lv]
        pic = (sps['pic_width_in_mbs_minus1'] + 1) * (sps['pic_height_in_map_units_minus1'] + 1) * (2 - sps['frame_mbs_only_flag'])
        fR = F(1, 300) if lv >= 60 else F(1, 172)
        nb = [a['bytes'] for a in aus]  # NumBytesInNALunit is a bit less (start codes): this is the stricter count
        a3 = [0] if nb[0] > F(384) * max(pic, fR * MaxMBPS) / MinCR else []
        a3 += [n for n in range(1, len(aus)) if nb[n] > F(384) * MaxMBPS * (trn[n] - trn[n - 1]) / MinCR]
        a3a = [n for n in range(1, len(aus)) if trn[n] - trn[n - 1] < max(F(pic, MaxMBPS), fR)]
        res['A3_mincr_violations'] = a3[:10]; res['A3_mincr_count'] = len(a3); res['A3_a_count'] = len(a3a)
    res['conforms'] = not (under or overflow or c1516 or len(sums) != 1 or res.get('output_order_vs_poc_mismatch_periods') or res.get('A3_mincr_count'))
    return res


def check(path):
    sps, hrd, aus, vcl = parse(path)
    out = dict(file=path, aus=len(aus), pictures_h264p=len(vcl), sets=sorted(hrd), tc=f"{sps.get('num_units_in_tick')}/{sps.get('time_scale')}")
    if len(vcl) != len(aus):
        out['warning'] = 'AU count differs from h264p picture count: VCL sizes misaligned'
    out['results'] = [simulate(sps, hrd, aus, vcl, w) for w in sorted(hrd)]
    return out


if __name__ == '__main__':
    for f in sys.argv[1:]:
        print(json.dumps(check(f)))
