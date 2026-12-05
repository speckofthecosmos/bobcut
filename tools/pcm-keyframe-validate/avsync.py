"""avsync.py CUT.mp4 SRC N [--json OUT] : decoded A/V sync of a cut against its source, per decoder (validator pass 3,
2026-11-22). Complements audiocheck.py (packet level) with what decoders output.
For ffmpeg (sw) and AVFoundation (own avfaudio.swift, AVAssetReader on the asset timeline):
  source: audio samples S (first sample at s0), video frame N shown at tN;  cut: audio C (first at c0), first video at v0.
  If the cut keeps the source's A/V relation, C[i] = S[i + P] with P = (c0 - v0 + tN - s0) * rate (predicted lag).
  The actual lag L is found by matching channel 0 of C against S (exact sample match if any, else least mean absolute
  difference over a 4096-sample window, searched over P +- 6000 samples). error = L - P, in samples (0 = in sync).
  Also reports whether the matched samples are bit-identical.
  --track K / check(..., track=K, src_track=J) (2026-11-22, v5 pass): audio track K of the cut against audio track J of the
  source (default J = K; ffmpeg a:K, AVFoundation's K-th audio track). Default K = 0 = the old behaviour."""
import json, os, subprocess, sys, struct, tempfile
D = os.path.dirname(os.path.abspath(__file__))
import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
FF = ROOT + '/lossless-cut/ffmpeg/darwin-arm64/ffmpeg'; FP = FF[:-6] + 'ffprobe'


def sh(cmd, timeout=120):
    try:
        return subprocess.run(cmd, capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return None


def ff_audio(path, td, k=0):
    raw = os.path.join(td, os.path.basename(path) + f'.{k}.ff.f32')
    r = sh([FF, '-v', 'error', '-y', '-i', path, '-map', f'0:a:{k}', '-af', 'pan=mono|c0=c0', '-f', 'f32le', raw])
    if r is None or r.returncode:
        return None
    fr = sh([FP, '-v', 'error', '-select_streams', f'a:{k}', '-show_entries', 'frame=pts_time:stream=sample_rate', '-of', 'json', path])
    jj = json.loads(fr.stdout or '{}'); j = jj['frames'][0]
    d = open(raw, 'rb').read()
    return dict(rate=int(jj['streams'][0]['sample_rate']), first=float(j['pts_time']), x=list(struct.unpack(f'<{len(d) // 4}f', d)))


def ff_video_times(path):
    r = sh([FP, '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', path], 300)
    return sorted(float(x.strip(',')) for x in r.stdout.decode().split() if x.strip(',') not in ('', 'N/A'))


def avf_audio(path, td, k=0):
    raw = os.path.join(td, os.path.basename(path) + f'.{k}.avf.f32')
    r = sh([os.path.join(D, 'avfaudio'), path, raw, str(k)])
    if r is None or r.returncode:
        return None
    j = json.loads(r.stdout.decode().strip().splitlines()[-1])
    d = open(raw, 'rb').read(); ch = j['channels']
    if not ch or not d:
        return None
    x = struct.unpack(f'<{len(d) // 4}f', d)
    return dict(rate=int(j['rate']), first=j['first_pts'], vfirst=j['video_first_pts'], x=list(x[0::ch]), err=r.stderr.decode()[:200])


def avf_video_times(path):
    r = sh([os.path.join(D, 'avf'), 'frames', path], 300)
    return sorted(float(l.split()[0]) for l in r.stdout.decode().splitlines()[1:])


def find_lag(C, S, P, span=6000, win=2048):
    """lag L with C[st+i] == S[st+L+i]: exact match first; else least mean absolute difference over a window that starts
    past the cut's first 4096 samples (decoder warm-up after the pre-roll) and holds signal."""
    lo = min(4096, max(len(C) - win, 0))
    st = next((i for i in range(lo, max(len(C) - win, lo + 1), 256) if max((abs(v) for v in C[i:i + win]), default=0) > 1e-3), None)
    if st is None:
        return None, False, None
    w = C[st:st + win]
    cands = [L for L in range(P - span, P + span + 1) if st + L >= 0 and st + L + len(w) <= len(S)]
    order = sorted(cands, key=lambda L: abs(L - P))  # nearest the prediction first
    for L in order:
        if S[st + L:st + L + 8] == w[:8] and S[st + L:st + L + len(w)] == w:
            return L, True, 0.0
    best = None
    for L in order:
        seg = S[st + L:st + L + len(w)]
        e = 0.0
        for p, q in zip(w, seg):
            e += abs(p - q)
            if best is not None and e > best[1] * len(w):
                break
        else:
            if best is None or e / len(w) < best[1]:
                best = (L, e / len(w))
    if best:
        # discrimination: mean abs difference 5 ms (and 1 sample) away from the found lag
        alt = {}
        for d in (-240, -1, 1, 240):
            L2 = best[0] + d
            if st + L2 >= 0 and st + L2 + len(w) <= len(S):
                alt[d] = round(sum(abs(p - q) for p, q in zip(w, S[st + L2:st + L2 + len(w)])) / len(w), 5)
        find_lag.alt = alt
    return (best[0], False, best[1]) if best else (None, False, None)


def check(cut, src, N, track=0, src_track=None):
    src_track = track if src_track is None else src_track
    out = dict(cut=cut, src=src, N=N, track=track, src_track=src_track)
    with tempfile.TemporaryDirectory() as td:
        for dec, getA, getV in (('ffmpeg', ff_audio, ff_video_times), ('avf', avf_audio, avf_video_times)):
            try:
                sa, ca = getA(src, td, src_track), getA(cut, td, track)
            except Exception as e:
                sa = ca = None
            if not sa or not ca:
                out[dec] = dict(error='audio decode failed: ' + ('source' if not sa else '') + (' cut' if not ca else '')); continue
            sv, cv = getV(src), getV(cut)
            tN, v0 = sv[N], cv[0]
            r = sa['rate']
            P = round((ca['first'] - v0 + tN - sa['first']) * r)
            find_lag.alt = None
            L, exact, mad = find_lag(ca['x'], sa['x'], P)
            out[dec] = dict(rate=r, src_first_audio=sa['first'], cut_first_audio=ca['first'], tN=tN, cut_v0=v0, predicted_lag=P,
                            found_lag=L, error_samples=None if L is None else L - P,
                            error_ms=None if L is None else round((L - P) / r * 1000, 3), bit_identical_window=exact, mad=mad, mad_at_offsets=find_lag.alt,
                            src_samples=len(sa['x']), cut_samples=len(ca['x']))
    return out


if __name__ == '__main__':
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    k = int(sys.argv[sys.argv.index('--track') + 1]) if '--track' in sys.argv else 0
    a = [x for i, x in enumerate(sys.argv[1:], 1) if not x.startswith('--') and sys.argv[i - 1] != '--track']
    r = check(a[0], a[1], int(a[2]), track=k)
    print(json.dumps(r))
