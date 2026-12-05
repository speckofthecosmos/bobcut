"""run.py TAG : Chromium A/V sync of a handful of audio cuts (validator, v5 pass, 2026-11-22). For each case: the cut (played
from 0) and its source (played from t_N), each played REPS times, interleaved, in one Electron run under quiet-space; then
analyse.py (venv-np). Sync error of a cut = median offset of its plays - median offset of the source's plays. Noise floor:
the spread between plays of the same file (source vs source, cut vs cut). Cut files: work-audio/TAG-2/ (audiorun2.py).
Writes chromium-av/jobs-TAG.json, out-TAG.json, out-TAG-analysis.json, summary-TAG.json."""
import json, os, subprocess, sys, statistics
D = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
E = ROOT + '/lossless-cut/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
FP = ROOT + '/lossless-cut/ffmpeg/darwin-arm64/ffprobe'
TAG = sys.argv[1]; REPS = int(sys.argv[2]) if len(sys.argv) > 2 else 3
CASES = [('src-audio/a01_aac_elst', 14), ('src-audio/a01_aac_elst', 75), ('src-audio/a02_aac_noelst', 30), ('src-audio/a03_aacat_44k', 30),
         ('src-audio/a04_ac3', 31), ('src-audio/a12_vfr_aac', 75), ('src/n09_vfr_with_audio', 47)]


def vtimes(p):
    out = subprocess.run([FP, '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', p],
                         capture_output=True, text=True, timeout=120).stdout.split()
    return sorted(float(x.strip(',')) for x in out if x.strip(',') not in ('', 'N/A'))


def rate(p):
    return int(subprocess.run([FP, '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', p],
                              capture_output=True, text=True, timeout=60).stdout.split()[0].strip(','))


jobs = []
for base, N in CASES:
    orig = os.path.join(D, base + ('.av.mp4' if 'n09' in base else '.mp4'))
    cut = os.path.join(D, 'work-audio', TAG + '-2', f'{os.path.basename(base)}_{N}.mp4')
    if not os.path.exists(cut):
        print('missing', cut); continue
    tN = vtimes(orig)[N]; v0 = vtimes(cut)[0]; r = rate(orig)
    for k in range(REPS):
        jobs.append(dict(id=f'{os.path.basename(base)}@{N}/cut/{k}', path=cut, t0=0, rate=r, seconds=2.5, ref=orig, tN=tN, v0=v0, pair=f'{os.path.basename(base)}@{N}', role='cut'))
        jobs.append(dict(id=f'{os.path.basename(base)}@{N}/src/{k}', path=orig, t0=tN + 0.0002, rate=r, seconds=2.5, ref=orig, tN=0, v0=0, pair=f'{os.path.basename(base)}@{N}', role='src'))
# last-frame cuts (v4 defect 5, the v5 tail guard): reported duration and how much audio Chromium plays (role 'last'),
# with the source played from t_N as the codec control (does Chromium decode this codec at all)
for base in ('a01_aac_elst', 'a04_ac3', 'a05_eac3', 'a06_opus', 'a07_alac', 'a09_pcm'):
    for N in (177, 179):
        cut = os.path.join(D, 'work-lastframe', TAG, f'{base}_{N}.mp4')
        orig = next(os.path.join(D, 'src-audio', base + e) for e in ('.mp4', '.mov') if os.path.exists(os.path.join(D, 'src-audio', base + e)))
        if os.path.exists(cut):
            tN = vtimes(orig)[N]
            jobs.append(dict(id=f'{base}@{N}/last', path=cut, t0=0, rate=rate(orig), seconds=0.6, ref=orig, tN=tN, v0=0, pair=f'last:{base}@{N}', role='last'))
            jobs.append(dict(id=f'{base}@{N}/lastsrc', path=orig, t0=tN + 0.0002, rate=rate(orig), seconds=0.6, ref=orig, tN=0, v0=0, pair=f'last:{base}@{N}', role='lastsrc'))
jp, op = os.path.join(D, 'chromium-av', f'jobs-{TAG}.json'), os.path.join(D, 'chromium-av', f'out-{TAG}.json')
json.dump(jobs, open(jp, 'w'))
pr = subprocess.Popen(['quiet-space', '--', E, os.path.join(D, 'chromium-av', 'main.cjs'), jp, op], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    pr.wait(timeout=1200)
except subprocess.TimeoutExpired:  # plain SIGTERM so quiet-space cleans up its desktop
    pr.terminate(); pr.wait(timeout=60)
subprocess.run([os.path.join(D, 'venv-np/bin/python'), os.path.join(D, 'chromium-av', 'analyse.py'), op, jp], timeout=1200)
res = json.load(open(op.replace('.json', '-analysis.json')))
summ = {}
for pair in sorted({j['pair'] for j in jobs if j['role'] in ('cut', 'src')}):
    c = [x['offset_ms_median'] for x in res if x.get('pair') == pair and x.get('role') == 'cut' and x.get('offset_ms_median') is not None]
    s = [x['offset_ms_median'] for x in res if x.get('pair') == pair and x.get('role') == 'src' and x.get('offset_ms_median') is not None]
    summ[pair] = dict(cut=c, src=s, error_ms=(statistics.median(c) - statistics.median(s)) if c and s else None,
                      spread_cut_ms=(max(c) - min(c)) if c else None, spread_src_ms=(max(s) - min(s)) if s else None)
    print(pair, summ[pair], flush=True)
raw = {r['id']: r for r in json.load(open(op))} if os.path.exists(op) else {}
for j in jobs:
    if j['role'] in ('last', 'lastsrc'):
        r = raw.get(j['id']) or {}
        x = r.get('audio') or []
        nz = [i for i, v in enumerate(x) if abs(v) > 1e-4]
        summ[j['id']] = dict(duration=r.get('duration'), media_error=r.get('media_error'), error=r.get('error'),
                             nonsilent_samples=(nz[-1] - nz[0] + 1) if nz else 0, recorded=len(x), video_frames=len(r.get('video') or []))
        print(j['id'], summ[j['id']], flush=True)
json.dump(summ, open(os.path.join(D, 'chromium-av', f'summary-{TAG}.json'), 'w'), indent=1)
