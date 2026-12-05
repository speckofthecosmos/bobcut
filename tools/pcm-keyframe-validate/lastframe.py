"""lastframe.py TAG : last-frame cuts whose audio ends inside the packet holding t_N (v4 defect 5; validator, v5 pass,
2026-11-22). Per (source, N): pinned pcmcut + mux.py, then per decoder (ffmpeg; AVFoundation via avfaudio):
  expected : the source's decoded audio from t_N to its end, on that decoder's own timeline (samples with time >= t_N;
             t_N from that decoder's video frame times), and the count of those samples;
  got      : the cut's decoded audio from the cut's first video time on;
  compare  : count equal, samples equal (max abs difference), nothing extra after the expected end (the appended copy of
             the last packet must not be heard), first-sample offset.
Durations: ffprobe format and per-stream duration, AVFoundation asset duration (avf frames), expected = the source's
duration minus t_N, and the cut's video duration. Chromium duration is read separately (chromium-video harness).
Writes results-lastframe-TAG.jsonl."""
import json, os, struct, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V, avsync

CASES = [(f'src-audio/{s}', n) for s in ('a04_ac3', 'a05_eac3', 'a07_alac', 'a01_aac_elst', 'a06_opus', 'a09_pcm') for n in (177, 178, 179)]


def ffdur(p):
    j = json.loads(subprocess.run([V.FP, '-v', 'error', '-show_entries', 'format=duration:stream=index,codec_type,duration,start_time,nb_frames',
                                   '-of', 'json', p], capture_output=True, text=True, timeout=60).stdout or '{}')
    return dict(format=float(j.get('format', {}).get('duration', 'nan')),
                streams=[(s['codec_type'], s.get('start_time'), s.get('duration'), s.get('nb_frames')) for s in j.get('streams', [])])


def decoded(dec, path, td):
    a = (avsync.ff_audio if dec == 'ffmpeg' else avsync.avf_audio)(path, td)
    v = (avsync.ff_video_times if dec == 'ffmpeg' else avsync.avf_video_times)(path)
    return a, v


if __name__ == '__main__':
    tag = sys.argv[1]
    sha = {'pcmcut': V._sha(os.path.join(V.SPIKE, 'pcmcut.py')), 'mux': V._sha(os.path.join(V.SPIKE, 'mux.py')), 'dir': V.SPIKE}
    wd = os.path.join(V.D, 'work-lastframe', tag); os.makedirs(wd, exist_ok=True)
    with open(os.path.join(V.D, f'results-lastframe-{tag}.jsonl'), 'w') as fo:
        for base, N in CASES:
            h = os.path.join(V.D, base + '.h264'); o = next(os.path.join(V.D, base + e) for e in ('.mp4', '.mov') if os.path.exists(os.path.join(V.D, base + e)))
            cut = os.path.join(wd, f'{os.path.basename(base)}_{N}')
            row = dict(src=base, N=N, tool_sha256=sha)
            rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'pcmcut.py'), h, str(N), cut + '.h264'], 300)
            row['pcmcut_rc'] = rc
            if rc not in (0, 4):
                row['status'] = 'refused'; row['refusal'] = se.strip()[-200:]; fo.write(json.dumps(row) + '\n'); print(row, flush=True); continue
            rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'mux.py'), cut + '.h264', o, cut + '.mp4'], 300)
            row['mux_rc'] = rc; row['mux_warnings'] = [l for l in se.splitlines() if l.startswith('WARNING')]
            if rc:
                row['status'] = 'mux-error'; row['err'] = se[-300:]; fo.write(json.dumps(row) + '\n'); print(row, flush=True); continue
            row['dur_src'] = ffdur(o); row['dur_cut'] = ffdur(cut + '.mp4')
            with tempfile.TemporaryDirectory() as td:
                for dec in ('ffmpeg', 'avf'):
                    try:
                        (sa, sv), (ca, cv) = decoded(dec, o, td), decoded(dec, cut + '.mp4', td)
                    except Exception as e:
                        row[dec] = dict(error=repr(e)[:200]); continue
                    if not sa or not ca:
                        row[dec] = dict(error='decode failed', src=bool(sa), cut=bool(ca)); continue
                    r = sa['rate']; tN = sv[N]; v0 = cv[0]
                    i0 = round((tN - sa['first']) * r)  # first source sample at or after t_N
                    exp = sa['x'][max(i0, 0):]
                    j0 = round((v0 - ca['first']) * r)  # cut sample at its first video time
                    got = ca['x'][max(j0, 0):]
                    n = min(len(exp), len(got))
                    md = max((abs(a - b) for a, b in zip(exp[:n], got[:n])), default=None)
                    row[dec] = dict(rate=r, tN=tN, src_first=sa['first'], cut_first=ca['first'], cut_v0=v0, i0=i0, j0=j0,
                                    expected_samples=len(exp), got_samples=len(got), extra_samples=len(got) - len(exp),
                                    max_abs_diff=md, identical=n == len(exp) == len(got) and md == 0,
                                    cut_total_samples=len(ca['x']), src_total_samples=len(sa['x']))
                    if dec == 'avf':
                        row[dec]['avf_asset_duration'] = V.avf_frames(cut + '.mp4')['duration']
                        row[dec]['avf_src_duration'] = V.avf_frames(o)['duration']
            row['status'] = 'ok'
            fo.write(json.dumps(row) + '\n'); fo.flush()
            print(os.path.basename(base), N, 'mux', row['mux_rc'], row['mux_warnings'][:1],
                  {d: {k: row[d].get(k) for k in ('expected_samples', 'got_samples', 'extra_samples', 'max_abs_diff', 'identical', 'error', 'avf_asset_duration')} for d in ('ffmpeg', 'avf')},
                  'ffprobe dur', row['dur_cut']['format'], 'src-tN', round(row['dur_src']['format'] - row['ffmpeg'].get('tN', 0), 6) if 'tN' in row.get('ffmpeg', {}) else None, flush=True)
