#!/usr/bin/env python3
# Checks a merged file made with "Remove repeated loops":
#  1. frame-exact: every output frame is the expected source frame (kept ranges in play order; a loop's copy of a frame counts as that frame)
#  2. for the files that were stream copied (--copied): their video packets in the output are the source's packets (byte-identical except that
#     keyframes carry the parameter sets in-band, as in any LosslessCut merge), and their decoded frames are identical.
# usage: check-loop-merge.py --output merged.mp4 --truth truth.json --copied a.mp4,b.mp4 src1.mp4 src2.mp4 ...
#   truth.json: { "<basename>": { "ranges": [[startFrame, endFrame], ...], "period": frames } } (files not listed: all frames)
import argparse, json, os, subprocess
B = os.environ.get('LLC_FF_DIR', 'lossless-cut/ffmpeg/darwin-arm64')
ap = argparse.ArgumentParser(); ap.add_argument('--output'); ap.add_argument('--truth'); ap.add_argument('--copied', default=''); ap.add_argument('sources', nargs='+')
a = ap.parse_args()
truth = json.load(open(a.truth)) if a.truth else {}
copied = set(x for x in a.copied.split(',') if x)

def thumbs(p):
    raw = subprocess.run([B + '/ffmpeg', '-v', 'error', '-i', p, '-an', '-vf', 'scale=16:32,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    return [raw[i:i + 512] for i in range(0, len(raw) - 511, 512)]
def d(x, y): return sum(abs(p - q) for p, q in zip(x, y))
def packets(p):
    out = subprocess.run([B + '/ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_data_hash', 'md5', '-show_entries', 'packet=data_hash,size,flags', '-of', 'csv=p=0', p], capture_output=True, text=True, check=True).stdout
    return [l.split(',') for l in out.strip().splitlines()]
def framemd5(p, start, n):
    out = subprocess.run([B + '/ffmpeg', '-v', 'error', '-i', p, '-map', '0:v', '-vf', f'select=between(n\\,{start}\\,{start + n - 1})', '-fps_mode', 'passthrough', '-f', 'framemd5', '-'], capture_output=True, text=True, check=True).stdout
    return [l.split(',')[-1].strip() for l in out.splitlines() if not l.startswith('#')]

out = thumbs(a.output); out_packets = packets(a.output)
pos = 0; wrong_total = 0; expected_total = 0
for src in a.sources:
    name = os.path.basename(src); t = truth.get(name, {}); s = thumbs(src)
    ranges = t.get('ranges') or [[0, len(s)]]; per = t.get('period') or 10 ** 9
    exp = [i for x, y in ranges for i in range(x, y)]
    wrong = 0
    for k, i in enumerate(exp):
        if pos + k >= len(out): wrong += 1; continue
        got = min(range(len(s)), key=lambda j: d(out[pos + k], s[j]))
        if got % per != i % per and d(s[got], s[i]) > 0: wrong += 1
    line = f'{name}: {len(exp)} frames {ranges}, wrong {wrong}'
    if name in copied:
        sp = packets(src)[:len(exp)]; op = out_packets[pos:pos + len(exp)]
        same = sum(1 for x, y in zip(sp, op) if x[2] == y[2])
        keys = [(int(y[0]) - int(x[0])) for x, y in zip(sp, op) if 'K' in x[1]]
        nonkey_diff = sum(1 for x, y in zip(sp, op) if 'K' not in x[1] and x[2] != y[2])
        frames_same = sum(1 for x, y in zip(framemd5(src, 0, len(exp)), framemd5(a.output, pos, len(exp))) if x == y)
        line += f'; COPIED: packets identical {same}/{len(exp)}, non-key packets differing {nonkey_diff}, keyframes +{sorted(set(keys))} bytes, decoded frames identical {frames_same}/{len(exp)}'
    print(line)
    wrong_total += wrong; pos += len(exp); expected_total += len(exp)
print(f'TOTAL output frames {len(out)}, expected {expected_total}, wrong {wrong_total}')
