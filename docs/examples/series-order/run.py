"""Order clips cut from continuous recordings by matching each clip's end with the others' starts (port of orderSeries,
src/common/seriesOrder.ts). A join that is only a guess starts a new group. usage: FFMPEG=/path/ffmpeg python3 run.py [workdir]"""
import os, random, subprocess, sys, tempfile
FF = os.environ.get('FFMPEG', 'ffmpeg'); W = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(); os.makedirs(W, exist_ok=True)
TW, TH, PIX, BLOCK, MAX_OVERLAP, OVERLAP, SHORTLIST, CONF, MARGIN = 16, 32, 512, 4, 15, 0.5, 8, 4, 1.5
ff = lambda *a: subprocess.run([FF, '-v', 'error', '-y', *a], check=True, capture_output=True).stdout
diff = lambda a, b: sum(abs(x - y) for x, y in zip(a, b)) / len(a)
coarse = lambda f: [round(sum(f[(y * BLOCK + dy) * TW + x * BLOCK + dx] for dy in range(BLOCK) for dx in range(BLOCK)) / BLOCK ** 2)
                    for y in range(TH // BLOCK) for x in range(TW // BLOCK)]

def order_series(clips):  # clips: list of lists of 512-byte thumbnails
    idx = range(len(clips))
    steps = sorted(diff(c[f - 1], c[f]) for c in clips for f in range(1, len(c)))
    step = max(steps[len(steps) // 2], 0.5)
    tails = lambda c: [c[len(c) - 1 - o] for o in range(min(MAX_OVERLAP + 1, len(c)))]
    ct = {a: [coarse(t) for t in tails(clips[a])] for a in idx}; ch = {b: coarse(clips[b][0]) for b in idx}
    cand = {a: {b for _, b in sorted((min(diff(t, ch[b]) for t in ct[a]), b) for b in idx if b != a)[:SHORTLIST]} for a in idx}
    cache = {}
    def join(a, b):
        if (a, b) not in cache:
            costs = [diff(t, clips[b][0]) / step for t in tails(clips[a])]
            k = next((i for i, c in enumerate(costs) if c < OVERLAP), -1)
            cache[a, b] = (costs[k], k + 1) if k >= 0 else (costs[0], 0)
        return cache[a, b]
    best2 = lambda sc: sorted(sc)[:2]
    clear = lambda b2: b2 and b2[0][0] <= CONF and (len(b2) < 2 or b2[1][0] > b2[0][0] * MARGIN)
    succ = {a: best2([(join(a, b)[0], b) for b in cand[a]]) for a in idx}
    pred = {b: best2([(join(a, b)[0], a) for a in idx if a != b and b in cand[a]]) for b in idx}
    nxt = {}
    for a in idx:
        if clear(succ[a]) and clear(pred[succ[a][0][1]]) and pred[succ[a][0][1]][0][1] == a: nxt[a] = succ[a][0][1]
    seen = set()  # break any cycle at its weakest join
    for s in idx:
        path, i = [], s
        while i is not None and i not in seen: seen.add(i); path.append(i); i = nxt.get(i)
        if i is not None and i in path:
            cyc = path[path.index(i):]; del nxt[max(cyc, key=lambda a: join(a, nxt[a])[0])]
    heads = [i for i in idx if i not in nxt.values()]
    chains = []
    for h in heads:
        g = [h]
        while g[-1] in nxt: g.append(nxt[g[-1]])
        chains.append(g)
    incoming = lambda g: min([join(o[-1], g[0])[0] for o in chains if o is not g], default=0)
    groups = [max(chains, key=incoming)]; rest = [g for g in chains if g is not groups[0]]
    while rest:
        g = min(rest, key=lambda g: join(groups[-1][-1], g[0])[0]); groups.append(g); rest.remove(g)
    order = [i for g in groups for i in g]
    return groups, [(a, b, *join(a, b), nxt.get(a) == b) for a, b in zip(order, order[1:])]

# Two recordings: a Mandelbrot zoom (cut into 8 clips) and a Game of Life run (cut into 4 clips), with uneven lengths
ff('-f', 'lavfi', '-i', 'mandelbrot=s=320x180:rate=30', '-t', '20', '-c:v', 'ffv1', f'{W}/zoom.mkv')
ff('-f', 'lavfi', '-i', 'life=s=32x18:mold=10:rate=10:ratio=0.3:seed=3', '-vf', 'scale=320:180:flags=neighbor,fps=30', '-t', '12', '-c:v', 'ffv1', f'{W}/life.mkv')
truth, rng = [], random.Random(1)
for src, n in (('zoom', 8), ('life', 4)):
    f = 0
    for k in range(n):
        length = rng.randint(55, 80); truth.append((src, k + 1, f, f + length)); f += length
rng.shuffle(truth)
clips = []
for i, (src, k, a, b) in enumerate(truth):  # clip_01.mp4 .. clip_12.mp4 in shuffled order: names say nothing
    out = f'{W}/clip_{i + 1:02}.mp4'
    ff('-i', f'{W}/{src}.mkv', '-vf', f'trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS', '-c:v', 'libx264', '-preset', 'fast', out)
    raw = ff('-i', out, '-vf', f'fps=30,scale={TW}:{TH},format=gray', '-f', 'rawvideo', '-')
    clips.append([raw[j * PIX:(j + 1) * PIX] for j in range(len(raw) // PIX)])

groups, joins = order_series(clips)
name = lambda i: f'clip_{i + 1:02}={truth[i][0]}#{truth[i][1]}'
for g in groups: print('group:', ' '.join(name(i) for i in g))
for a, b, cost, overlap, conf in joins: print(f'  {name(a):18} -> {name(b):18} cost {cost:6.2f} steps  {"confident" if conf else "guess (group boundary)"}')
right = lambda a, b: truth[a][0] == truth[b][0] and truth[b][1] == truth[a][1] + 1
c = [j for j in joins if j[4]]
print(f'confident joins: {len(c)}, wrong: {sum(not right(a, b) for a, b, *_ in c)}; true neighbour pairs reproduced: {sum(right(a, b) for a, b, *_ in joins)}/10')
