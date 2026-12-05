"""stsscheck.py OUT.json RESULTS.jsonl[=WORKDIR] ... [--seek K] : the MP4 sync sample table read from the box itself (validator,
v6 pass, 2026-11-22; own ISO BMFF reader, no PyAV / ffprobe for this part).
Per produced cut MP4 (WORKDIR/<src>/cut_<N>.mp4, WORKDIR default work-run-<tag of the file name>):
  stss      : the video track's stss entries (1-based sample numbers), or None when the track has no stss box (= every
              sample is a sync sample, 8.6.2);
  samples   : every video sample's bytes located through stsz / stsc / stco|co64, split by the avcC length size; NAL
              types per sample;
  expected  : {1} + every sample holding a NAL unit of type 5 (IDR) - the v6 rule; and v5's rule {1};
  verdict   : stss == expected (and whether every sync sample other than 1 holds an IDR and nothing else is flagged).
With --seek K (at most K cuts per results file, those with >= 2 sync samples): for the LAST sync sample s > 1 (a copied
IDR, display index d from the tool's .aus.json), and for the picture 3 display positions later when it exists:
  ffmpeg    : input seek (-ss t - 0.1 ms, accurate seek) on the cut, one frame, MD5 == the source's decoded frame d
              (validate's cached source decode, mp4_sw);
  AVFoundation image generator (zero tolerance) at the same cut time + 0.2 ms vs the source's generator image at
              t_src(d) + 0.2 ms.
Writes OUT.json."""
import json, os, struct, sys
D = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, D)
import validate as V


def boxes(f, start, end):
    p = start
    while p + 8 <= end:
        f.seek(p)
        size, typ = struct.unpack('>I4s', f.read(8))
        hdr = 8
        if size == 1:
            size = struct.unpack('>Q', f.read(8))[0]; hdr = 16
        elif size == 0:
            size = end - p
        yield typ.decode('latin1'), p + hdr, p + size
        p += size


def child(f, s, e, path):
    for t, a, b in boxes(f, s, e):
        if t == path[0]:
            return (a, b) if len(path) == 1 else child(f, a, b, path[1:])
    return None


def video_track(path):
    with open(path, 'rb') as f:
        f.seek(0, 2); end = f.tell()
        moov = child(f, 0, end, ['moov'])
        for t, a, b in boxes(f, *moov):
            if t != 'trak':
                continue
            hd = child(f, a, b, ['mdia', 'hdlr'])
            f.seek(hd[0] + 8)
            if f.read(4) != b'vide':
                continue
            stbl = child(f, a, b, ['mdia', 'minf', 'stbl'])
            def body(name):
                r = child(f, stbl[0], stbl[1], [name])
                if r is None:
                    return None
                f.seek(r[0]); return f.read(r[1] - r[0])
            stss = body('stss')
            sync = None if stss is None else list(struct.unpack(f'>{struct.unpack(">I", stss[4:8])[0]}I', stss[8:]))
            stsz = body('stsz')
            fixed, n = struct.unpack('>II', stsz[4:12])
            sizes = [fixed] * n if fixed else list(struct.unpack(f'>{n}I', stsz[12:12 + 4 * n]))
            stsc = body('stsc'); m = struct.unpack('>I', stsc[4:8])[0]
            runs = [struct.unpack('>III', stsc[8 + 12 * i:20 + 12 * i]) for i in range(m)]
            co = body('stco')
            if co is not None:
                offs = list(struct.unpack(f'>{struct.unpack(">I", co[4:8])[0]}I', co[8:]))
            else:
                co = body('co64'); offs = list(struct.unpack(f'>{struct.unpack(">I", co[4:8])[0]}Q', co[8:]))
            stsd = body('stsd')  # full box + entry count, then the avc1 entry: 8 header + 78 bytes, then child boxes
            k = stsd.find(b'avcC')
            lsize = (stsd[k + 4 + 4] & 3) + 1
            # sample offsets
            pos, si = [], 0
            for c, off in enumerate(offs):
                spc = next(r[1] for r in reversed(runs) if r[0] <= c + 1)
                o = off
                for _ in range(spc):
                    pos.append(o); o += sizes[si]; si += 1
            types = []
            for o, s in zip(pos, sizes):
                f.seek(o); data = f.read(s); q, t_ = 0, []
                while q + lsize <= len(data):
                    L = int.from_bytes(data[q:q + lsize], 'big'); t_.append(data[q + lsize] & 31 if L else None); q += lsize + L
                types.append(t_)
            return dict(stss=sync, n=n, types=types)
    return None


def check(mp4):
    vt = video_track(mp4)
    idr = [k + 1 for k, t in enumerate(vt['types']) if 5 in t]
    exp = sorted({1} | set(idr))
    return dict(stss=vt['stss'], n=vt['n'], idr_samples=idr, expected_v6=exp, ok_v6=vt['stss'] == exp,
                v5_rule=vt['stss'] == [1], all_sync_box_absent=vt['stss'] is None)


def seek(mp4, src, N, aus, sync):
    info = V.source_info(src)
    s = sync[-1]
    d = aus['aus'][s - 1][1]
    out = []
    for dd in (d, d + 3):
        ts = info['mp4_sw']['pts']
        if dd is None or dd >= len(ts):
            continue
        t = ts[dd] - ts[N]
        a = V.framemd5(mp4, mp4=False, ss=max(t - 0.0001, 0), nframes=1, timeout=60)
        ff_ok = a['hashes'][:1] == [info['mp4_sw']['hashes'][dd]]
        sa = info['mp4_avf']['pts']
        g_ok = None
        if dd < len(sa):
            tc = sa[dd] - sa[N]
            gc, _ = V.avf_gen(mp4, [tc + 0.0002]); gs, _ = V.avf_gen(os.path.join(V.SRC, src + '.mp4'), [sa[dd] + 0.0002])
            g_ok = bool(gc and gs and gc[0][-1] == gs[0][-1])
        out.append(dict(sample=s, disp=dd, t=round(t, 6), ff_ok=ff_ok, gen_ok=g_ok))
    return out


if __name__ == '__main__':
    args = sys.argv[2:]
    K = int(args[args.index('--seek') + 1]) if '--seek' in args else 0
    files = [a for i, a in enumerate(args) if a.endswith('.jsonl') or '.jsonl=' in a]
    res = dict(tool=V.TOOL, files={})
    for spec in files:
        jl, wd = (spec.split('=') + [None])[:2]
        tag = jl.rsplit('-', 1)[1].split('.')[0]
        wd = wd or f'work-run-{tag}'
        rows = [json.loads(l) for l in open(os.path.join(D, jl))]
        out, nseek = [], 0
        for r in rows:
            mp4 = os.path.join(D, wd, r['src'], f"cut_{r['N']}.mp4")
            if not os.path.exists(mp4) or r.get('status') in ('refused', None) or 'tool_sha256' not in r:
                continue
            try:
                c = check(mp4)
            except Exception as e:
                out.append(dict(src=r['src'], N=r['N'], error=repr(e)[:200])); continue
            c.update(src=r['src'], N=r['N'], tool_sha256=r['tool_sha256'])
            if K and nseek < K and c['stss'] and len(c['stss']) >= 2 and c['ok_v6']:
                aus = json.load(open(mp4[:-4] + '.h264.aus.json'))
                if len(aus['aus']) == c['n']:
                    try:
                        c['seek'] = seek(mp4, r['src'], r['N'], aus, c['stss']); nseek += 1
                    except Exception as e:
                        c['seek_error'] = repr(e)[:200]
            out.append(c)
        summ = dict(cuts=len(out), errors=sum(1 for c in out if 'error' in c),
                    ok_v6=sum(1 for c in out if c.get('ok_v6')), v5_rule=sum(1 for c in out if c.get('v5_rule')),
                    multi_sync=sum(1 for c in out if c.get('stss') and len(c['stss']) > 1),
                    no_stss_box=sum(1 for c in out if c.get('all_sync_box_absent')),
                    seeks=sum(len(c.get('seek', [])) for c in out),
                    seek_ff_ok=sum(s['ff_ok'] for c in out for s in c.get('seek', [])),
                    seek_gen_ok=sum(bool(s['gen_ok']) for c in out for s in c.get('seek', [])),
                    seek_gen_none=sum(s['gen_ok'] is None for c in out for s in c.get('seek', [])))
        print(jl, wd, summ, flush=True)
        res['files'][jl] = dict(summary=summ, rows=out)
    json.dump(res, open(os.path.join(D, sys.argv[1]), 'w'), indent=0)
