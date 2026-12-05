"""analyse.py OUT.json JOBS.json : Chromium A/V offsets from chromium-av/main.cjs recordings (validator, v5 pass, 2026-11-22).
Run with venv-np/bin/python (numpy).
Per recording (one play of one file):
  clock   : off = median(performanceTime - contextTime) from getOutputTimestamp pairs (ms); a sample at context frame f
            leaves the output at off + 1000 f / rate.
  audio   : the recording's media position on the SOURCE's timeline, by content: windows of 4096 samples every 0.25 s of
            non-silent recording are located in ffmpeg's decode of the source's first audio track by normalised
            cross-correlation (peak must be >= 0.9 and unique); window k at context frame f_k <-> source time T_k.
            Each window gives one estimate of 'audio source time at output time P': T_k at P_k.
  video   : requestVideoFrameCallback entries (mediaTime m, expectedDisplayTime E). Source timeline time of the frame:
            m for a source play; tN + (m - v0) for a cut play (v0 = the cut's first frame time in Chromium, the smallest
            mediaTime seen... taken from the job: 'v0').
  offset  : for each video entry, the audio source time at E (linear in the nearest audio window: T_k + (E - P_k)/1000)
            minus the video source time; median over entries (ms). Positive = audio ahead of the picture.
Job fields: id, path, ref (source file whose audio is the reference), tN (0 for a source play), v0, pair (cut/source pair
key), role ('cut' | 'src'). Writes OUT-analysis.json and prints cut - src per pair."""
import json, subprocess, sys, statistics
import numpy as np
import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
FF = ROOT + '/lossless-cut/ffmpeg/darwin-arm64/ffmpeg'
FP = FF[:-6] + 'ffprobe'
_ref = {}


def ref_audio(path, rate):
    if (path, rate) not in _ref:
        raw = subprocess.run([FF, '-v', 'error', '-i', path, '-map', '0:a:0', '-af', 'pan=mono|c0=c0', '-ar', str(rate), '-f', 'f32le', '-'],
                             capture_output=True, timeout=120).stdout
        j = json.loads(subprocess.run([FP, '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'frame=pts_time',
                                       '-of', 'json', path], capture_output=True, text=True, timeout=60).stdout)
        _ref[(path, rate)] = (np.frombuffer(raw, '<f4').astype(np.float64), float(j['frames'][0]['pts_time']))
    return _ref[(path, rate)]


def locate(w, S):
    n = len(w); w = w - w.mean(); nw = np.linalg.norm(w)
    if nw < 1e-6 or len(S) < n:
        return None, 0
    L = 1 << int(np.ceil(np.log2(len(S) + n)))  # FFT cross-correlation, 'valid' part
    c = np.fft.irfft(np.fft.rfft(S, L) * np.conj(np.fft.rfft(w, L)), L)[:len(S) - n + 1]
    s2 = np.concatenate([[0], np.cumsum(S * S)]); s1 = np.concatenate([[0], np.cumsum(S)])
    e = s2[n:] - s2[:-n] - (s1[n:] - s1[:-n]) ** 2 / n
    c = c / (nw * np.sqrt(np.maximum(e, 1e-12)))
    k = int(np.argmax(c)); pk = float(c[k])
    c2 = c.copy(); c2[max(0, k - 50):k + 50] = -1
    return (k if pk >= 0.9 and float(c2.max()) < pk - 0.2 else None), pk


def analyse(rec, job):
    rate = rec['rate']
    clk = [(c, p) for c, p, *_ in rec['clock'] if c > 0 and p > 0]
    off = statistics.median(p - c * 1000 for c, p in clk)
    jit = statistics.pstdev([p - c * 1000 for c, p in clk]) if len(clk) > 1 else None
    blocks = rec['audio_frames']; x = np.array(rec['audio'], dtype=np.float64)
    f0 = blocks[0] if blocks else 0
    S, s0 = ref_audio(job['ref'], rate)
    wins = []
    step, n = int(0.25 * rate), 4096
    nz = np.flatnonzero(np.abs(x) > 1e-3)
    if not len(nz):
        return dict(error='no audio recorded')
    for st in range(int(nz[0]) + int(0.05 * rate), len(x) - n, step):
        k, pk = locate(x[st:st + n], S)
        if k is not None:
            wins.append((off + (f0 + st) / rate * 1000, s0 + k / rate, pk))
    if not wins:
        return dict(error='audio not located')
    # audio rate check: consecutive windows should advance 1:1 (ms of output per ms of media)
    slope = [((b[1] - a[1]) * 1000) / (b[0] - a[0]) for a, b in zip(wins, wins[1:])]
    offs = []
    for m, E, *_ in rec['video']:
        tv = m if job['role'] == 'src' else job['tN'] + (m - job['v0'])
        P, T, _ = min(wins, key=lambda w: abs(w[0] - E))
        if abs(P - E) > 300:
            continue
        ta = T + (E - P) / 1000
        offs.append((ta - tv) * 1000)
    return dict(id=rec['id'], clock_off_ms=off, clock_jitter_ms=jit, windows=len(wins), audio_rate_slope=[round(s, 4) for s in slope[:6]],
                video_entries=len(rec['video']), offsets_used=len(offs),
                offset_ms_median=statistics.median(offs) if offs else None,
                offset_ms_iqr=(np.percentile(offs, 75) - np.percentile(offs, 25)) if offs else None)


if __name__ == '__main__':
    recs = json.load(open(sys.argv[1])); jobs = {j['id']: j for j in json.load(open(sys.argv[2]))}
    res = []
    for r in recs:
        if 'error' in r:
            res.append(dict(id=r['id'], error=r['error'])); continue
        if jobs[r['id']]['role'] not in ('cut', 'src'):
            continue
        a = analyse(r, jobs[r['id']]); a.update(pair=jobs[r['id']]['pair'], role=jobs[r['id']]['role']); res.append(a)
        print(a.get('id'), a.get('role'), a.get('offset_ms_median'), a.get('offset_ms_iqr'), a.get('windows'), a.get('offsets_used'), a.get('error', ''), flush=True)
    json.dump(res, open(sys.argv[1].replace('.json', '-analysis.json'), 'w'), indent=1)
