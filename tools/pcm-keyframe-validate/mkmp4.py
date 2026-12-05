"""mkmp4.py IN.h264 OUT.mp4 : put a raw Annex B H.264 elementary stream (e.g. a conformance bitstream, which has no
timing) into MP4 at 30 fps with pts from this harness's own POC/display order (h264p.py) and dts = decode index
shifted by the reorder depth. Uses PyAV (libavformat's mov muxer converts Annex B to avcC). Independent of mux.py."""
import sys, os
from fractions import Fraction
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import av, h264p

inp, outp = sys.argv[1:3]
data = open(inp, 'rb').read()
nals, pics, sps, _, _ = h264p.parse_stream(data)
h264p.display_order(pics, sps)
# access unit k = NALs from (end of picture k-1) to end of picture k
bounds, prev = [], 0
for p in pics:
    end = p['nals'][-1] + 1
    bounds.append((prev, end)); prev = end
sc = b'\x00\x00\x00\x01'
ps = b''.join(sc + e['nal'] for e in nals if e['type'] in (7, 8))
first_ps = []
for e in nals:
    if e['type'] in (7, 8) and e['nal'] not in first_ps:
        first_ps.append(e['nal'])
pts = [p['disp'] for p in pics]
delay = max(j - q for j, q in enumerate(pts))
with av.open(outp, 'w', format='mp4') as out:
    st = out.add_stream('h264', rate=30)
    st.codec_context.width = sps['wmb'] * 16
    st.codec_context.height = sps['hmap'] * 16 * (2 - sps['frame_mbs_only'])
    st.codec_context.extradata = b''.join(sc + n for n in first_ps)
    st.time_base = Fraction(1, 30)
    for j, (a, b) in enumerate(bounds):
        pkt = av.Packet(b''.join(sc + e['nal'] for e in nals[a:b] if e['type'] != 9))
        pkt.stream = st; pkt.time_base = Fraction(1, 30)
        pkt.pts, pkt.dts, pkt.duration = pts[j], j - delay, 1
        pkt.is_keyframe = pics[j]['h']['nal_type'] == 5
        out.mux(pkt)
