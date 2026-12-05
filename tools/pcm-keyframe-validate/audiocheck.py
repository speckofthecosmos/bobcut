"""audiocheck.py CUT.mp4 SOURCE.mp4 N [--json OUT] : audio baseline check for a pcmcut + mux.py cut at display frame N.

Uses ffprobe packet timestamps only (mov demuxer with its default edit-list handling, so times are presentation times;
packets flagged D = discarded by an edit list are ignored for the video display order) and MD5 hashes of packet data.

Reports, per audio stream of the source:
  present        : the cut has an audio stream of the same codec at the same index order
  copied         : the cut's audio packets are byte-identical to source packets (matched by data hash, in order)
  offset_s       : A/V offset error at the cut, from every hash-matched packet k:
                   (cut_audio_pts_k - cut_video_t0) - (src_audio_pts_k - src_video_tN), in exact rational seconds;
                   0 means the source's A/V relation is kept. The worst |error| over all matched packets is reported.
  start_s        : first presented audio time in the cut minus first presented video time (cut_video_t0)
  start_expected : max(src_audio_start - tN, 0) - what the source shows at tN
  duration_s / duration_expected_s : cut audio end - cut_video_t0  vs  src audio end - tN
Tolerance: one audio sample (1 / sample_rate, e.g. 20.8 us at 48 kHz) for offset, start and duration. mux.py's own
contract is sample-exact; one sample of slack absorbs rounding of tN (video time base) into the audio time base.
Status: PASS / FAIL:<reasons> / AUDIO-MISSING / NO-SOURCE-AUDIO. Exit code 0 for PASS or NO-SOURCE-AUDIO, 1 otherwise."""
import json, subprocess, sys
from fractions import Fraction

import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
FP = ROOT + '/lossless-cut/ffmpeg/darwin-arm64/ffprobe'


def probe(path):
    p = subprocess.run([FP, '-v', 'error', '-show_streams', '-show_packets', '-show_data_hash', 'MD5', '-of', 'json', path],
                       capture_output=True, text=True, timeout=120)
    j = json.loads(p.stdout or '{}')
    streams = {s['index']: s for s in j.get('streams', [])}
    pk = {}
    for q in j.get('packets', []):
        s = streams[q['stream_index']]
        tb = Fraction(s['time_base'])
        if q.get('pts') is None:
            continue
        pk.setdefault(q['stream_index'], []).append(dict(pts=int(q['pts']) * tb, dur=int(q.get('duration') or 0) * tb,
                                                          hash=q.get('data_hash'), discard='D' in q.get('flags', '')))
    return streams, pk


def check(cut, src, N):
    cs, cp = probe(cut)
    ss, sp = probe(src)
    sv = next(i for i, s in ss.items() if s['codec_type'] == 'video')
    cv = next(i for i, s in cs.items() if s['codec_type'] == 'video')
    s_disp = sorted(p['pts'] for p in sp[sv] if not p['discard'])
    c_disp = sorted(p['pts'] for p in cp[cv] if not p['discard'])
    tN, t0 = s_disp[N], c_disp[0]
    out = dict(cut=cut, src=src, N=N, src_video_tN=float(tN), cut_video_t0=float(t0), streams=[])
    s_audio = [i for i, s in ss.items() if s['codec_type'] == 'audio']
    c_audio = [i for i, s in cs.items() if s['codec_type'] == 'audio']
    if not s_audio:
        out['status'] = 'NO-SOURCE-AUDIO'; return out
    reasons = []
    for k, si in enumerate(s_audio):
        st = ss[si]
        rate = int(st.get('sample_rate') or 48000)
        tol = Fraction(1, rate)
        a = dict(src_stream=si, codec=st.get('codec_name'), sample_rate=rate, tolerance_s=float(tol))
        spk = [p for p in sp.get(si, [])]
        s_pres = [p for p in spk if not p['discard']]
        s_start = min(p['pts'] for p in s_pres) if s_pres else None
        s_end = max(p['pts'] + p['dur'] for p in spk) if spk else None
        if k >= len(c_audio) or cs[c_audio[k]].get('codec_name') != st.get('codec_name'):
            a['present'] = False; out['streams'].append(a); reasons.append(f'audio stream {k} missing'); continue
        ci = c_audio[k]
        cpk = cp.get(ci, [])
        a['present'] = True
        a['cut_packets'] = len(cpk)
        # hash match, in order (a copied stream is a contiguous run of the source's packets)
        idx = {}
        for j, p in enumerate(spk):
            idx.setdefault(p['hash'], []).append(j)
        pairs, last = [], -1
        for p in cpk:
            js = [j for j in idx.get(p['hash'], []) if j > last]
            if js:
                last = js[0]; pairs.append((p, spk[last]))
        a['copied_packets'] = len(pairs)
        a['copied'] = len(pairs) == len(cpk) and len(cpk) > 0
        # v6 pass (2026-11-22, review finding 2): copied=False used to add no failure reason. The one non-copied packet
        # mux.py writes by design is the tail guard: a second copy of the source's LAST packet appended after the end of
        # the audio (outside the edit), which in-order hash matching cannot pair. Any other unmatched packet now fails.
        # STRICTER.
        matched = {id(c) for c, _ in pairs}
        un = [j for j, p in enumerate(cpk) if id(p) not in matched]
        a['uncopied_packets'] = len(un)
        a['tail_guard_copy'] = un == [len(cpk) - 1] and bool(spk) and cpk[-1]['hash'] == spk[-1]['hash']
        if un and pairs and not a['tail_guard_copy']:
            reasons.append(f'stream {k}: {len(un)} cut packet(s) not copied from the source (first at cut packet {un[0]})')
        if pairs:
            errs = [(c['pts'] - t0) - (s['pts'] - tN) for c, s in pairs]
            worst = max(errs, key=abs)
            a['offset_s'] = float(worst)
            a['offset_ok'] = abs(worst) <= tol
            if not a['offset_ok']:
                reasons.append(f'stream {k} A/V offset {float(worst) * 1000:.3f} ms')
        else:
            a['offset_s'] = None; a['offset_ok'] = None
            reasons.append(f'stream {k} packets not stream-copied (no hash match): offset not measurable')
        c_pres = [p for p in cpk if not p['discard']]
        c_start = min(p['pts'] for p in c_pres) if c_pres else None
        exp_start = max(s_start - tN, 0) if s_start is not None else None
        a['start_s'] = float(c_start - t0) if c_start is not None else None
        a['start_expected_s'] = float(exp_start) if exp_start is not None else None
        # the mov demuxer applies the audio edit list by discarding whole packets and trimming the first presented one
        # through skip samples, which ffprobe's packet pts do not show: allow one packet duration before t0 here
        pk_dur = max((p['dur'] for p in cpk), default=Fraction(0))
        a['start_ok'] = c_start is not None and exp_start is not None and -pk_dur - tol <= (c_start - t0) - exp_start <= tol
        if not a['start_ok']:
            reasons.append(f'stream {k} audio starts at {a["start_s"]} s, expected {a["start_expected_s"]} s')
        c_end = max(p['pts'] + p['dur'] for p in cpk) if cpk else None
        a['duration_s'] = float(c_end - t0) if c_end is not None else None
        a['duration_expected_s'] = float(s_end - tN) if s_end is not None else None
        a['duration_ok'] = c_end is not None and abs((c_end - t0) - (s_end - tN)) <= tol
        if not a['duration_ok']:
            reasons.append(f'stream {k} audio duration {a["duration_s"]} s, expected {a["duration_expected_s"]} s')
        out['streams'].append(a)
    if any(not a.get('present') for a in out['streams']):
        out['status'] = 'AUDIO-MISSING'
    else:
        out['status'] = 'PASS' if not reasons else 'FAIL:' + '; '.join(reasons)
    out['reasons'] = reasons
    return out


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    r = check(args[0], args[1], int(args[2]))
    if '--json' in sys.argv:
        json.dump(r, open(sys.argv[sys.argv.index('--json') + 1], 'w'), indent=1)
    print(json.dumps(r, indent=1))
    sys.exit(0 if r['status'] in ('PASS', 'NO-SOURCE-AUDIO') else 1)
