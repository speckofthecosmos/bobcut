#!/usr/bin/env python3
# From a rig run's app.log: how much of a merged file's duration was re-encoded, copied with an end trim (outpoint), and copied whole.
# Prints counts and seconds only. usage: merge-shares.py <run dir>
import os, re, subprocess, sys
B = os.environ.get('LLC_FF_DIR', 'lossless-cut/ffmpeg/darwin-arm64')
log = open(os.path.join(sys.argv[1], 'app.log')).read()
dur = lambda p: float(subprocess.run([B + '/ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p], capture_output=True, text=True).stdout or 0)
m = re.findall(r'echo -e "(.*?)" \| ffmpeg', log)
if not m: print('no merge command found'); sys.exit(1)
entries = []
for line in m[-1].split('\\n'):
    f = re.match(r"file 'file:(.*)'", line)
    if f: entries.append({'path': f.group(1), 'outpoint': None})
    o = re.match(r'outpoint ([\d.]+)', line)
    if o: entries[-1]['outpoint'] = float(o.group(1))
# re-encode commands: -ss/-t (a kept part) and the input path, output in the llc-merge temp dir
reencoded = {}
for cmd in re.findall(r'info: (ffmpeg -hide_banner (?:-ss \S+ -t \S+ )?-i .*?-y \S+)', log):
    out = cmd.split()[-1].strip("'")
    t = re.search(r"-t '?([\d.]+)", cmd); src = re.search(r"-i '([^']+)'|-i (\S+)", cmd)
    srcp = src.group(1) or src.group(2)
    reencoded[out] = float(t.group(1)) if t else dur(srcp)
kinds = {'re-encoded': [0, 0.0], 'copied, end trimmed': [0, 0.0], 'copied whole': [0, 0.0]}
for e in entries:
    if e['path'] in reencoded: k, s = 're-encoded', reencoded[e['path']]
    elif e['outpoint'] is not None: k, s = 'copied, end trimmed', e['outpoint']
    else: k, s = 'copied whole', dur(e['path'])
    kinds[k][0] += 1; kinds[k][1] += s
total = sum(v[1] for v in kinds.values())
print(f'{len(entries)} parts, {total:.2f} s: ' + '; '.join(f'{k} {n} ({s:.2f} s, {100 * s / total:.0f}%)' for k, (n, s) in kinds.items()))
