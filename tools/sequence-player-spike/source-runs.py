#!/usr/bin/env python3
# Maps every frame of a video (an export, or a group .ffconcat as the preview plays it) to the frame of the synthetic SOURCE video that the
# fixtures-series clips were cut from (regenerated like make-series-fixtures.py does), and prints the runs of consecutive source frames.
# A perfectly ordered series with loops left out is one run per gap-free stretch.  usage: source-runs.py <video> <source: mandel|grad|pan|life>...
import os, subprocess, sys, tempfile
B = os.environ.get('LLC_FF_DIR', 'lossless-cut/ffmpeg/darwin-arm64')
W, H, FPS, SRC_S = 180, 320, 30, 40
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sources')
os.makedirs(CACHE, exist_ok=True)
def ff(*a): subprocess.run([B + '/ffmpeg', '-v', 'error', '-nostdin', '-y', *a], check=True)
def source(name):
    path = f'{CACHE}/{name}.mkv'
    if os.path.exists(path): return path
    enc = ['-c:v', 'libx264', '-crf', '10', '-g', '1', '-pix_fmt', 'yuv420p', '-t', str(SRC_S)]
    if name == 'mandel': ff('-f', 'lavfi', '-i', f'mandelbrot=s={W}x{H}:rate={FPS}', *enc, path)
    elif name == 'grad': ff('-f', 'lavfi', '-i', f'gradients=s={W}x{H}:rate={FPS}:speed=0.01:n=4:seed=7', *enc, path)
    elif name == 'pan':
        ff('-f', 'lavfi', '-i', 'mandelbrot=s=1600x1600:rate=1:start_scale=1.5:end_scale=1.5', '-frames:v', '1', f'{CACHE}/big.png')
        ff('-loop', '1', '-i', f'{CACHE}/big.png', '-vf', f"crop=360:640:x='500+400*sin(t/7)':y='100+t*20',scale={W}:{H},fps={FPS}", *enc, path)
    elif name == 'life': ff('-f', 'lavfi', '-i', 'life=s=24x40:mold=10:rate=6:ratio=0.3:seed=3:death_color=#202020:life_color=#e0e0e0', '-vf', f'scale={W}:{H}:flags=neighbor,fps={FPS}', *enc, path)
    return path
def thumbs(p, extra=()):
    raw = subprocess.run([B + '/ffmpeg', '-v', 'error', *extra, '-i', p, '-an', '-vf', 'scale=16:32,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    return [raw[i:i + 512] for i in range(0, len(raw) - 511, 512)]
def d(a, b): return sum(abs(x - y) for x, y in zip(a, b))
video = sys.argv[1]
extra = ['-f', 'concat', '-safe', '0'] if video.endswith('.ffconcat') else []
src = [(name, i, t) for name in sys.argv[2:] for i, t in enumerate(thumbs(source(name)))]
out = thumbs(video, extra)
seq = []
for f in out:
    name, i, _ = min(src, key=lambda s: d(f, s[2]))
    seq.append((name, i))
runs = []
for name, i in seq:
    if runs and runs[-1][0] == name and i == runs[-1][2] + 1: runs[-1][2] = i
    else: runs.append([name, i, i])
print(f'frames {len(out)}, runs {len(runs)}: ' + ' | '.join(f'{n} {a}-{b}' for n, a, b in runs))
