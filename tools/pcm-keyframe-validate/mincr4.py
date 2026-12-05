"""mincr4.py MP4 [MP4 ...] [--json OUT] : Annex A per-access-unit checks of an MP4 from its REAL decode times and REAL
access-unit sizes (validator pass 3, 2026-11-22; conformance2.py cannot see mux.py's decode-time spacing).
Reads with PyAV (libavformat demux only, no decoding): every video packet in decode order, its dts (exact, stream
time base), its NAL units (avcC length prefixes); NumBytesInNALunit = NAL unit length (emulation-prevention bytes
included, length prefix excluded). When access unit 0 carries no in-band SPS/PPS, the avcC parameter sets are added to
its size (what an Annex B conversion would put there; the stricter reading).
Removal times: tr(n) = dts(n) (no HRD in MP4); tr(0) - tr,n(0) = 0 (C.1.2 with no low-delay).
Rec. ITU-T H.264 (06/2019) checks, values from Table A-1 / A-4 (text in dl/spec/h264-2019.txt lines 17783-18224):
  A.3.1 a  tr(n) - tr(n-1) >= Max(PicSizeInMbs / MaxMBPS, fR)                         (all profiles here)
  A.3.1 c / A.3.3 i  AU0 bytes <= 384 * Max(PicSizeInMbs, fR*MaxMBPS) / MinCR          (profiles 66, 77, 88, 100)
  A.3.1 d / A.3.3 j  AUn bytes <= 384 * MaxMBPS * (tr(n) - tr(n-1)) / MinCR            (profiles 66, 77, 88, 100)
  A.3.3 b  slices(n) <= MaxMBPS * (tr(n) - tr(n-1)) / SliceRate (Main/High, levels with SliceRate)
  A.3.1 e  PicSizeInMbs <= MaxFS
  A.3.3 k  High 10 (110), level < 6, PicSizeInMbs > 1620: macroblocks per slice <= MaxFS / 4 (from first_mb_in_slice)
fR = 1/172 (frames; 1/300 at levels 6-6.2). Level 1b = level_idc 11 with constraint_set3_flag (Baseline/Main).
Exact rational arithmetic throughout. Per file: violations by clause with AU indices."""
import json, sys
from fractions import Fraction as F
import av

A1 = {9: (1485, 99, 2), 10: (1485, 99, 2), '1b': (1485, 99, 2), 11: (3000, 396, 2), 12: (6000, 396, 2), 13: (11880, 396, 2),
      20: (11880, 396, 2), 21: (19800, 792, 2), 22: (20250, 1620, 2), 30: (40500, 1620, 2), 31: (108000, 3600, 4),
      32: (216000, 5120, 4), 40: (245760, 8192, 4), 41: (245760, 8192, 2), 42: (522240, 8704, 2), 50: (589824, 22080, 2),
      51: (983040, 36864, 2), 52: (2073600, 36864, 2), 60: (4177920, 139264, 2), 61: (8355840, 139264, 2), 62: (16711680, 139264, 2)}
SLICERATE = {30: 22, 31: 60, 32: 60, 40: 60, 41: 24, 42: 24, 50: 24, 51: 24, 52: 24, 60: 24, 61: 24, 62: 24}


def ue(bits, pos):
    z = 0
    while bits[pos] == 0:
        z += 1; pos += 1
    pos += 1
    v = 0
    for _ in range(z):
        v = v * 2 + bits[pos]; pos += 1
    return (1 << z) - 1 + v, pos


def rbsp_bits(nal, nbytes=24):
    b = bytearray(); z = 0
    for x in nal[1:1 + nbytes]:
        if z >= 2 and x == 3:
            z = 0; continue
        b.append(x); z = z + 1 if x == 0 else 0
    return [(c >> (7 - i)) & 1 for c in b for i in range(8)]


def split_avcc(data, nls):
    out, i = [], 0
    while i + nls <= len(data):
        n = int.from_bytes(data[i:i + nls], 'big'); i += nls
        out.append(data[i:i + n]); i += n
    return out


def check(path):
    with av.open(path) as c:
        vs = c.streams.video[0]
        tb = F(vs.time_base.numerator, vs.time_base.denominator)
        ex = vs.codec_context.extradata or b''
        w, h = vs.codec_context.width, vs.codec_context.height
        pk = [(p.dts, bytes(p)) for p in c.demux(vs) if p.size]
    nls = (ex[4] & 3) + 1 if ex and ex[0] == 1 else 4
    ps = []
    if ex and ex[0] == 1:  # avcC
        i, nsps = 6, ex[5] & 31
        for _ in range(nsps):
            n = int.from_bytes(ex[i:i + 2], 'big'); ps.append(ex[i + 2:i + 2 + n]); i += 2 + n
        npps = ex[i]; i += 1
        for _ in range(npps):
            n = int.from_bytes(ex[i:i + 2], 'big'); ps.append(ex[i + 2:i + 2 + n]); i += 2 + n
    aus = [split_avcc(d, nls) for _, d in pk]
    sps = next((n for a in aus for n in a if n[0] & 31 == 7), None) or next(n for n in ps if n[0] & 31 == 7)
    profile, cflags, level_idc = sps[1], sps[2], sps[3]
    level = '1b' if level_idc == 11 and (cflags & 0x10) and profile in (66, 77, 88) else level_idc
    MaxMBPS, MaxFS, MinCR = A1[level]
    pic = -(-w // 16) * -(-h // 16)
    fR = F(1, 300) if level in (60, 61, 62) else F(1, 172)
    sizes = [sum(len(n) for n in a) for a in aus]
    if not any(n[0] & 31 in (7, 8) for n in aus[0]):
        sizes[0] += sum(len(n) for n in ps)
    slices = [[n for n in a if n[0] & 31 in (1, 5)] for a in aus]
    tr = [F(d) * tb for d, _ in pk]
    v = {'a': [], 'c_i': [], 'd_j': [], 'b_slicerate': [], 'e_maxfs': [], 'k_slice_mbs': []}
    mincr = profile in (66, 77, 88, 100)
    if mincr and sizes[0] > F(384) * max(pic, fR * MaxMBPS) / MinCR:
        v['c_i'].append(0)
    for n in range(1, len(aus)):
        dt = tr[n] - tr[n - 1]
        if dt < max(F(pic, MaxMBPS), fR):
            v['a'].append(n)
        if mincr and sizes[n] > F(384) * MaxMBPS * dt / MinCR:
            v['d_j'].append(n)
        if level in SLICERATE and profile in (77, 100, 110) and len(slices[n]) > F(MaxMBPS) * dt / SLICERATE[level]:
            v['b_slicerate'].append(n)
    if pic > MaxFS:
        v['e_maxfs'].append(-1)
    if profile == 110 and level not in (60, 61, 62) and pic > 1620:
        for n, sl in enumerate(slices):
            firsts = sorted(ue(rbsp_bits(s), 0)[0] for s in sl) + [pic]
            if any(b - a > MaxFS // 4 for a, b in zip(firsts, firsts[1:])):
                v['k_slice_mbs'].append(n)
    lim0 = F(384) * max(pic, fR * MaxMBPS) / MinCR
    return dict(file=path, profile=profile, level=level, pic_mbs=pic, MaxMBPS=MaxMBPS, MinCR=MinCR, aus=len(aus),
                au_bytes=sizes[:12], dts_s=[float(t) for t in tr[:12]], au0_limit=float(lim0),
                violations={k: x for k, x in v.items() if x}, conforms=not any(v.values()))


if __name__ == '__main__':
    files = [a for a in sys.argv[1:] if not a.startswith('--')]
    out = [check(f) for f in files]
    for o in out:
        print(json.dumps(o))
