"""mkmp4_ff.py IN.h264 OUT.mp4 : like mkmp4.py, but each access unit's presentation index is the position at which ffmpeg's
own decoder outputs it (ffprobe frame pkt_pos -> packet), not h264p's display order. For streams where h264p's POC/display
order disagrees with ffmpeg's output (MMCO 5: c_MR4/MR5_TANDBERG_C), so that AVFoundation (which presents by pts) can be
compared with a correctly timed source. Packets = ffmpeg's h264 parser packets (raw demuxer). Validator pass 3."""
import subprocess, sys
from fractions import Fraction
import av
import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
FP = ROOT + '/lossless-cut/ffmpeg/darwin-arm64/ffprobe'
inp, outp = sys.argv[1:3]
fr = [int(x) for x in subprocess.run([FP, '-v', 'error', '-show_entries', 'frame=pkt_pos', '-of', 'csv=p=0', inp], capture_output=True, text=True, timeout=300).stdout.split()]
disp = {pos: k for k, pos in enumerate(fr)}
with av.open(inp) as c:
    st0 = c.streams.video[0]
    pk = [(p.pos, bytes(p), p.is_keyframe) for p in c.demux(st0) if p.size]
    w, h, ex = st0.codec_context.width, st0.codec_context.height, st0.codec_context.extradata
assert len(pk) == len(fr) and all(p[0] in disp for p in pk), (len(pk), len(fr))
pts = [disp[p[0]] for p in pk]
delay = max(j - q for j, q in enumerate(pts))
with av.open(outp, 'w', format='mp4') as out:
    st = out.add_stream('h264', rate=30)
    st.codec_context.width, st.codec_context.height = w, h
    if ex: st.codec_context.extradata = ex
    st.time_base = Fraction(1, 30)
    for j, (pos, data, key) in enumerate(pk):
        q = av.Packet(data); q.stream = st; q.time_base = Fraction(1, 30)
        q.pts, q.dts, q.duration = pts[j], j - delay, 1; q.is_keyframe = key
        out.mux(q)
