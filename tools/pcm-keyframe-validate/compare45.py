"""compare45.py OLD_TAG NEW_TAG [RESULTS.jsonl ...] : byte / timing identity of the tool's outputs between two pinned
versions (validator, v5 pass, 2026-11-22). For every (source, N) produced by BOTH versions (cut files in work-run-OLD/ and
work-run-NEW/, or the work dir given as DIR=... before the jsonl):
  h264      : .h264 byte-identical; .aus.json identical
  video     : MP4 video track: avcC (extradata), every sample's bytes, key flag, raw pts / dts / duration (use_editlist 0),
              the video edit list (elst entries from the moov), and PRESENTATION times: the pts of the packets the mov
              demuxer keeps with edit lists applied (default demux, discarded packets removed), in seconds (exact
              fractions).
  audio     : every audio track's sample bytes and raw times (reported, not part of the video claim)
Run with the spike venv's Python (PyAV). Writes compare45-OLD-NEW.json."""
import hashlib, json, os, struct, sys
from fractions import Fraction as F
import av

D = os.path.dirname(os.path.abspath(__file__))


def boxes(b, off=0, end=None):
    end = len(b) if end is None else end
    while off + 8 <= end:
        size, typ = struct.unpack('>I4s', b[off:off + 8]); hdr = 8
        if size == 1:
            size = struct.unpack('>Q', b[off + 8:off + 16])[0]; hdr = 16
        elif size == 0:
            size = end - off
        yield typ.decode('latin1'), off, off + hdr, off + size
        off += size


def find(b, path, off=0, end=None):
    for typ, o, body, e in boxes(b, off, end):
        if typ == path[0]:
            if len(path) == 1:
                yield o, body, e
            else:
                yield from find(b, path[1:], body, e)


def elsts(path):
    """-> {track handler index: (movie timescale, [(segment_duration, media_time, rate)])} for every trak, by order."""
    b = open(path, 'rb').read()
    out = []
    for mo, mb, me in find(b, ['moov']):
        mvhd = next(find(b, ['mvhd'], mb, me))
        v = b[mvhd[1]]
        ts = struct.unpack('>I', b[mvhd[1] + (20 if v == 1 else 12):][:4])[0]
        for to, tb_, te in find(b, ['trak'], mb, me):
            hd = next(find(b, ['mdia', 'hdlr'], tb_, te), None)
            handler = b[hd[1] + 8:hd[1] + 12].decode('latin1') if hd else '?'
            ent = []
            for eo, eb, ee in find(b, ['edts', 'elst'], tb_, te):
                ver = b[eb]; n = struct.unpack('>I', b[eb + 4:eb + 8])[0]; p = eb + 8
                for _ in range(n):
                    if ver == 1:
                        d, t = struct.unpack('>Qq', b[p:p + 16]); p += 16
                    else:
                        d, t = struct.unpack('>Ii', b[p:p + 8]); p += 8
                    r = struct.unpack('>hh', b[p:p + 4]); p += 4
                    ent.append((d, t, r[0]))
            out.append(dict(handler=handler, movie_timescale=ts, elst=ent))
    return out


def track_info(path, kind='video'):
    res = {}
    with av.open(path, options={'use_editlist': '0'}) as c:
        sts = list(c.streams.video[:1]) if kind == 'video' else list(c.streams.audio)
        idx = {s.index: k for k, s in enumerate(sts)}
        for k, s in enumerate(sts):
            res[k] = dict(tb=str(F(s.time_base.numerator, s.time_base.denominator)),
                          extradata=hashlib.md5(s.codec_context.extradata or b'').hexdigest(), packets=[])
        if sts:
            for p in c.demux(*sts):  # one pass over every wanted stream
                if p.size:
                    res[idx[p.stream.index]]['packets'].append((p.pts, p.dts, p.duration, bool(p.is_keyframe), hashlib.md5(bytes(p)).hexdigest()))
    return res


def presentation(path):
    """pts (s) of the video packets the default (edit-list-applying) mov demuxer keeps, sorted; discarded ones dropped."""
    with av.open(path) as c:
        s = c.streams.video[0]; tb = F(s.time_base.numerator, s.time_base.denominator)
        return sorted(str(F(p.pts) * tb) for p in c.demux(s) if p.size and p.pts is not None and not p.is_discard)


def one(old, new):
    r = {}
    ho, hn = old + '.h264', new + '.h264'
    r['h264_identical'] = open(ho, 'rb').read() == open(hn, 'rb').read()
    try:
        r['aus_identical'] = open(ho + '.aus.json', 'rb').read() == open(hn + '.aus.json', 'rb').read()
    except OSError:
        r['aus_identical'] = None
    mo, mn = old + '.mp4', new + '.mp4'
    if not (os.path.exists(mo) and os.path.exists(mn)):
        r['mp4'] = 'missing ' + ('old ' if not os.path.exists(mo) else '') + ('new' if not os.path.exists(mn) else ''); return r
    vo, vn = track_info(mo)[0], track_info(mn)[0]
    po, pn = vo['packets'], vn['packets']
    r['avcC_identical'] = vo['extradata'] == vn['extradata']
    r['sample_bytes_identical'] = [p[4] for p in po] == [p[4] for p in pn]
    r['key_identical'] = [p[3] for p in po] == [p[3] for p in pn]
    r['raw_pts_identical'] = vo['tb'] == vn['tb'] and [p[0] for p in po] == [p[0] for p in pn]
    r['raw_dts_identical'] = vo['tb'] == vn['tb'] and [p[1] for p in po] == [p[1] for p in pn]
    r['duration_identical'] = [p[2] for p in po] == [p[2] for p in pn]
    eo, en = elsts(mo), elsts(mn)
    r['video_elst_identical'] = [e for e in eo if e['handler'] == 'vide'] == [e for e in en if e['handler'] == 'vide']
    r['elst_old'] = [e for e in eo if e['handler'] == 'vide']; r['elst_new'] = [e for e in en if e['handler'] == 'vide']
    r['presentation_identical'] = presentation(mo) == presentation(mn)
    r['video_track_identical'] = all(r[k] for k in ('avcC_identical', 'sample_bytes_identical', 'key_identical', 'raw_pts_identical',
                                                     'raw_dts_identical', 'duration_identical', 'video_elst_identical'))
    if not r['video_track_identical']:
        r['which'] = [k for k in ('avcC_identical', 'sample_bytes_identical', 'key_identical', 'raw_pts_identical', 'raw_dts_identical',
                                  'duration_identical', 'video_elst_identical') if not r[k]]
    ao, an = track_info(mo, 'audio'), track_info(mn, 'audio')
    r['audio_tracks'] = [len(ao), len(an)]
    r['audio_identical'] = ao == an
    return r


if __name__ == '__main__':
    A, B = sys.argv[1], sys.argv[2]
    specs = sys.argv[3:]
    out = []
    for spec in specs:
        wd_old, wd_new = f'work-run-{A}', f'work-run-{B}'
        if '=' in spec:
            pair, spec = spec.split('=', 1); wd_old, wd_new = pair.split(',')
        ro = {}
        for l in open(spec.replace(f'-{B}', f'-{A}')):
            x = json.loads(l); ro[(x['src'], x['N'])] = x
        for l in open(spec):
            x = json.loads(l); k = (x['src'], x['N'])
            row = dict(set=spec, src=k[0], N=k[1], new_status=x.get('status'), old_status=(ro.get(k) or {}).get('status'),
                       new_sha=x.get('tool_sha256'), old_sha=(ro.get(k) or {}).get('tool_sha256'))
            new_prod, old_prod = 'tool' in x, 'tool' in (ro.get(k) or {})
            row['produced'] = [old_prod, new_prod]
            if not (new_prod and old_prod):
                row['refusal_same'] = (ro.get(k) or {}).get('refusal') == x.get('refusal') if not (new_prod or old_prod) else False
                out.append(row); continue
            try:
                row.update(one(os.path.join(D, wd_old, k[0], f'cut_{k[1]}'), os.path.join(D, wd_new, k[0], f'cut_{k[1]}')))
            except Exception as e:
                row['error'] = repr(e)[:300]
            out.append(row)
    json.dump(out, open(os.path.join(D, f'compare45-{A}-{B}.json'), 'w'), indent=1)
    both = [r for r in out if r['produced'] == [True, True]]
    print('cases', len(out), 'produced by both', len(both), 'refused by both', sum(1 for r in out if r['produced'] == [False, False]),
          'refusal text same', sum(1 for r in out if r.get('refusal_same')), 'produced by one only', sum(1 for r in out if r['produced'] in ([True, False], [False, True])))
    for k in ('h264_identical', 'aus_identical', 'video_track_identical', 'sample_bytes_identical', 'raw_dts_identical', 'raw_pts_identical',
              'video_elst_identical', 'presentation_identical', 'audio_identical'):
        print(f'{k}: {sum(1 for r in both if r.get(k))}/{len(both)}')
    print('errors', sum(1 for r in both if 'error' in r))
