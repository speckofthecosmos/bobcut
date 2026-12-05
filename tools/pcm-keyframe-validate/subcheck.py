"""subcheck.py : v6 claim "mov_text subtitles carried with the right cue times; every stream not carried named in a WARNING
and in the JSON summary; --refuse-dropped-streams exits 3" (validator, v6 pass, 2026-11-22). Run with the spike venv's
Python (PyAV). Sources: src-audio-v5/b03_subtitle.mp4 (2 cues) and own ones built here into src-subs-v6/ (gen inside):
  s1  x264 320x240 30 fps 10 s + AAC + two mov_text tracks (eng: 7 cues with gaps, back-to-back cues, a cue starting
      exactly on a frame; fra: 3 long cues);
  s2  s1 + 3 chapters;   s3  video + AAC + a PNG cover (attached picture);   s4  video + AAC of 2 s (nothing after 5 s);
  s5  video + a second video stream.
Per cut (pinned pcmcut + mux.py): mux exit code, WARNING lines, summary dropped_streams / not_carried / subtitles; per
source subtitle track the cut's track (by language), its cues (PyAV packets: pts, duration, bytes) against the expected
list (source cues ending after t_N: start max(s, t_N) - t_N, end - t_N, same bytes; times compared in milliseconds, 1 ms
tolerance), and ffmpeg's own decode of the cut's subtitle track to SRT against the source's SRT shifted by t_N.
Stream accounting: every source stream is in the cut, or named in a WARNING line AND in dropped_streams; chapters too.
--refuse-dropped-streams: exit 3 and no output file iff something would be dropped; --no-audio --refuse-dropped-streams:
audio excepted. Writes results-subs-v6.jsonl."""
import json, os, subprocess, sys
from fractions import Fraction
D = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, D)
import validate as V
import av

FF = V.FF
S = os.path.join(D, 'src-subs-v6'); os.makedirs(S, exist_ok=True)
WD = os.path.join(D, 'work-subs-v6'); os.makedirs(WD, exist_ok=True)


def sh(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode:
        raise RuntimeError(' '.join(cmd)[:200] + ' -> ' + p.stderr[-300:])
    return p.stdout


def srt(path, cues):
    def ts(t):
        ms = round(t * 1000); return f'{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}'
    open(path, 'w').write(''.join(f'{k + 1}\n{ts(a)} --> {ts(b)}\n{x}\n\n' for k, (a, b, x) in enumerate(cues)))


def gen():
    if os.path.exists(os.path.join(S, 'done')):
        return
    # the README's workflow: encode to MP4 (the muxer's own timestamps), extract the .h264 from it (a raw stream muxed with
    # -r 30 gets guessed, irregular B-frame times: first try of this pass, discarded)
    v = os.path.join(S, 'v.h264'); vm = os.path.join(S, 'v.mp4')
    sh([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30', '-frames:v', '300', '-c:v', 'libx264',
        '-x264-params', 'keyint=90:scenecut=0', vm])
    sh([FF, '-v', 'error', '-y', '-i', vm, '-map', '0:v:0', '-c', 'copy', '-bsf:v', 'h264_mp4toannexb', '-f', 'h264', v])
    sh([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '10', '-c:a', 'aac', os.path.join(S, 'a.m4a')])
    sh([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000', '-t', '2', '-c:a', 'aac', os.path.join(S, 'a2.m4a')])
    srt(os.path.join(S, 'eng.srt'), [(0.5, 1.2, 'one'), (1.2, 2.0, 'two'), (3.0, 3.5, 'three'), (3.5, 6.0, 'four'),
                                     (7.0, 7.4, 'five'), (8.0, 9.9, 'six'), (9.9, 10.0, 'seven')])
    srt(os.path.join(S, 'fra.srt'), [(0.0, 4.0, 'un'), (4.0, 8.0, 'deux'), (8.0, 10.0, 'trois')])
    open(os.path.join(S, 'chap.txt'), 'w').write(';FFMETADATA1\n' + ''.join(
        f'[CHAPTER]\nTIMEBASE=1/1000\nSTART={a}\nEND={b}\ntitle=c{k}\n' for k, (a, b) in enumerate([(0, 3000), (3000, 7000), (7000, 10000)])))
    sh([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=64x64', '-frames:v', '1', os.path.join(S, 'cover.png')])
    sh([FF, '-v', 'error', '-y', '-f', 'lavfi', '-i', 'mandelbrot=size=160x120:rate=30', '-frames:v', '300', '-c:v', 'libx264', os.path.join(S, 'v2.mp4')])
    base = [FF, '-v', 'error', '-y', '-i', vm, '-i', os.path.join(S, 'a.m4a')]
    sh(base + ['-i', os.path.join(S, 'eng.srt'), '-i', os.path.join(S, 'fra.srt'), '-map', '0', '-map', '1', '-map', '2', '-map', '3',
               '-c:v', 'copy', '-c:a', 'copy', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=fra',
               os.path.join(S, 's1.mp4')])
    sh([FF, '-v', 'error', '-y', '-i', os.path.join(S, 's1.mp4'), '-i', os.path.join(S, 'chap.txt'), '-map', '0', '-map_metadata', '1',
        '-map_chapters', '1', '-c', 'copy', os.path.join(S, 's2.mp4')])
    sh(base + ['-i', os.path.join(S, 'cover.png'), '-map', '0', '-map', '1', '-map', '2', '-c:v:0', 'copy', '-c:a', 'copy',
               '-c:v:1', 'png', '-disposition:v:1', 'attached_pic', os.path.join(S, 's3.mp4')])
    sh([FF, '-v', 'error', '-y', '-i', vm, '-i', os.path.join(S, 'a2.m4a'), '-map', '0', '-map', '1', '-c', 'copy', os.path.join(S, 's4.mp4')])
    sh(base + ['-i', os.path.join(S, 'v2.mp4'), '-map', '0', '-map', '1', '-map', '2:v', '-c', 'copy', os.path.join(S, 's5.mp4')])
    open(os.path.join(S, 'done'), 'w').write('ok')


def video_times(path):
    out = sh([V.FP, '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', path])
    return [float(x.split(',')[0]) for x in out.split()]


def cues(path):
    res = {}
    with av.open(path) as c0:
        idx = [s.index for s in c0.streams if s.type == 'subtitle']
    for k, i in enumerate(idx):  # one open per stream: a second demux of an exhausted container yields nothing
        with av.open(path) as c:
            s = c.streams[i]
            tb = Fraction(s.time_base.numerator, s.time_base.denominator)
            res[f"#{k}"] = [(float(p.pts * tb), float((p.pts + p.duration) * tb), bytes(p))
                            for p in c.demux(s) if p.pts is not None and p.size > 2 and p.duration]
    return res


def ff_srt(path, k):
    p = subprocess.run([FF, '-v', 'error', '-i', path, '-map', f'0:s:{k}', '-f', 'srt', '-'], capture_output=True, text=True)
    return p.stdout


def streams(path):
    with av.open(path) as c:
        return [(s.index, s.type, s.codec_context.name if s.codec_context else None, s.metadata.get('language'), bool(s.disposition & 1024))
                for s in c.streams], len(c.chapters())


def run_case(fo, name, mp4, h264, N, flags=()):
    tag = f'{name}_{N}' + ''.join(f.replace('-', '_') for f in flags)
    cut = os.path.join(WD, f'{name}_{N}.h264')
    if not os.path.exists(cut + '.aus.json'):
        p = subprocess.run([V.PY, os.path.join(V.SPIKE, 'pcmcut.py'), h264, str(N), cut], capture_output=True, text=True)
        if p.returncode not in (0, 4):
            row = dict(case=tag, src=name, N=N, flags=list(flags), status='pcmcut-refused', err=p.stderr.strip()[-200:])
            fo.write(json.dumps(row) + '\n'); print(row, flush=True); return
    out = os.path.join(WD, tag + '.mp4')
    if os.path.exists(out):
        os.remove(out)
    p = subprocess.run([V.PY, os.path.join(V.SPIKE, 'mux.py'), cut, mp4, out] + list(flags), capture_output=True, text=True)
    warns = [l for l in p.stderr.splitlines() if l.startswith('WARNING')]
    try:
        summ = json.loads(p.stdout.strip().splitlines()[-1])
    except Exception:
        summ = None
    row = dict(case=tag, src=name, N=N, flags=list(flags), mux_rc=p.returncode, warnings=warns, written=os.path.exists(out),
               refused=[l for l in p.stderr.splitlines() if l.startswith('REFUSED')],
               dropped=summ and summ.get('dropped_streams'), not_carried=summ and summ.get('not_carried'),
               subtitles=summ and summ.get('subtitles'), tool_sha256=dict(pcmcut=V._sha(os.path.join(V.SPIKE, 'pcmcut.py')),
                                                                        mux=V._sha(os.path.join(V.SPIKE, 'mux.py')), ffmpeg=os.environ.get('FFMPEG')))
    sst, sch = streams(mp4)
    row['src_streams'], row['src_chapters'] = sst, sch
    if row['written']:
        cst, cch = streams(out)
        row['cut_streams'], row['cut_chapters'] = cst, cch
        # stream accounting: every source stream is in the cut (type, codec, language, attached-pic flag) or named
        have = [(t, c, l, a) for _, t, c, l, a in cst]
        acct = []
        for i, t, c, l, a in sst:
            if i == 0:
                continue
            carried = any((t, c, a) == (h[0], h[1], h[3]) for h in have) and not (t == 'video' and i > 0)
            named = any(f'stream {i} ' in w for w in warns) and any(d.get('stream') == i for d in (row['dropped'] or []))
            acct.append(dict(stream=i, type=t, codec=c, carried=carried, named=named, ok=carried or named))
        if sch:
            acct.append(dict(stream='chapters', carried=cch == sch, named=any('chapter' in w for w in warns) and
                             any(d.get('type') == 'chapters' for d in (row['dropped'] or [])), ok=None))
            acct[-1]['ok'] = acct[-1]['carried'] or acct[-1]['named']
        row['accounting'] = acct
        sl = [(t, l) for _, t, _, l, _ in sst if t in ('audio', 'subtitle')]; cl = [(t, l) for _, t, _, l, _ in cst if t in ('audio', 'subtitle')]
        row['languages'] = dict(src=sl, cut=cl, kept=sl == cl)
        row['accounting_ok'] = all(a['ok'] for a in acct)
        # cue times
        vt = video_times(mp4); tN = vt[N]
        sc, cc = cues(mp4), cues(out)
        row['cues'] = {}
        for lang, lst in sc.items():
            exp = [(round((max(a, tN) - tN) * 1000), round((b - tN) * 1000), x) for a, b, x in lst if b > tN + 1e-9]
            got = [(round(a * 1000), round(b * 1000), x) for a, b, x in cc.get(lang, [])]
            ok = len(exp) == len(got) and all(abs(e[0] - g[0]) <= 1 and abs(e[1] - g[1]) <= 1 and e[2] == g[2] for e, g in zip(exp, got))
            row['cues'][lang] = dict(expected=[(a, b) for a, b, _ in exp], got=[(a, b) for a, b, _ in got], ok=ok,
                                     bytes_equal=[e[2] == g[2] for e, g in zip(exp, got)])
        # ffmpeg's subtitle decoder: SRT of the cut vs the expected cues (text and times)
        row['ffmpeg_srt'] = {}
        for k, lang in enumerate(cc):
            txt = ff_srt(out, k)
            blocks = [b.split('\n') for b in txt.strip().split('\n\n') if b.strip()]
            parsed = []
            for b in blocks:
                a_, b_ = b[1].split(' --> ')
                f = lambda s: (int(s[0:2]) * 3600 + int(s[3:5]) * 60 + int(s[6:8])) * 1000 + int(s[9:12])
                parsed.append((f(a_), f(b_), '\n'.join(b[2:])))
            exp = row['cues'].get(lang, {}).get('expected', [])
            src_text = [x.decode('utf-8', 'replace')[2:] for a, b, x in sc.get(lang, []) if b > tN + 1e-9]
            row['ffmpeg_srt'][lang] = dict(n=len(parsed), times_ok=len(parsed) == len(exp) and all(abs(p[0] - e[0]) <= 1 and abs(p[1] - e[1]) <= 1 for p, e in zip(parsed, exp)),
                                           text_ok=[p[2] for p in parsed] == src_text)
    fo.write(json.dumps(row) + '\n'); fo.flush()
    print(tag, 'rc', row['mux_rc'], 'written', row['written'], 'acct', row.get('accounting_ok'),
          {k: v['ok'] for k, v in (row.get('cues') or {}).items()}, {k: (v['times_ok'], v['text_ok']) for k, v in (row.get('ffmpeg_srt') or {}).items()},
          [w[:90] for w in warns], row['refused'][:1], flush=True)


if __name__ == '__main__':
    gen()
    h = os.path.join(S, 'v.h264')
    with open(os.path.join(D, 'results-subs-v6.jsonl'), 'w') as fo:
        b03 = (os.path.join(D, 'src-audio-v5', 'b03_subtitle.mp4'), os.path.join(D, 'src-audio-v5', 'b03_subtitle.h264'))
        for N in (1, 14, 29, 30, 31, 59, 60, 61, 75, 120, 164, 165):
            run_case(fo, 'b03', *b03, N)
        run_case(fo, 'b03', *b03, 30, ('--refuse-dropped-streams',))
        s1 = (os.path.join(S, 's1.mp4'), h)
        for N in (1, 15, 35, 36, 60, 89, 90, 91, 105, 150, 210, 240, 296, 297, 299):
            run_case(fo, 's1', *s1, N)
        run_case(fo, 's1', *s1, 105, ('--refuse-dropped-streams',))
        run_case(fo, 's1', *s1, 105, ('--no-audio',))
        run_case(fo, 's1', *s1, 105, ('--no-audio', '--refuse-dropped-streams'))
        for nm in ('s2', 's3', 's4', 's5'):
            for fl in ((), ('--refuse-dropped-streams',)):
                run_case(fo, nm, os.path.join(S, nm + '.mp4'), h, 150, fl)
        b04 = (os.path.join(D, 'src-audio-v5', 'b04_timecode.mov'), os.path.join(D, 'src-audio-v5', 'b04_timecode.h264'))
        run_case(fo, 'b04', *b04, 30, ('--refuse-dropped-streams',))
        gp = (os.path.join(D, 'dl', 'fate2', 'mov_fake-gp-media-with-real-gpmf.mp4'), os.path.join(D, 'src', 'r_fake_gp_media_with_real_gpmf.h264'))
        run_case(fo, 'gpmf', *gp, 60, ('--refuse-dropped-streams',))
