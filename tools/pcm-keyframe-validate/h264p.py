"""Minimal independent H.264 Annex B parser (written for validation; shares no code with pcmcut.py).
Splits NAL units, removes emulation prevention, parses SPS/PPS and the slice-header prefix up to
pic_order_cnt_lsb, recording the bit position/width of frame_num and pic_order_cnt_lsb in the RBSP."""


def split_annexb(data):
    """Return list of (start_offset, nal_bytes) with the start code removed and trailing zero bytes stripped."""
    out, i, n = [], 0, len(data)
    pos = []
    i = data.find(b'\x00\x00\x01')
    while i != -1:
        pos.append(i + 3)
        i = data.find(b'\x00\x00\x01', i + 3)
    for k, s in enumerate(pos):
        e = pos[k + 1] - 3 if k + 1 < len(pos) else n
        nal = data[s:e]
        while nal.endswith(b'\x00'):
            nal = nal[:-1]
        out.append((s, nal))
    return out


def rbsp(nal):
    out, zeros, i = bytearray(), 0, 0
    while i < len(nal):
        b = nal[i]
        if zeros >= 2 and b == 3:
            zeros = 0; i += 1; continue
        out.append(b)
        zeros = zeros + 1 if b == 0 else 0
        i += 1
    return bytes(out)


class BR:
    def __init__(self, data, pos=0):
        self.d, self.p = data, pos
    def u(self, n):
        v = 0
        for _ in range(n):
            v = (v << 1) | ((self.d[self.p >> 3] >> (7 - (self.p & 7))) & 1); self.p += 1
        return v
    def ue(self):
        z = 0
        while self.u(1) == 0:
            z += 1
        return (1 << z) - 1 + self.u(z)
    def se(self):
        k = self.ue()
        return (k + 1) // 2 if k & 1 else -(k // 2)


HIGH = {100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135}


def parse_sps(r):
    b = BR(r, 8)
    s = {'profile_idc': b.u(8)}
    b.u(8); s['level_idc'] = b.u(8); s['id'] = b.ue()
    s['chroma_format_idc'], s['sep_colour'], s['bit_depth'] = 1, 0, 8
    if s['profile_idc'] in HIGH:
        s['chroma_format_idc'] = b.ue()
        if s['chroma_format_idc'] == 3:
            s['sep_colour'] = b.u(1)
        s['bit_depth'] = b.ue() + 8; b.ue(); b.u(1)
        if b.u(1):
            for i in range(8 if s['chroma_format_idc'] != 3 else 12):
                if b.u(1):
                    last = nxt = 8
                    for _ in range(16 if i < 6 else 64):
                        if nxt:
                            nxt = (last + b.se() + 256) % 256
                        last = nxt or last
    s['log2_max_fn'] = b.ue() + 4
    s['poc_type'] = b.ue()
    if s['poc_type'] == 0:
        s['log2_max_lsb'] = b.ue() + 4
    elif s['poc_type'] == 1:
        s['delta_always_zero'] = b.u(1); b.se(); b.se()
        for _ in range(b.ue()):
            b.se()
    s['max_refs'] = b.ue(); b.u(1)
    s['wmb'] = b.ue() + 1; s['hmap'] = b.ue() + 1
    s['frame_mbs_only'] = b.u(1)
    return s


def parse_pps(r):
    b = BR(r, 8)
    p = {'id': b.ue(), 'sps': b.ue(), 'cabac': b.u(1), 'bfpoc': b.u(1)}
    return p


def parse_slice(r, spss, ppss):
    t = r[0] & 0x1f
    b = BR(r, 8)
    h = {'nal_type': t, 'nal_ref_idc': (r[0] >> 5) & 3, 'first_mb': b.ue(), 'slice_type': b.ue() % 5, 'pps': b.ue()}
    pps = ppss[h['pps']]; sps = spss[pps['sps']]
    if sps['sep_colour']:
        b.u(2)
    h['fn_pos'], h['fn_len'] = b.p, sps['log2_max_fn']; h['frame_num'] = b.u(sps['log2_max_fn'])
    h['field'] = 0
    if not sps['frame_mbs_only']:
        h['field'] = b.u(1)
        if h['field']:
            b.u(1)
    if t == 5:
        b.ue()
    h['lsb'] = 0
    if sps['poc_type'] == 0:
        h['lsb_pos'], h['lsb_len'] = b.p, sps['log2_max_lsb']; h['lsb'] = b.u(sps['log2_max_lsb'])
    return h


def parse_stream(data):
    """NAL list with parsed headers, plus pictures (decode order) with POC and display index."""
    spss, ppss, nals = {}, {}, []
    for off, nal in split_annexb(data):
        r = rbsp(nal)
        t = r[0] & 0x1f
        e = {'off': off, 'nal': nal, 'rbsp': r, 'type': t}
        if t == 7:
            s = parse_sps(r); spss[s['id']] = s; e['sps'] = s
        elif t == 8:
            p = parse_pps(r); ppss[p['id']] = p
        elif t in (1, 5):
            e['h'] = parse_slice(r, spss, ppss)
        nals.append(e)
    pics = []
    for i, e in enumerate(nals):
        if 'h' in e:
            h = e['h']
            if h['first_mb'] == 0:
                pics.append({'nals': [], 'h': h, 'types': set(), 'first_nal': i})
            pics[-1]['nals'].append(i); pics[-1]['types'].add(h['slice_type'])
    sps = next(iter(spss.values())) if spss else None
    return nals, pics, sps, spss, ppss


def display_order(pics, sps):
    """POC (types 0 and 2) -> display index per picture; MMCO5 not handled (validation inputs are checked against ffmpeg's count)."""
    MaxFN = 1 << sps['log2_max_fn']
    period = -1; prevMsb = prevLsb = 0; prevFNO = prevFN = 0
    for p in pics:
        h = p['h']
        if h['nal_type'] == 5:
            period += 1
        if sps['poc_type'] == 0:
            MaxL = 1 << sps['log2_max_lsb']
            if h['nal_type'] == 5:
                prevMsb = prevLsb = 0
            L = h['lsb']
            if L < prevLsb and prevLsb - L >= MaxL // 2: msb = prevMsb + MaxL
            elif L > prevLsb and L - prevLsb > MaxL // 2: msb = prevMsb - MaxL
            else: msb = prevMsb
            p['poc'] = msb + L
            if h['nal_ref_idc']:
                prevMsb, prevLsb = msb, L
        elif sps['poc_type'] == 2:
            fno = 0 if h['nal_type'] == 5 else (prevFNO + MaxFN if prevFN > h['frame_num'] else prevFNO)
            p['poc'] = 0 if h['nal_type'] == 5 else 2 * (fno + h['frame_num']) - (0 if h['nal_ref_idc'] else 1)
            prevFNO, prevFN = fno, h['frame_num']
        else:
            p['poc'] = None
        p['period'] = period
    if sps['poc_type'] == 1:
        for d, p in enumerate(pics):
            p['disp'] = None
        return None
    order = sorted(range(len(pics)), key=lambda i: (pics[i]['period'], pics[i]['poc']))
    for d, i in enumerate(order):
        pics[i]['disp'] = d
    return order
