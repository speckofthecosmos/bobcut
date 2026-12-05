"""vuicheck.py SRC:N[:flags] ... : check the SPS pcmcut writes (VUI / bitstream_restriction / level / profile).
For each case: run pcmcut + mux.py into work-vui/, then
 - parse source and cut SPS with ffmpeg's trace_headers (CBS) and report profile/level/VUI fields that changed;
 - compute the cut stream's real reorder depth from this harness's own POC order (h264p.py) and the DPB occupancy
   needed, and compare with max_num_reorder_frames / max_dec_frame_buffering;
 - MaxDpbFrames = Min(MaxDpbMbs / (PicWidthInMbs * FrameHeightInMbs), 16) from Table A-1 for the written level;
 - the MP4's avcC (read back with PyAV) must carry the same SPS bytes as the in-band SPS, and its profile/level bytes."""
import json, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import h264p
from validate import PY, SPIKE, FF, D
MAXDPB = {10: 396, 9: 396, 11: 900, 12: 2376, 13: 2376, 20: 2376, 21: 4752, 22: 8100, 30: 8100, 31: 18000, 32: 20480,
          40: 32768, 41: 32768, 42: 34816, 50: 110400, 51: 184320, 52: 184320, 60: 696320, 61: 696320, 62: 696320}
F = re.compile(r'\] \d+\s+(\S+)\s+[01]+ = (-?\d+)$')


def sps_fields(path):
    p = subprocess.run([FF, '-hide_banner', '-v', 'info', '-i', path, '-c', 'copy', '-bsf:v', 'trace_headers', '-f', 'null', '-'],
                       capture_output=True, text=True)
    out, cur = [], None
    for line in p.stderr.splitlines():
        if line.endswith('Sequence Parameter Set'):
            cur = {}; out.append(cur); continue
        if cur is not None:
            m = F.search(line)
            if m:
                cur.setdefault(m[1], int(m[2]))
            elif 'Parameter Set' in line or 'Slice Header' in line or 'Supplemental' in line or 'Access Unit' in line:
                cur = None
    return out


def reorder_need(cut):
    nals, pics, sps, _, _ = h264p.parse_stream(open(cut, 'rb').read())
    h264p.display_order(pics, sps)
    keys = [p['disp'] for p in pics]
    reorder = max((sum(1 for a in keys[:k] if a > keys[k]) for k in range(len(keys))), default=0)
    return reorder


def one(spec):
    parts = spec.split(':')
    src, N, flags = parts[0], int(parts[1]), parts[2].split() if len(parts) > 2 else []
    w = os.path.join(D, 'work-vui'); os.makedirs(w, exist_ok=True)
    tag = f"{src}_{N}{''.join(flags).replace('-', '').replace('=', '')}"
    cut, mp4 = os.path.join(w, tag + '.h264'), os.path.join(w, tag + '.mp4')
    p = subprocess.run([PY, os.path.join(SPIKE, 'pcmcut.py'), os.path.join(D, 'src', src + '.h264'), str(N), cut] + flags,
                       capture_output=True, text=True)
    if p.returncode:
        return dict(case=tag, refused=(p.stderr.strip().splitlines() or ['?'])[-1][:120])
    summ = json.loads(p.stdout)
    m = subprocess.run([PY, os.path.join(SPIKE, 'mux.py'), cut, os.path.join(D, 'src', src + '.mp4'), mp4], capture_output=True, text=True)
    s_src, s_cut = sps_fields(os.path.join(D, 'src', src + '.h264'))[0], sps_fields(cut)[0]
    keys = ('profile_idc', 'level_idc', 'vui_parameters_present_flag', 'bitstream_restriction_flag', 'max_num_reorder_frames',
            'max_dec_frame_buffering', 'max_num_ref_frames', 'timing_info_present_flag', 'nal_hrd_parameters_present_flag')
    changed = {k: (s_src.get(k), s_cut.get(k)) for k in keys if s_src.get(k) != s_cut.get(k)}
    lvl = s_cut['level_idc']; fs = (s_cut['pic_width_in_mbs_minus1'] + 1) * (s_cut['pic_height_in_map_units_minus1'] + 1)
    maxdpb = min(MAXDPB.get(lvl, 0) // fs, 16)
    need = reorder_need(cut)
    res = dict(case=tag, changed=changed, reorder_needed=need, reorder_written=s_cut.get('max_num_reorder_frames'),
               max_dec_frame_buffering=s_cut.get('max_dec_frame_buffering'), MaxDpbFrames_for_level=maxdpb,
               tool_reorder=summ.get('reorder'), sps_rewritten=summ.get('sps_rewritten'), extra_idr=summ.get('extra_idr'))
    res['reorder_ok'] = s_cut.get('max_num_reorder_frames') is None or s_cut['max_num_reorder_frames'] >= need
    res['dpb_within_level'] = s_cut.get('max_dec_frame_buffering') is None or s_cut['max_dec_frame_buffering'] <= maxdpb
    if m.returncode:
        res['mux_error'] = m.stderr[-200:]
    else:
        import av
        with av.open(mp4) as c:
            ex = c.streams.video[0].codec_context.extradata
        n_sps = ex[5] & 0x1f; L = int.from_bytes(ex[6:8], 'big'); avcc_sps = ex[8:8 + L]
        inband = [n for n in open(cut, 'rb').read().split(b'\x00\x00\x00\x01') if n and n[0] & 0x1f == 7]
        res['avcC_sps_equals_inband'] = avcc_sps in inband
        res['avcC_profile_level'] = (ex[1], ex[3])
    return res


if __name__ == '__main__':
    out = [one(a) for a in sys.argv[1:]]
    for o in out:
        print(json.dumps(o))
    json.dump(out, open(os.path.join(D, 'vuicheck.json'), 'w'), indent=1)
