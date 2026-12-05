#!/usr/bin/env python3
# Checks that a video (an export, or the list file as the preview plays it) shows exactly the frames the list says:
# for each part of the list file (#llc-part: source file, start, end), the source's frames with start <= pts < end, in order.
# Re-encoded frames are matched by picture (16x32 greyscale), copied ones too; a frame counts as right when it is closer to the
# expected source frame than to that frame's neighbours (or identical to it). Photos (pictures) only count frames.
# (check-frames-exact.py does the same from MANIFEST loop ranges; this one reads the list file, so it covers cuts, groups, photos.)
# usage: check-list-export.py <video> <list.ffconcat>
import os, re, subprocess, sys, shlex
B = os.environ.get('LLC_FF_DIR', 'lossless-cut/ffmpeg/darwin-arm64')
def thumbs(path, extra=()):
    out = subprocess.run([B + '/ffmpeg', '-v', 'info', '-hide_banner', *extra, '-i', path, '-an', '-vf', 'scale=16:32,format=gray,showinfo', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], capture_output=True, check=True)
    pts = [float(m) for m in re.findall(r'pts_time:\s*([-\d.]+)', out.stderr.decode())]
    raw = out.stdout
    return [(pts[i] if i < len(pts) else None, raw[i * 512:(i + 1) * 512]) for i in range(len(raw) // 512)]
def d(a, b): return sum(abs(x - y) for x, y in zip(a, b))
video, listfile = sys.argv[1], sys.argv[2]
parts = []
for line in open(listfile):
    if line.startswith('#llc-part'):
        tok = shlex.split(line)
        parts.append({'path': tok[1], 'start': float(tok[2]), 'end': float(tok[3]), 'how': tok[5]})
out = thumbs(video, ['-f', 'concat', '-safe', '0'] if video.endswith('.ffconcat') else [])
pos = 0; wrong = 0; expected_total = 0
for p in parts:
    if p['how'] == 'reencode-still':
        n = round((p['end'] - p['start']) * 30)
        print(f"{os.path.basename(p['path'])}: photo, {n} frames expected (not compared)"); pos += n; expected_total += n; continue
    src = thumbs(p['path'])
    want = [i for i, (t, _) in enumerate(src) if t is not None and p['start'] - 0.0005 <= t < p['end'] - 0.0005]
    bad = 0
    for k, i in enumerate(want):
        if pos + k >= len(out): bad += 1; continue
        o = out[pos + k][1]; e = d(o, src[i][1])
        neighbours = [d(o, src[j][1]) for j in (i - 2, i - 1, i + 1, i + 2) if 0 <= j < len(src) and src[j][1] != src[i][1]]
        if neighbours and e >= min(neighbours): bad += 1
    print(f"{os.path.basename(p['path'])} [{p['start']:.3f}, {p['end']:.3f}) {p['how']}: {len(want)} frames, wrong {bad}")
    wrong += bad; pos += len(want); expected_total += len(want)
print(f'TOTAL output frames {len(out)}, expected {expected_total}, wrong {wrong}')
sys.exit(1 if wrong or len(out) != expected_total else 0)
