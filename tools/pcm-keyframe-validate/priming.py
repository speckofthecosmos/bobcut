"""priming.py TAG SRC.h264 ORIG.mp4 N[,N...] : AAC implicit priming, default vs --match-implicit-priming (validator, v5 pass,
2026-11-22). Per N: one pinned pcmcut cut, muxed twice (default; --match-implicit-priming). For each MP4:
  mux exit code and WARNING lines; the video edit list (empty edit D, in seconds);
  A/V sync per audio track by decoded samples (avsync.check) in ffmpeg and AVFoundation; for AVFoundation also the error
    corrected by D (the author's reading: avsync takes the empty edit's frame at 0 as frame N);
  WHAT A VIEWER GETS at the first frame:
    ffmpeg   : first decoded video frame (default demux, container time base): its time, and whether it is source frame N
               (hash against the harness's cached source decode); the audio track's first presented time;
    AVFoundation reader (avfluma frames): the frame at time 0 (hash, mean luma, is it frame N), and the first frame that IS
               frame N, with its time;
    AVFoundation image generator (avfluma gen) at t=0 and at t=D+0.2 ms: actual time, mean RGB, is it frame N (vs the
               source's generator image at tN).
Writes results-priming-TAG.jsonl (rows carry tool checksums)."""
import json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V, avsync, compare45

AVFL = os.path.join(V.D, 'avfluma')


def sh(cmd, t=120):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=t).stdout
    except subprocess.TimeoutExpired:
        return 'TIMEOUT'


def avfl_frames(p):
    out = sh([AVFL, 'frames', p], 300).splitlines()
    return [(float(a), b, float(c)) for a, b, c in (l.split() for l in out[1:] if len(l.split()) == 3)]


def avfl_gen(p, ts):
    res = []
    for l in sh([AVFL, 'gen', p] + [f'{t:.6f}' for t in ts]).splitlines():
        f = l.split()
        res.append(dict(t=f[0], actual=float(f[1]), md5=f[2], mean_rgb=float(f[3])) if len(f) == 4 and f[1] != 'error' else dict(t=f[0], error=' '.join(f[1:])))
    return res


def first_times(p):
    j = json.loads(sh([V.FP, '-v', 'error', '-show_entries', 'stream=index,codec_type,start_time', '-of', 'json', p]) or '{}')
    return {f"{s['codec_type']}{s['index']}": float(s.get('start_time') or 'nan') for s in j.get('streams', [])}


def run(tag, h264, orig, Ns, src_name):
    sha = {'pcmcut': V._sha(os.path.join(V.SPIKE, 'pcmcut.py')), 'mux': V._sha(os.path.join(V.SPIKE, 'mux.py')), 'dir': V.SPIKE}
    info = V.source_info(src_name) if src_name else None
    wd = os.path.join(V.D, 'work-priming', tag); os.makedirs(wd, exist_ok=True)
    src_avf = avfl_frames(orig)
    src_ff = V.framemd5(orig, mp4=True, demux_tb=True)
    nA = len([s for s in first_times(orig) if s.startswith('audio')])
    with open(os.path.join(V.D, f'results-priming-{tag}.jsonl'), 'a') as fo:
        for N in Ns:
            base = os.path.join(wd, f'{os.path.basename(h264)[:-5]}_{N}')
            rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'pcmcut.py'), h264, str(N), base + '.h264'], 300)
            for mode in ('default', 'match'):
                row = dict(src=os.path.relpath(h264, V.D), orig=os.path.relpath(orig, V.D), N=N, mode=mode, tool_sha256=sha, pcmcut_rc=rc)
                if rc not in (0, 4):
                    row['status'] = 'refused'; row['refusal'] = (se.strip().splitlines() or ['?'])[-1][:200]
                    fo.write(json.dumps(row) + '\n'); print(row, flush=True); continue
                mp4 = f'{base}_{mode}.mp4'
                r2, so2, se2 = V.run([V.PY, os.path.join(V.SPIKE, 'mux.py'), base + '.h264', orig, mp4] + (['--match-implicit-priming'] if mode == 'match' else []), 300)
                row['mux_rc'] = r2; row['mux_warnings'] = [l for l in se2.splitlines() if l.startswith('WARNING')]
                if r2:
                    row['status'] = 'mux-error'; row['mux_err'] = se2[-300:]; fo.write(json.dumps(row) + '\n'); print(row, flush=True); continue
                el = compare45.elsts(mp4)
                row['elst'] = el
                v = next(e for e in el if e['handler'] == 'vide')
                D_elst = sum(d for d, t, _ in v['elst'] if t == -1) / v['movie_timescale']
                # v6 pass: v6 no longer gives the video an empty edit; frame N is held D longer instead. D measured from the
                # cut's own presentation times (ffmpeg, container time base, exact): hold of the first picture minus the
                # source's duration of frame N. Also kept: mux's own summary value (a claim, not used for the verdict).
                try:
                    row['D_mux'] = json.loads(so2.strip().splitlines()[-1]).get('first_picture_held_seconds')
                except Exception:
                    row['D_mux'] = None
                ffc = V.framemd5(mp4, mp4=True, demux_tb=True)
                sp = src_ff['pts']
                D_hold = (ffc['pts'][1] - ffc['pts'][0]) - (sp[N + 1] - sp[N]) if len(ffc['pts']) > 1 and len(sp) > N + 1 else 0.0
                row['D_elst'] = D_elst; row['D_hold'] = D_hold
                D = D_elst if D_elst > 0 else (D_hold if D_hold > 1e-6 else 0.0)
                row['D_s'] = D
                # every later picture exactly D later than in the source (relative to frame N): max deviation in seconds
                row['later_shift_max_dev'] = max((abs((ffc['pts'][k] - ffc['pts'][0]) - (sp[N + k] - sp[N]) - D)
                                                  for k in range(1, min(len(ffc['pts']), len(sp) - N))), default=None)
                row['stream_start'] = first_times(mp4)
                # A/V sync per audio track
                row['sync'] = []
                for k in range(nA):
                    try:
                        a = avsync.check(mp4, orig, N, track=k)
                    except Exception as e:
                        a = {'ffmpeg': {'error': repr(e)[:100]}, 'avf': {}}
                    rate = (a.get('avf') or {}).get('rate') or (a.get('ffmpeg') or {}).get('rate')
                    ea = (a.get('avf') or {}).get('error_samples')
                    row['sync'].append(dict(k=k, ffmpeg=(a.get('ffmpeg') or {}).get('error_samples', (a.get('ffmpeg') or {}).get('error')),
                                            avf=ea if ea is not None else (a.get('avf') or {}).get('error'),
                                            avf_corrected_by_D=None if ea is None or not rate else round(ea + D * rate, 1),
                                            ff_corrected_by_D=None if not rate or not isinstance((a.get('ffmpeg') or {}).get('error_samples'), (int, float))
                                            else round(a['ffmpeg']['error_samples'] + D * rate, 1),
                                            ff_exact=(a.get('ffmpeg') or {}).get('bit_identical_window'), avf_exact=(a.get('avf') or {}).get('bit_identical_window'),
                                            avf_cut_v0=(a.get('avf') or {}).get('cut_v0'), ff_cut_v0=(a.get('ffmpeg') or {}).get('cut_v0')))
                # ffmpeg: first decoded frame
                ff = V.framemd5(mp4, mp4=True, demux_tb=True)
                fN = src_ff['hashes'][N] if len(src_ff['hashes']) > N else None
                row['ffmpeg_first'] = dict(t=ff['pts'][0] if ff['pts'] else None, is_frame_N=bool(ff['hashes']) and ff['hashes'][0] == fN,
                                           frames=len(ff['hashes']), expected=len(src_ff['hashes']) - N,
                                           all_frames_exact=ff['hashes'] == src_ff['hashes'][N:])
                # AVFoundation reader
                af = avfl_frames(mp4)
                hN = src_avf[N][1] if len(src_avf) > N else None
                at0 = next((f for f in af if abs(f[0]) < 1e-6), None)
                firstN = next((f for f in af if f[1] == hN), None)
                row['avf_reader'] = dict(first=af[:2], at_time0=at0 and dict(t=at0[0], luma=at0[2], is_frame_N=at0[1] == hN),
                                         first_frame_N=firstN and dict(t=firstN[0], luma=firstN[2]), frames=len(af),
                                         src_frame_N_luma=src_avf[N][2] if hN else None,
                                         leading_frames_before_N=af.index(firstN) if firstN else None,
                                         frames_from_N_exact=bool(firstN) and [f[1] for f in af[af.index(firstN):]] == [f[1] for f in src_avf[N:]])
                # AVFoundation image generator
                tN = src_avf[N][0] if hN else 0
                gs = avfl_gen(orig, [tN + 0.0002])
                gc = avfl_gen(mp4, [0.0, D + 0.0002])
                row['avf_gen'] = dict(src_at_tN=gs[0], cut_at_0=gc[0], cut_at_D=gc[1] if len(gc) > 1 else None,
                                      at_0_is_frame_N=gc[0].get('md5') == gs[0].get('md5'),
                                      at_D_is_frame_N=len(gc) > 1 and gc[1].get('md5') == gs[0].get('md5'))
                row['status'] = 'ok'
                fo.write(json.dumps(row) + '\n'); fo.flush()
                print(N, mode, 'rc', r2, 'D', round(D, 6), 'Dhold', round(row['D_hold'], 6), 'Dmux', row['D_mux'], 'later_dev', row['later_shift_max_dev'], 'sync', [(s['ffmpeg'], s['avf'], s['ff_corrected_by_D'], s['avf_corrected_by_D']) for s in row['sync']],
                      'ff first', row['ffmpeg_first']['t'], row['ffmpeg_first']['is_frame_N'],
                      'avf@0', row['avf_reader']['at_time0'], 'avf frameN at', row['avf_reader']['first_frame_N'],
                      'gen0', gc[0].get('mean_rgb'), row['avf_gen']['at_0_is_frame_N'], 'genD', row['avf_gen']['at_D_is_frame_N'],
                      'warn', [w[:60] for w in row['mux_warnings']], flush=True)


if __name__ == '__main__':
    tag, h264, orig, Ns = sys.argv[1], sys.argv[2], sys.argv[3], [int(x) for x in sys.argv[4].split(',')]
    src_name = sys.argv[5] if len(sys.argv) > 5 else None
    run(tag, os.path.abspath(h264), os.path.abspath(orig), Ns, src_name)
