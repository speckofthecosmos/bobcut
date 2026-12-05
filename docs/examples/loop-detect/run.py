"""Repeated-loop detection (port of findLoop, src/common/loopDetect.ts) and lossless removal of a loop at a clip's end.
usage: FFMPEG=/path/ffmpeg python3 run.py [workdir]"""
import os, subprocess, sys, tempfile
FF = os.environ.get('FFMPEG', 'ffmpeg'); W = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(); os.makedirs(W, exist_ok=True)
TW, TH = 16, 32; PIX = TW * TH
ff = lambda *a: subprocess.run([FF, '-v', 'error', '-y', *a], check=True, capture_output=True).stdout
p = lambda n: os.path.join(W, n)

def find_loop(frames, fps, ratio=0.35, identical=1, min_loop=1, min_tail=0.5, opening=2, black=20):
    fr = [frames[i * PIX:(i + 1) * PIX] for i in range(len(frames) // PIX)]
    diff = lambda i, j: sum(abs(a - b) for a, b in zip(fr[i], fr[j]))
    is_black = lambda i: sum(fr[i]) < black * PIX
    total = len(fr)
    while total > 0 and is_black(total - 1): total -= 1
    lo, tail = int(min_loop * fps), int(min_tail * fps)
    if total - tail <= lo: return None
    score = lambda lag, step: (lambda d: sum(d) / len(d))([diff(i, i - lag) for i in range(lag, total, step)])
    scores = [(score(lag, 2), lag) for lag in range(lo, total - tail)]            # 1. loop length
    median = sorted(s for s, _ in scores)[len(scores) // 2]
    if median <= 0: return None
    hits = [(s, lag) for s, lag in scores if s / median < ratio]
    if not hits: return None
    rough = hits[0]
    for h in hits:
        if h[1] - hits[0][1] > fps * 0.5: break
        if h[0] < rough[0]: rough = h
    period, best = -1, float('inf')
    for lag in range(max(lo, rough[1] - 2), min(total - tail, rough[1] + 3)):
        s = score(lag, 1)
        if s < best: best, period = s, lag
    if period <= lo + 2: return None
    aligned = [min(diff(i, max(0, i - period + d)) for d in (-1, 0, 1)) / PIX for i in range(period, total)]
    repeat = period                                                              # 2. where the copies start
    for s in range(len(aligned)):
        if aligned[s] < identical and sorted(aligned[s:])[len(aligned[s:]) // 2] < identical:
            repeat = period + s; break
    start, end = 0, repeat
    while start < repeat - 1 and is_black(start): start += 1
    while end > start + 1 and is_black(end - 1): end -= 1
    ranges, copies_from = [[start, end]], repeat - period                       # 3. saved mid-loop: play the loop's start first
    if repeat < total and copies_from <= fps * opening and end - copies_from > fps:
        last, seam = (end + 1 if end < total else end), copies_from + 1
        for i in range(seam + 1, last):
            if diff(i, i - 1) > diff(seam, seam - 1): seam = i
        if start < seam < end: ranges = [[seam, end], [start, seam]]
    return dict(period=period, repeat=repeat, ranges=ranges)

L = 'testsrc2=s=180x320:r=30:d=3,split=3[a][b][c]'
cut = lambda lbl, a, b: f'[{lbl}]trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS'
clips = {  # name: (filter graph from a 3 s loop of 90 frames, x264 args)
    'midloop.mp4': (f'{L};{cut("a",30,90)}[x];{cut("b",0,90)}[y];{cut("c",0,30)}[z];[x][y][z]concat=n=3', []),
    'tail_nob.mp4': (f'{L};{cut("a",0,90)}[x];{cut("b",0,45)}[y];[c]nullsink;[x][y]concat=n=2', ['-bf', '0']),
    'tail_bf.mp4': (f'{L};{cut("a",0,90)}[x];{cut("b",0,45)}[y];[c]nullsink;[x][y]concat=n=2', [])}
for name, (graph, x) in clips.items():
    ff('-f', 'lavfi', '-i', graph, '-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-g', '30', *x, p(name))
    thumbs = ff('-i', p(name), '-map', '0:v:0', '-vf', f'fps=30,scale={TW}:{TH},format=gray', '-f', 'rawvideo', '-')
    print(f'{name:13} {find_loop(thumbs, 30)}')

hashes = lambda f, *a: [l.split(',')[-1].strip() for l in ff(*a, '-i', f, '-map', '0:v:0', '-f', 'framemd5', '-').decode().splitlines() if not l.startswith('#')]
for name in ('tail_nob.mp4', 'tail_bf.mp4'):  # keep [0, 90): stream copy, stopped by the concat demuxer's outpoint
    open(p('trim.ffconcat'), 'w').write(f"ffconcat version 1.0\nfile '{p(name)}'\noutpoint {90 / 30 - 0.000001:.6f}\n")
    ff('-f', 'concat', '-safe', '0', '-i', p('trim.ffconcat'), '-c', 'copy', p('trimmed.mp4'))
    err = subprocess.run([FF, '-v', 'error', '-i', p('trimmed.mp4'), '-f', 'null', '-'], capture_output=True, text=True).stderr
    out, src = hashes(p('trimmed.mp4')), hashes(p(name))[:90]
    print(f'{name:13} end-trimmed by stream copy: {len(out)} frames (want 90), first 90 identical to source: {out[:90] == src}, decode error lines: {len(err.splitlines())}')
