"""compare56.py OLD NEW SPEC [SPEC ...] : v5 -> v6 output identity (validator, v6 pass, 2026-11-22). Extends compare45.one
(.h264, .aus.json, video track fields, presentation times, audio tracks) with a BOX-LEVEL diff of the two MP4 files:
every leaf box (containers moov/trak/mdia/minf/stbl/edts/dinf/udta/mvex/moof/traf are descended; a trak is named by its
hdlr type) is compared by its body bytes; mdat is compared as a leaf too. A cut "differs only in stss" when the only
differing leaf is the video track's stss (the parent boxes' size fields and nothing else change; mdat equal).
SPEC: RESULTS-NEW.jsonl (old file name = NEW tag replaced by OLD tag; work dirs work-run-OLD / work-run-NEW) or
OLDDIR,NEWDIR=RESULTS-NEW.jsonl. Class per cut produced by both:
  identical          file bytes equal (and .h264, .aus.json equal)
  stss-only          as above
  dts-only           differing leaves among video stts/ctts/elst (+ stss allowed: reported as dts+stss), samples equal
  n0-copy            N == 0 and the new pcmcut summary says copied_unchanged (from the results row)
  other              anything else (listed)
Writes compare56-OLD-NEW.json. Run with the spike venv's Python (PyAV)."""
import json, os, sys
import compare45 as C

D = os.path.dirname(os.path.abspath(__file__))
CONT = {'moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'udta', 'mvex', 'moof', 'traf'}


def leaves(b, off=0, end=None, path=''):
    out = {}
    for typ, o, body, e in C.boxes(b, off, end):
        name = typ
        if typ == 'trak':
            hd = next(C.find(b, ['mdia', 'hdlr'], body, e), None)
            name = f"trak[{b[hd[1] + 8:hd[1] + 12].decode('latin1') if hd else '?'}]"
        p = f'{path}/{name}'
        k, i = p, 1
        while k in out or any(x.startswith(k + '/') for x in out):
            i += 1; k = f'{p}#{i}'
        if typ in CONT:
            out.update(leaves(b, body, e, k))
        else:
            out[k] = b[body:e]
    return out


def boxdiff(mo, mn):
    a, b = leaves(open(mo, 'rb').read()), leaves(open(mn, 'rb').read())
    return sorted(k for k in set(a) | set(b) if a.get(k) != b.get(k))


def classify(r, diff, n0copy):
    if r.get('file_identical') and r.get('h264_identical') and r.get('aus_identical'):
        return 'identical'
    if n0copy:
        return 'n0-copy'
    names = {d.split('/')[-1] for d in diff}
    vid = all('trak[vide]' in d for d in diff)
    if r.get('h264_identical') and r.get('aus_identical') and vid and diff:
        if names == {'stss'}:
            return 'stss-only'
        if names <= {'stts', 'ctts', 'elst', 'stss'}:
            return 'dts-only' if 'stss' not in names else 'dts+stss'
    return 'other'


if __name__ == '__main__':
    A, B = sys.argv[1], sys.argv[2]
    out = []
    for spec in sys.argv[3:]:
        wd_old, wd_new = f'work-run-{A}', f'work-run-{B}'
        if '=' in spec:
            pair, spec = spec.split('=', 1); wd_old, wd_new = pair.split(',')
        ro = {}
        for l in open(os.path.join(D, spec.replace(f'-{B}', f'-{A}'))):
            x = json.loads(l); ro[(x['src'], x['N'])] = x
        for l in open(os.path.join(D, spec)):
            x = json.loads(l); k = (x['src'], x['N']); o = ro.get(k) or {}
            row = dict(set=spec, src=k[0], N=k[1], new_status=x.get('status'), old_status=o.get('status'),
                       new_sha=x.get('tool_sha256'), old_sha=o.get('tool_sha256'), in_old=bool(o))
            new_prod, old_prod = 'tool' in x, 'tool' in o
            row['produced'] = [old_prod, new_prod]
            if not (new_prod and old_prod):
                if not (new_prod or old_prod):
                    row['refusal_same'] = o.get('refusal') == x.get('refusal')
                    row['refusals'] = [o.get('refusal'), x.get('refusal')]
                out.append(row); continue
            po, pn = os.path.join(D, wd_old, k[0], f'cut_{k[1]}'), os.path.join(D, wd_new, k[0], f'cut_{k[1]}')
            try:
                row.update(C.one(po, pn))
                if os.path.exists(po + '.mp4') and os.path.exists(pn + '.mp4'):
                    row['file_identical'] = open(po + '.mp4', 'rb').read() == open(pn + '.mp4', 'rb').read()
                    row['box_diff'] = boxdiff(po + '.mp4', pn + '.mp4')
                n0copy = k[1] == 0 and bool((x.get('tool') or {}).get('copied_unchanged'))
                row['class'] = classify(row, row.get('box_diff', []), n0copy)
            except Exception as e:
                row['error'] = repr(e)[:300]
            out.append(row)
            print(spec, k, row.get('class'), row.get('box_diff'), flush=True) if row.get('class') not in ('identical', 'stss-only') else None
    json.dump(out, open(os.path.join(D, f'compare56-{A}-{B}.json'), 'w'), indent=0)
    import collections
    for spec in sorted({r['set'] for r in out}):
        rs = [r for r in out if r['set'] == spec]
        both = [r for r in rs if r['produced'] == [True, True]]
        print(spec, 'cases', len(rs), 'produced by both', len(both), 'refused by both', sum(r['produced'] == [False, False] for r in rs),
              'refusal text same', sum(bool(r.get('refusal_same')) for r in rs), 'one only', sum(r['produced'] in ([True, False], [False, True]) for r in rs),
              'not in old', sum(not r['in_old'] for r in rs))
        print('  classes', dict(collections.Counter(r.get('class') for r in both)))
        for k in ('h264_identical', 'aus_identical', 'presentation_identical', 'audio_identical', 'raw_pts_identical', 'sample_bytes_identical'):
            print(f'  {k}: {sum(1 for r in both if r.get(k))}/{len(both)}')
        print('  errors', sum(1 for r in both if 'error' in r))
