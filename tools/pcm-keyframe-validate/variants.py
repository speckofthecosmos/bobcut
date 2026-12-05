"""variants.py TAG "FLAGS" [--only SUBSTR ...] [--all-n SUBSTR ...] : run the validate.py checks with extra pcmcut flags
(e.g. "--small-idr", "--level=52", "--profile=110 --level=52") into work-TAG/, sharing the source caches of work/.
Writes results-variant-TAG.jsonl. Same per-case checks as validate.case (raw sw, kept bytes, MP4 sw/VT/AVF, AVF image
generator, ffmpeg seek)."""
import json, os, shutil, sys
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V

TAG, FLAGS = sys.argv[1], sys.argv[2].split()
_run = V.run


def run(cmd, timeout=45):
    if len(cmd) > 1 and cmd[1].endswith('pcmcut.py'):
        cmd = cmd + FLAGS
    return _run(cmd, timeout)


def init():
    V.run = run
    V.WORK = os.path.join(V.D, 'work-' + TAG + os.environ.get('PCM_RESULT_SUFFIX', ''))


def job(a):
    init()
    os.makedirs(os.path.join(V.WORK, a[0]), exist_ok=True)
    src_cache = os.path.join(V.D, 'work', a[0], 'orig.json')
    dst = os.path.join(V.WORK, a[0], 'orig.json')
    if os.path.exists(src_cache) and not os.path.exists(dst):
        shutil.copy(src_cache, dst)
    return V._case(a)


if __name__ == '__main__':
    args = sys.argv[3:]
    only = [a for i, a in enumerate(args) if i and args[i - 1] == '--only']
    every = [a for i, a in enumerate(args) if i and args[i - 1] == '--all-n']
    names = sorted(f[:-5] for f in os.listdir(V.SRC) if f.endswith('.h264'))
    names = [n for n in names if any(o in n for o in only)] if only else names
    with ProcessPoolExecutor(int(os.environ.get("PCM_JOBS", "4"))) as ex:
        infos = dict(zip(names, ex.map(V.source_info, names)))  # caches in work/
    K = int(args[args.index('--max-per-src') + 1]) if '--max-per-src' in args else 0
    todo = []
    for n in names:
        ns = V.pick_ns(infos[n], every=any(e in n for e in every))
        if K and len(ns) > K:
            ns = [ns[(len(ns) - 1) * k // (K - 1)] for k in range(K)] if K > 1 else ns[:1]
        todo += [(n, N, True) for N in ns]
    outp = os.path.join(V.D, f"results-variant-{TAG}{os.environ.get('PCM_RESULT_SUFFIX', '')}.jsonl")  # rows carry tool_sha256
    print(f'{len(todo)} cases, flags {FLAGS}', flush=True)
    with ProcessPoolExecutor(int(os.environ.get("PCM_JOBS", "4")), initializer=init) as ex, open(outp, 'w') as f:
        for r in ex.map(job, todo):
            r['flags'] = FLAGS
            f.write(json.dumps(r) + '\n'); f.flush()
            print(json.dumps({k: r.get(k) for k in ('src', 'N', 'status', 'refusal')}), flush=True)
