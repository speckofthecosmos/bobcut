"""mtrack.py TAG [EXTRA MUX FLAGS...] : every stream of a multi-stream source, per cut (validator, v5 pass, 2026-11-22).
Per (source, N): pinned pcmcut (PCM_TOOL_DIR) -> mux.py -> exit code, stderr WARNING lines, the cut's stream list against
the source's, and for EVERY audio track k: avsync.check(track=k) in ffmpeg and AVFoundation (decoded-sample lag, 0 = the
source's A/V relation; the sources in src-audio-v5/ carry different audio per track, so track k cannot match track j).
A source stream absent from the cut must be named by a refusal (exit 3) or a WARNING line: otherwise 'SILENT-DROP'.
Serial (one decode job). Writes results-mtrack-TAG.jsonl; every row carries the tool checksums."""
import json, os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import validate as V, avsync

FP = V.FP
cases = []
for b in ('b01_two_distinct.mp4', 'b02_three_tracks.mp4', 'b03_subtitle.mp4', 'b04_timecode.mov', 'b05_aac_alac.mov'):
    cases += [(f'src-audio-v5/{b.rsplit(".", 1)[0]}.h264', f'src-audio-v5/{b}', n) for n in (1, 14, 29, 30, 31, 75, 179)]
cases += [('src-audio/a10_two_tracks.h264', 'src-audio/a10_two_tracks.mp4', n) for n in (1, 14, 29, 30, 31, 75, 179)]
cases += [('src/r_fake_gp_media_with_real_gpmf.h264', 'dl/fate2/mov_fake-gp-media-with-real-gpmf.mp4', n) for n in (1, 60, 125)]


def streams(p):
    r = subprocess.run([FP, '-v', 'error', '-show_entries', 'stream=index,codec_type,codec_name,codec_tag_string', '-of', 'json', p],
                       capture_output=True, text=True, timeout=60)
    return [(s.get('codec_type'), s.get('codec_name'), s.get('codec_tag_string')) for s in json.loads(r.stdout or '{}').get('streams', [])]


if __name__ == '__main__':
    tag = sys.argv[1]; extra = sys.argv[2:]
    wd = os.path.join(V.D, 'work-mtrack', tag); os.makedirs(wd, exist_ok=True)
    sha = {'pcmcut': V._sha(os.path.join(V.SPIKE, 'pcmcut.py')), 'mux': V._sha(os.path.join(V.SPIKE, 'mux.py')), 'dir': V.SPIKE}
    with open(os.path.join(V.D, f'results-mtrack-{tag}.jsonl'), 'w') as fo:
        for h264, orig, N in cases:
            h, o = os.path.join(V.D, h264), os.path.join(V.D, orig)
            base = os.path.join(wd, f'{os.path.basename(h)[:-5]}_{N}')
            row = dict(h264=h264, orig=orig, N=N, mux_flags=extra, tool_sha256=sha, src_streams=streams(o))
            rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'pcmcut.py'), h, str(N), base + '.h264'], 300)
            row['pcmcut_rc'] = rc
            if rc not in (0, 4):
                row['status'] = 'refused'; row['refusal'] = (se.strip().splitlines() or ['?'])[-1][:200]
            else:
                rc, so, se = V.run([V.PY, os.path.join(V.SPIKE, 'mux.py'), base + '.h264', o, base + '.mp4'] + extra, 300)
                row['mux_rc'] = rc; row['mux_stderr'] = se.strip()[-800:]
                row['mux_warnings'] = [l for l in se.splitlines() if l.startswith('WARNING')]
                if rc:
                    row['status'] = 'mux-refused' if rc == 3 else 'mux-error'
                else:
                    cs = streams(base + '.mp4'); row['cut_streams'] = cs
                    src_a = [s for s in row['src_streams'] if s[0] == 'audio']; cut_a = [s for s in cs if s[0] == 'audio']
                    src_other = [s for s in row['src_streams'][1:] if s[0] != 'audio']; cut_other = [s for s in cs[1:] if s[0] != 'audio']
                    from collections import Counter  # by count: b02 has two AAC tracks with the same (type, codec, tag)
                    missing = list((Counter(src_a) - Counter(cut_a)).elements()) + list((Counter(src_other) - Counter(cut_other)).elements())
                    row['missing_streams'] = missing
                    row['silent_drops'] = [s for s in missing if not row['mux_warnings']]
                    row['tracks'] = []
                    for k in range(len(cut_a)):
                        sk = k  # track order kept; a permutation shows as no match (distinct audio per track)
                        try:
                            a = avsync.check(base + '.mp4', o, N, track=k, src_track=sk)
                        except Exception as e:
                            a = dict(error=repr(e)[:200])
                        row['tracks'].append({'k': k, 'src_k': sk, 'codec': cut_a[k][1],
                                              **{d: {x: (a.get(d) or {}).get(x) for x in ('error_samples', 'error', 'bit_identical_window', 'mad', 'found_lag', 'predicted_lag', 'cut_samples')} for d in ('ffmpeg', 'avf')}})
                    row['status'] = 'SILENT-DROP' if row['silent_drops'] else ('dropped-with-warning' if missing else 'all-streams-carried')
            fo.write(json.dumps(row) + '\n'); fo.flush()
            print(os.path.basename(base), row['status'], row.get('pcmcut_rc'), row.get('mux_rc'), row.get('missing_streams'),
                  [(t['k'], t['codec'], t['ffmpeg'].get('error_samples', t['ffmpeg'].get('error')), t['avf'].get('error_samples', t['avf'].get('error'))) for t in row.get('tracks', [])],
                  row.get('mux_warnings'), flush=True)
