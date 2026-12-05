"""Independent validation harness for ../pcm-keyframe-spike/pcmcut.py (shares no code with its verify.py).

Per (source, N):
  raw   : pcmcut -> cut.h264; ffmpeg software decode (-err_detect explode) of source and cut, framemd5 in the
          decoder's native pixel format; tail of cut == source[N:] (count, order, content); stderr must be empty;
          leading extra frames must equal the tool's own "hidden" count.
  bytes : own Annex B parser; every source slice from the first kept picture on must appear in the cut, in order,
          with identical RBSP apart from bits inside frame_num / pic_order_cnt_lsb; lists dropped non-VCL NAL types.
  mp4   : author's mux.py; ffmpeg sw, ffmpeg VideoToolbox (hw frames, forced), AVFoundation AVAssetReader (own Swift):
          frame hashes vs that decoder's decode of source.mp4 [N:], timestamps (cut t_k == src t_{N+k} - src t_N),
          first frame at t=0; AVAssetImageGenerator at 0 and mid (zero tolerance) vs source at t_N / t_N+mid;
          ffmpeg -ss mid seek; durations (ffprobe format + AVF).
usage: validate.py [--all-n NAME ...] [--jobs J] [--only SUBSTR ...] [--no-mp4] [--out results.json]
"""
import hashlib, json, os, re, subprocess, sys, time
from fractions import Fraction
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import h264p

D = os.path.dirname(os.path.abspath(__file__))
# Tool under test: PCM_TOOL_DIR (a directory holding pcmcut.py, mux.py, third_party/) pins the version; the default is
# the author's live directory. The Python interpreter (bitstring + PyAV) stays the spike's venv unless PCM_PY is set.
SPIKE = os.path.abspath(os.environ.get('PCM_TOOL_DIR') or os.path.join(D, '..', 'pcm-keyframe-spike'))
PY = os.environ.get('PCM_PY') or os.path.join(D, '..', 'pcm-keyframe-spike', '.venv/bin/python')


def _sha(p):
    try:
        return hashlib.sha256(open(p, 'rb').read()).hexdigest()
    except OSError:
        return None


TOOL = {'dir': SPIKE, 'pcmcut_sha256': _sha(os.path.join(SPIKE, 'pcmcut.py')), 'mux_sha256': _sha(os.path.join(SPIKE, 'mux.py'))}
import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
FF = ROOT + '/lossless-cut/ffmpeg/darwin-arm64/ffmpeg'
FP = ROOT + '/lossless-cut/ffmpeg/darwin-arm64/ffprobe'
# v6 pass (2026-11-22): pcmcut v6 runs $FFMPEG, else `ffmpeg` on PATH (here Homebrew's 9.0.2, a different build from the
# 9.0.2-1 every earlier pass used through v5's hard-coded fallback). Pin it for every tool run started by any script that
# imports this module; refuse a different FFMPEG instead of running with it.
if os.environ.get('FFMPEG') not in (None, '', FF):
    raise SystemExit(f'FFMPEG={os.environ["FFMPEG"]} is not the pinned {FF}')
os.environ['FFMPEG'] = FF
AVF = os.path.join(D, 'avf')
SRC = os.path.join(D, 'src')
CACHE = os.path.join(D, 'work')  # per-source decode caches (orig.json); independent of the tool version
WORK = os.path.abspath(os.environ.get('PCM_WORK') or CACHE)  # where cut outputs go


def run(cmd, timeout=45):
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timeout)  # SIGKILL on timeout (a hung ffmpeg ignores SIGTERM)
    except subprocess.TimeoutExpired as e:
        return -999, (e.stdout or b'').decode('utf-8', 'replace'), f'TIMEOUT after {timeout}s (process killed)'
    return p.returncode, p.stdout.decode('utf-8', 'replace'), p.stderr.decode('utf-8', 'replace')


def framemd5(path, hw=False, mp4=False, ss=None, nframes=None, timeout=45, pre=(), demux_tb=False):
    """-> dict(hashes, pts (seconds, mp4 only), tb, stderr, rc)
    demux_tb: '-enc_time_base demux' -- the frame times are printed in the demuxer's (container's) time base, exactly,
    instead of a time base ffmpeg guesses from the frame rate. Added 2026-11-22 for v4 (decode-time spacing makes the
    guessed time base irregular, e.g. 1973/58240). Hashes are unaffected (they hash the decoded pixels)."""
    cmd = [FF, '-hide_banner', '-nostdin', '-v', 'warning', '-err_detect', 'explode'] + list(pre)
    if hw:
        cmd += ['-hwaccel', 'videotoolbox', '-hwaccel_output_format', 'videotoolbox_vld']
    if mp4:
        cmd += ['-copyts']
    if ss is not None:
        cmd += ['-ss', f'{ss:.6f}']
    cmd += ['-i', path, '-map', '0:v:0', '-fps_mode', 'passthrough']
    if hw:
        cmd += ['-vf', 'hwdownload,format=nv12']
    if nframes:
        cmd += ['-frames:v', str(nframes)]
    if demux_tb:
        cmd += ['-enc_time_base', 'demux']
    cmd += ['-f', 'framemd5', '-']
    rc, out, err = run(cmd, timeout)
    tb, hashes, pts, tbs = None, [], [], None
    for line in out.splitlines():
        m = re.match(r'#tb 0: (\d+)/(\d+)', line)
        if m:
            tb = Fraction(int(m[1]), int(m[2])); tbs = f'{m[1]}/{m[2]}'
        if line.startswith('#') or not line.strip():
            continue
        f = [x.strip() for x in line.split(',')]
        hashes.append(f[5]); pts.append(round(float(int(f[2]) * tb), 6) if tb else None)
    return dict(hashes=hashes, pts=pts, tb=tbs, stderr=err.strip(), rc=rc)


def avf_frames(path):
    rc, out, err = run([AVF, 'frames', path])
    lines = out.splitlines()
    dur = float(lines[0].split()[1]) if lines and lines[0].startswith('duration') else None
    fr = [l.split() for l in lines[1:]]
    return dict(duration=dur, pts=[float(a) for a, _ in fr], hashes=[b for _, b in fr], stderr=err.strip(), rc=rc)


def avf_gen(path, times):
    rc, out, err = run([AVF, 'gen', path] + [f'{t:.6f}' for t in times])
    return [l.split()[1:] for l in out.splitlines()], err.strip()


def ffprobe_dur(path):
    rc, out, err = run([FP, '-v', 'error', '-show_entries', 'format=duration:stream=duration,start_time,nb_frames',
                        '-select_streams', 'v:0', '-of', 'json', path])
    try:
        j = json.loads(out); return dict(format_dur=float(j['format']['duration']), stream=j['streams'][0])
    except Exception:
        return dict(error=err[-200:])


# ---------------- per-source cache ----------------
def source_info(name):
    cache = os.path.join(CACHE, name, 'orig.json')
    if os.path.exists(cache):
        info = json.load(open(cache))
        changed = False
        if 'raw_strict' not in info:  # added 2026-11-22 (r_reference_b_reorder): cache it next to the old fields
            info['raw_strict'] = framemd5(os.path.join(SRC, name + '.h264'), pre=['-strict', '1']); changed = True
        mp4 = os.path.join(SRC, name + '.mp4')
        if os.path.exists(mp4) and 'mp4_sw_dtb' not in info:  # added 2026-11-22 (v4): exact container-time-base frame times
            info['mp4_sw_dtb'] = framemd5(mp4, mp4=True, demux_tb=True)
            info['mp4_vt_dtb'] = framemd5(mp4, hw=True, mp4=True, demux_tb=True); changed = True
        if changed:
            tmp = cache + f'.{os.getpid()}'
            json.dump(info, open(tmp, 'w')); os.replace(tmp, cache)
        return info
    os.makedirs(os.path.join(CACHE, name), exist_ok=True)
    h264, mp4 = os.path.join(SRC, name + '.h264'), os.path.join(SRC, name + '.mp4')
    info = {'name': name}
    data = open(h264, 'rb').read()
    try:
        nals, pics, sps, _, _ = h264p.parse_stream(data)
        h264p.display_order(pics, sps)
        info['sps'] = {k: sps[k] for k in ('profile_idc', 'level_idc', 'poc_type', 'max_refs', 'frame_mbs_only', 'wmb', 'hmap', 'chroma_format_idc', 'bit_depth')}
        info['pics'] = [{'disp': p['disp'], 'idr': p['h']['nal_type'] == 5, 'ref': p['h']['nal_ref_idc'],
                         'types': sorted(p['types']), 'slices': len(p['nals'])} for p in pics]
        info['nal_types'] = sorted({e['type'] for e in nals})
    except Exception as e:
        info['parse_error'] = repr(e)
    m = re.search(rb'x264 - core \d+[^\x00]{0,40}', data)
    info['encoder_sei'] = m[0].decode('latin1')[:40] if m else None
    info['raw'] = framemd5(h264)
    # Reference for the raw check: '-strict 1' makes ffmpeg size its reorder buffer from the level when the SPS has no
    # bitstream_restriction, instead of growing it mid-stream and dropping a frame ("Increasing reorder buffer").
    info['raw_strict'] = framemd5(h264, pre=['-strict', '1'])
    if os.path.exists(mp4):
        info['mp4_sw'] = framemd5(mp4, mp4=True)
        info['mp4_vt'] = framemd5(mp4, hw=True, mp4=True)
        info['mp4_avf'] = avf_frames(mp4)
        info['mp4_probe'] = ffprobe_dur(mp4)
        info['mp4_sw_dtb'] = framemd5(mp4, mp4=True, demux_tb=True)
        info['mp4_vt_dtb'] = framemd5(mp4, hw=True, mp4=True, demux_tb=True)
    json.dump(info, open(cache, 'w'))
    return info


def pick_ns(info, every=False):
    T = len(info['raw']['hashes'])
    if every:
        return list(range(T))
    pics = info.get('pics') or []
    bydisp = {p['disp']: p for p in pics if p.get('disp') is not None}
    keys = sorted(d for d, p in bydisp.items() if p['types'] == [2])
    ns = set()
    for i, k in enumerate(keys[:3]):
        nxt = keys[i + 1] if i + 1 < len(keys) else T
        ns |= {k + 1, (k + nxt) // 2, nxt - 1}
        if k:
            ns.add(k)
    ns.add(T - 1)
    for want in (lambda p: 1 in p['types'] and not p['ref'], lambda p: 1 in p['types'] and p['ref'],
                 lambda p: 0 in p['types'] and p['ref'], lambda p: 0 in p['types'] and not p['ref']):
        for d in sorted(bydisp):
            if d > 2 and want(bydisp[d]):
                ns.add(d); break
    return sorted(n for n in ns if 0 < n < T)


# ---------------- byte check ----------------
# r_intra_refresh starts with a 92-byte type-1 NAL fragment that h264p counts as picture 0 and ffmpeg's trace (pcmcut)
# does not: the tool's decode indices are one lower there (pass 3, 2026-11-22; same table in bytecheck2.py)
PIC_OFFSET = {'r_intra_refresh': 1}


def byte_check(src_h264, cut_h264, first_kept_decode):
    first_kept_decode += PIC_OFFSET.get(os.path.basename(src_h264)[:-5], 0)
    s_nals, s_pics, _, _, _ = h264p.parse_stream(open(src_h264, 'rb').read())
    c_nals, c_pics, _, _, _ = h264p.parse_stream(open(cut_h264, 'rb').read())
    if first_kept_decode >= len(s_pics):
        kept_src = []
        dropped = []
    else:
        start = s_pics[first_kept_decode]['first_nal']
        # include non-VCL NALs between previous picture's last slice and this one
        prev_end = s_pics[first_kept_decode - 1]['nals'][-1] + 1 if first_kept_decode else 0
        tail = s_nals[prev_end:]
        kept_src = [e for e in tail if e['type'] in (1, 5)]
        dropped = sorted({e['type'] for e in tail if e['type'] not in (1, 5, 7, 8)})
    c_vcl = [e for e in c_nals if e['type'] in (1, 5)]
    res = {'kept_slices_src': len(kept_src), 'cut_vcl': len(c_vcl), 'dropped_nonvcl_types_after_cut': dropped}
    if len(c_vcl) < len(kept_src):
        res['ok'] = False; res['why'] = 'cut has fewer slices than source tail'; return res
    pairs = list(zip(kept_src, c_vcl[len(c_vcl) - len(kept_src):]))
    bad = []
    fields_changed = set()
    for k, (a, b) in enumerate(pairs):
        ra, rb = a['rbsp'], b['rbsp']
        if len(ra) != len(rb):
            bad.append((k, 'rbsp length differs', len(ra), len(rb))); continue
        if ra == rb:
            continue
        allowed = set(range(a['h']['fn_pos'], a['h']['fn_pos'] + a['h']['fn_len']))
        if 'lsb_pos' in a['h']:
            allowed |= set(range(a['h']['lsb_pos'], a['h']['lsb_pos'] + a['h']['lsb_len']))
        for i, (x, y) in enumerate(zip(ra, rb)):
            if x != y:
                for bit in range(8):
                    if (x ^ y) >> (7 - bit) & 1:
                        pos = i * 8 + bit
                        if pos not in allowed:
                            bad.append((k, 'bit outside frame_num/poc_lsb', pos)); break
                        fields_changed.add('frame_num' if pos < a['h']['fn_pos'] + a['h']['fn_len'] and pos >= a['h']['fn_pos'] else 'poc_lsb')
            if bad and bad[-1][0] == k:
                break
    synth = c_vcl[:len(c_vcl) - len(kept_src)]
    res.update(ok=not bad, bad=bad[:5], fields_changed=sorted(fields_changed), synthesized_slices=len(synth),
               synthesized_slice_types=sorted({e['h']['slice_type'] for e in synth}),
               synthesized_bytes=sum(len(e['nal']) + 4 for e in synth),
               max_synth_nal_bytes=max((len(e['nal']) for e in synth), default=0))
    return res


# ---------------- one case ----------------
def case(name, N, do_mp4=True):
    info = source_info(name)
    src_h264, src_mp4 = os.path.join(SRC, name + '.h264'), os.path.join(SRC, name + '.mp4')
    os.makedirs(os.path.join(WORK, name), exist_ok=True)
    out = os.path.join(WORK, name, f'cut_{N}.h264')
    row = {'src': name, 'N': N}
    t0 = time.time()
    rc, so, se = run([PY, os.path.join(SPIKE, 'pcmcut.py'), src_h264, str(N), out])
    row['cut_seconds'] = round(time.time() - t0, 2)
    # v5 (2026-11-22): pcmcut exits 4 when the timing SEI it wrote does not conform to Annex C in its own model; the
    # output is still written. That is 'produced, with a stated HRD violation': its own status (HRD-VIOLATION), checked
    # like any produced cut, never counted as a refusal and never as a plain PASS. Exit 4 without the files or without a
    # WARNING line on stderr is a tool error.
    row['tool_warnings'] = [l for l in se.splitlines() if l.startswith('WARNING')][:5]
    if rc == 4:
        row['hrd_exit4'] = True
        if not (os.path.exists(out) and os.path.exists(out + '.aus.json') and row['tool_warnings']):
            row['status'] = 'tool-error'; row['refusal'] = 'exit 4 without output files or WARNING: ' + se.strip()[-200:]; return row
    elif rc:
        row['status'] = 'refused'
        row['refusal'] = (se.strip().splitlines() or ['?'])[-1][:300]
        return row
    try:
        summ = json.loads(so)
    except Exception:
        row['status'] = 'tool-error'; row['refusal'] = so[-300:]; return row
    row['tool'] = {k: summ[k] for k in ('cut_decode', 'first_kept_decode', 'synthesized', 'hidden', 'leading_pictures', 'pcm_bytes', 'synthesized_types')}
    # raw reference: ffmpeg's default decode, unless it yields fewer frames than the stream has frame pictures and the
    # '-strict 1' decode yields exactly that many (r_reference_b_reorder). '-strict 1' is NOT used generally: on
    # r_sps_reorder_transition it outputs 31 of 60 frames (strictref.json).
    npics = len(info.get('pics') or []) if (info.get('sps') or {}).get('frame_mbs_only') else 0
    st = info.get('raw_strict') or {}
    use_strict = bool(npics) and len(info['raw']['hashes']) != npics and len(st.get('hashes') or []) == npics
    ref = st if use_strict else info['raw']
    exp = ref['hashes'][N:]
    got = framemd5(out)  # the cut is decoded WITHOUT -strict: it must carry its own reorder information
    extra = len(got['hashes']) - len(exp)
    raw_ok = (got['hashes'][max(extra, 0):] == exp and extra >= 0)
    row['raw'] = dict(ok=raw_ok, frames_src=len(ref['hashes']), frames_src_default=len(info['raw']['hashes']), frames_cut=len(got['hashes']),
                      extra_leading=extra, hidden_matches_tool=(extra == summ['hidden']),
                      stderr=got['stderr'][:300], src_stderr=info['raw']['stderr'][:200], rc=got['rc'],
                      ref='strict' if ref is not info['raw'] else 'default',
                      src_default_differs=info['raw']['hashes'] != ref['hashes'],
                      src_pictures=(len(info.get('pics') or []) or None) if (info.get('sps') or {}).get('frame_mbs_only') else None)
    if not raw_ok:
        tail = got['hashes'][max(extra, 0):]
        row['raw']['first_diff'] = next((N + i for i, (a, b) in enumerate(zip(tail, exp)) if a != b), None)
        row['raw']['n_diff'] = sum(a != b for a, b in zip(tail, exp)) + abs(len(tail) - len(exp))
    try:
        row['bytes'] = byte_check(src_h264, out, summ['first_kept_decode'])
    except Exception as e:
        row['bytes'] = {'ok': False, 'why': 'parse error ' + repr(e)[:200]}
    if do_mp4 and os.path.exists(src_mp4):
        mp4 = out.replace('.h264', '.mp4')
        rc, so, se = run([PY, os.path.join(SPIKE, 'mux.py'), out, src_mp4, mp4])
        row['mux_warnings'] = [l for l in se.splitlines() if l.startswith('WARNING')][:5]
        if rc:
            row['mux_error'] = se.strip()[-300:]
        else:
            row['mp4'] = mp4_checks(info, mp4, N)
    row['status'] = classify(row)
    return row


def cmp_dec(src, cut, N, fps_tol=0.0011, src_ts=None):
    """src_ts: the source decode whose frame times are the timestamp reference (default: src itself)."""
    exp_h = src['hashes'][N:]
    r = dict(frames_exp=len(exp_h), frames_got=len(cut['hashes']), hashes_ok=cut['hashes'] == exp_h,
             stderr=cut['stderr'][:300], src_stderr=src['stderr'][:150])
    if not r['hashes_ok']:
        r['first_diff'] = next((N + i for i, (a, b) in enumerate(zip(cut['hashes'], exp_h)) if a != b), None)
        r['n_diff'] = sum(a != b for a, b in zip(cut['hashes'], exp_h)) + abs(len(cut['hashes']) - len(exp_h))
    tsrc = src_ts if src_ts is not None else src
    if tsrc.get('pts') and cut.get('pts') and len(tsrc['pts']) > N and None not in cut['pts']:
        t0 = tsrc['pts'][N]
        exp_t = [round(t - t0, 6) for t in tsrc['pts'][N:]]
        r['ts_tb'] = [tsrc.get('tb'), cut.get('tb')]
        r['first_pts'] = cut['pts'][0] if cut['pts'] else None
        r['ts_ok'] = len(exp_t) == len(cut['pts']) and all(abs(a - b) <= fps_tol for a, b in zip(exp_t, cut['pts']))
        if not r['ts_ok']:
            r['ts_first_bad'] = next(((k, cut['pts'][k], exp_t[k]) for k in range(min(len(exp_t), len(cut['pts']))) if abs(exp_t[k] - cut['pts'][k]) > fps_tol), None)
    return r


def mp4_checks(info, mp4, N):
    m = {}
    # frame hashes vs the cached source decode; frame times read in the container's time base on both sides
    # ('-enc_time_base demux'), tolerance unchanged (1.1 ms). The old reading (ffmpeg's guessed output time base) is
    # kept for sw as 'sw_guessed_tb' for comparison; it does not count.
    sw = framemd5(mp4, mp4=True, demux_tb=True)
    m['sw'] = cmp_dec(info['mp4_sw'], sw, N, src_ts=info['mp4_sw_dtb'])
    m['sw']['src_dtb_hashes_equal_cache'] = info['mp4_sw_dtb']['hashes'] == info['mp4_sw']['hashes']
    old_sw = framemd5(mp4, mp4=True)
    o = cmp_dec(info['mp4_sw'], old_sw, N)
    m['sw_guessed_tb'] = dict(ts_ok=o.get('ts_ok'), ts_first_bad=o.get('ts_first_bad'), tb=old_sw.get('tb'), hashes_ok=o['hashes_ok'])
    vt = framemd5(mp4, hw=True, mp4=True, demux_tb=True)
    m['vt'] = cmp_dec(info['mp4_vt'], vt, N, src_ts=info['mp4_vt_dtb'])
    m['vt']['src_dtb_hashes_equal_cache'] = info['mp4_vt_dtb']['hashes'] == info['mp4_vt']['hashes']
    a = avf_frames(mp4)
    m['avf'] = cmp_dec(info['mp4_avf'], a, N)
    src_avf = info['mp4_avf']
    tN = src_avf['pts'][N] if len(src_avf['pts']) > N else None
    m['avf']['duration'] = a['duration']
    m['avf']['duration_expected'] = round(src_avf['duration'] - tN, 6) if tN is not None and src_avf['duration'] else None
    # what a player shows: image generator at t=0 and at mid, zero tolerance
    if tN is not None:
        mid_k = (len(src_avf['pts']) - N) // 2
        tmid = src_avf['pts'][N + mid_k] - tN
        eps = 0.0002  # stay inside the frame interval (6-decimal times can round to the previous frame)
        g_cut, e1 = avf_gen(mp4, [0.0, tmid + eps])
        g_src, e2 = avf_gen(os.path.join(SRC, info['name'] + '.mp4'), [tN + eps, tN + tmid + eps])
        m['gen'] = dict(start_ok=bool(g_cut and g_src and g_cut[0][1:] and g_cut[0][-1] == g_src[0][-1]),
                        mid_ok=bool(len(g_cut) > 1 and len(g_src) > 1 and g_cut[1][-1] == g_src[1][-1]),
                        cut=g_cut, src=g_src, err=(e1 + e2)[:200])
        # ffmpeg seek to mid
        ts = info['mp4_sw']['pts']
        if len(ts) > N + mid_k:
            t_mid_ff = ts[N + mid_k] - ts[N]
            a1 = framemd5(mp4, mp4=False, ss=t_mid_ff - 0.0001, nframes=1, timeout=30)  # -0.1 ms: 6-decimal times can round past the frame start
            a2 = framemd5(os.path.join(SRC, info['name'] + '.mp4'), mp4=False, ss=ts[N + mid_k] - (ts[0] if ts else 0) - 0.0001, nframes=1, timeout=30)
            m['ff_seek_src_timeout'] = a2['rc'] == -999
            m['ff_seek_mid_ok'] = None if a2['rc'] == -999 else (bool(a1['hashes']) and a1['hashes'] == a2['hashes'])
            m['ff_seek_mid_expected_frame'] = a1['hashes'][:1] == [info['mp4_sw']['hashes'][N + mid_k]]
    pr = ffprobe_dur(mp4)
    m['probe'] = pr
    return m


def classify(row):
    if row['raw']['rc'] == -999:
        return 'FAIL-raw-hang'
    if not row['raw']['ok']:
        return 'FAIL-raw'
    probs = []
    if any(l.startswith('[h264') for l in row['raw']['stderr'].splitlines()):
        probs.append('raw-decoder-warning')
    if any(not l.startswith('[h264') for l in row['raw']['stderr'].splitlines()):
        probs.append('raw-demuxer-msg')
    if not row['raw']['hidden_matches_tool']:
        probs.append('hidden-count')
    sp = row['raw'].get('src_pictures')
    if sp and row['raw']['frames_src'] != sp:
        probs.append('src-decode-count')  # source decode yields fewer frames than coded pictures: index N is ambiguous
    if not row['bytes'].get('ok'):
        probs.append('bytes')
    if 'mux_error' in row:
        probs.append('mux-error')
    m = row.get('mp4')
    if m:
        for k in ('sw', 'vt', 'avf'):
            if not m[k]['hashes_ok']:
                probs.append(f'mp4-{k}')
            if m[k]['stderr']:
                probs.append(f'mp4-{k}-stderr')
            if m[k].get('ts_ok') is False:
                probs.append(f'mp4-{k}-ts')
        if m.get('gen') and not m['gen']['start_ok']:
            probs.append('avf-start')
        if m.get('gen') and not m['gen']['mid_ok']:
            probs.append('avf-mid')
        if m.get('ff_seek_mid_ok') is False:
            probs.append('ff-seek')
    if row.get('hrd_exit4'):
        return 'HRD-VIOLATION' if not probs else 'WARN:hrd-violation,' + ','.join(probs)
    return 'PASS' if not probs else 'WARN:' + ','.join(probs)


def _case(a):
    # checksums read per case (not once at import) so a tool file changed mid-run shows up in the rows
    sha = {'pcmcut': _sha(os.path.join(SPIKE, 'pcmcut.py')), 'mux': _sha(os.path.join(SPIKE, 'mux.py')), 'dir': SPIKE,
           'ffmpeg': os.environ.get('FFMPEG')}
    try:
        r = case(*a)
    except Exception as e:
        import traceback
        r = {'src': a[0], 'N': a[1], 'status': 'harness-error', 'error': traceback.format_exc()[-600:]}
    r['tool_sha256'] = sha
    return r


def main():
    args = sys.argv[1:]
    jobs = int(args[args.index('--jobs') + 1]) if '--jobs' in args else 6
    outp = args[args.index('--out') + 1] if '--out' in args else os.path.join(D, 'results.json')
    only = [a for i, a in enumerate(args) if i and args[i - 1] == '--only']
    every = [a for i, a in enumerate(args) if i and args[i - 1] == '--all-n']
    names = sorted(f[:-5] for f in os.listdir(SRC) if f.endswith('.h264'))
    if only:
        names = [n for n in names if any(o in n for o in only)]
    excl = [a for i, a in enumerate(args) if i and args[i - 1] == '--exclude-prefix']
    if excl:
        names = [n for n in names if not any(n.startswith(e) for e in excl)]
    with ProcessPoolExecutor(jobs) as ex:
        infos = dict(zip(names, ex.map(source_info, names)))
    todo = []
    for n in names:
        for N in pick_ns(infos[n], every=any(e in n for e in every)):
            todo.append((n, N, '--no-mp4' not in args))
    jl = outp + 'l'
    rows = [json.loads(l) for l in open(jl)] if os.path.exists(jl) else []
    done = {(r['src'], r['N']) for r in rows}
    todo = [t for t in todo if (t[0], t[1]) not in done]
    print(f'{len(todo)} cases to run over {len(names)} sources ({len(done)} already done); tool {TOOL}', flush=True)
    with ProcessPoolExecutor(jobs) as ex, open(jl, 'a') as f:
        for r in ex.map(_case, todo):
            rows.append(r); f.write(json.dumps(r) + '\n'); f.flush()
            print(json.dumps({k: r.get(k) for k in ('src', 'N', 'status', 'refusal')}), flush=True)
    shas = {(r.get('tool_sha256') or {}).get('pcmcut') for r in rows} | {(r.get('tool_sha256') or {}).get('mux') for r in rows}
    if None in shas or len(shas) > 2:
        print(f'WARNING: rows in {jl} come from more than one tool version or carry no checksum: {shas}', flush=True)
    json.dump(rows, open(outp, 'w'), indent=1)


if __name__ == '__main__':
    main()
