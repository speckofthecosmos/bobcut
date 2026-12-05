#!/usr/bin/env python3
# Builds folders of short clips cut from longer synthetic videos with real motion, for scoring series ordering
# (series-score.ts). In each folder the file NAME order is the answer key. Output: ../../fixtures-series/<folder>/pNNN.mp4
#   python3 make-series-fixtures.py [--force]
import os, random, subprocess, sys, shutil, tempfile
FF = os.environ.get('LLC_FF_DIR', 'lossless-cut/ffmpeg/darwin-arm64') + '/ffmpeg'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../fixtures-series')
W, H, FPS, SRC_S = 180, 320, 30, 40
tmp = tempfile.mkdtemp()

def ff(*args): subprocess.run([FF, '-v', 'error', '-nostdin', '-y', *args], check=True)

def source(name):
    """Render a source once, all-intra so it can be cut at any frame."""
    path = f'{tmp}/{name}.mkv'
    if os.path.exists(path): return path
    enc = ['-c:v', 'libx264', '-crf', '10', '-g', '1', '-pix_fmt', 'yuv420p', '-t', str(SRC_S)]
    if name == 'mandel': ff('-f', 'lavfi', '-i', f'mandelbrot=s={W}x{H}:rate={FPS}', *enc, path)
    elif name == 'grad': ff('-f', 'lavfi', '-i', f'gradients=s={W}x{H}:rate={FPS}:speed=0.01:n=4:seed=7', *enc, path)
    elif name == 'pan':
        ff('-f', 'lavfi', '-i', 'mandelbrot=s=1600x1600:rate=1:start_scale=1.5:end_scale=1.5', '-frames:v', '1', f'{tmp}/big.png')
        ff('-loop', '1', '-i', f'{tmp}/big.png', '-vf', f"crop=360:640:x='500+400*sin(t/7)':y='100+t*20',scale={W}:{H},fps={FPS}", *enc, path)
    elif name == 'life': ff('-f', 'lavfi', '-i', 'life=s=24x40:mold=10:rate=6:ratio=0.3:seed=3:death_color=#202020:life_color=#e0e0e0', '-vf', f'scale={W}:{H}:flags=neighbor,fps={FPS}', *enc, path)
    return path

def cut(src, frames, out):
    """frames: list of (start, end) frame ranges of the source, played in this order (to build loops)."""
    chains = ';'.join(f'[0:v]trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS[v{i}]' for i, (a, b) in enumerate(frames))
    ff('-i', src, '-filter_complex', f"{chains};{''.join(f'[v{i}]' for i in range(len(frames)))}concat=n={len(frames)}:v=1:a=0[v]",
       '-map', '[v]', '-c:v', 'libx264', '-crf', '18', '-g', '30', '-pix_fmt', 'yuv420p', out)

def pieces(rng, count, start=0, gaps=()):
    """Consecutive pieces of 2-3 s; gaps = {piece index: frames skipped before it}."""
    out, t = [], start
    for k in range(count):
        t += dict(gaps).get(k, 0)
        n = rng.randint(60, 90)
        out.append((t, t + n)); t += n
    return out

def folder(name, parts):
    d = f'{OUT}/{name}'
    if os.path.isdir(d) and '--force' not in sys.argv: print('exists', name); return
    shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    for i, (src, frames) in enumerate(parts):
        cut(source(src), frames, f'{d}/p{i + 1:03d}.mp4')
    print('made', name, len(parts), 'clips')

rng = random.Random(1)
folder('one-series', [('mandel', [p]) for p in pieces(rng, 10)])
folder('gaps', [('pan', [p]) for p in pieces(rng, 12, gaps={3: 9, 7: 30, 10: 60})])
folder('two-series', [('mandel', [p]) for p in pieces(rng, 8)] + [('grad', [p]) for p in pieces(rng, 8)])
loops = []
for k, (a, b) in enumerate(pieces(rng, 9, start=300)):
    if k % 3 == 0: loops.append(('pan', [(a, b), (a, b)]))                       # played twice
    elif k % 3 == 1: loops.append(('pan', [(a + 30, b), (a, b), (a, a + 15)]))   # saved 1 s into its loop
    else: loops.append(('pan', [(a, b)]))                                       # no loop
folder('loops', loops)
folder('stepwise', [('life', [p]) for p in pieces(rng, 8)])
folder('four-series', [(s, [p]) for s in ('mandel', 'grad', 'pan', 'life') for p in pieces(rng, 6, start=200)])
shutil.rmtree(tmp)
