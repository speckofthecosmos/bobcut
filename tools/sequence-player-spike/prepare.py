#!/usr/bin/env python3
# Prepares the inputs of page.html: each fixture remuxed to fragmented MP4 (whole, and one file per track) under parts/,
# and list-m.json (fixtures/matching m01-m10) / list-b.json (fixtures/big b001-b300) with durations and first-frame times.
#   python3 prepare.py     (then: Electron main.cjs <mse|mse2|swap|filmstrip> <m|b>, under quiet-space)
import json, os, subprocess
B = os.environ.get('LLC_FF_DIR', 'lossless-cut/ffmpeg/darwin-arm64')
FX = os.path.abspath('fixtures')  # absolute: page.html loads 'file://' + src
HERE = os.path.dirname(os.path.abspath(__file__))
frag = ['-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4']
def ff(*a): subprocess.run([B + '/ffmpeg', '-v', 'error', '-y', *a], check=True)
def probe(*a): return subprocess.run([B + '/ffprobe', '-v', 'error', *a], capture_output=True, text=True, check=True).stdout
for name, src_dir, files in [('m', 'matching', [f'm{i:02d}.mp4' for i in range(1, 11)]), ('b', 'big', [f'b{i:03d}.mp4' for i in range(1, 301)])]:
    os.makedirs(f'{HERE}/parts/{name}', exist_ok=True)
    out = []
    for f in files:
        src = f'{FX}/{src_dir}/{f}'; base = f'parts/{name}/{f[:-4]}'
        ff('-i', src, '-map', '0', '-c', 'copy', *frag, f'{HERE}/{base}.mp4')
        ff('-i', src, '-map', '0:v:0', '-c', 'copy', *frag, f'{HERE}/{base}.v.mp4')
        ff('-i', src, '-map', '0:a:0', '-c', 'copy', *frag, f'{HERE}/{base}.a.mp4')
        duration = float(probe('-show_entries', 'format=duration', '-of', 'csv=p=0', src))
        v_start = min(float(x) for x in probe('-select_streams', 'v', '-show_entries', 'packet=pts_time', '-read_intervals', '%+#4', '-of', 'csv=p=0', f'{HERE}/{base}.v.mp4').split())
        a_start = float(probe('-select_streams', 'a', '-show_entries', 'stream=start_time', '-of', 'csv=p=0', f'{HERE}/{base}.a.mp4').strip() or 0)
        out.append({'url': f'{base}.mp4', 'src': src, 'duration': duration, 'v': f'{base}.v.mp4', 'a': f'{base}.a.mp4', 'vStart': v_start, 'aStart': a_start})
    json.dump(out, open(f'{HERE}/list-{name}.json', 'w'))
    print(name, len(out), 'parts')
