"""seidiff.py : for HRD cuts in work-sei-hrd-v4/, compare every copied access unit's SEI fields (ffmpeg trace_headers) with
the source access unit it came from (matched from the end: the last K AUs of the cut are the last K of the source).
Allowed difference (CHANGES-v4 section 2, 'documented re-count'): cpb_removal_delay only, and only in copied AUs up to and
including the source's next buffering period. Anything else is reported. Validator pass 3, 2026-11-22."""
import json, os, re, subprocess, sys, glob
import os; os.chdir(os.path.dirname(os.path.realpath(__file__)))  # src/ and work-sei-hrd-v4/ are in its own folder
import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
FF = ROOT + '/lossless-cut/ffmpeg/darwin-arm64/ffmpeg'
FIELD = re.compile(r'\] \d+\s+(\S+)\s+[01]+ = (-?\d+)$')
def aus(path):
    p = subprocess.run([FF, '-hide_banner', '-v', 'info', '-i', path, '-c', 'copy', '-bsf:v', 'trace_headers', '-f', 'null', '-'], capture_output=True, text=True, timeout=600)
    out, cur, sect = [], None, None
    for line in p.stderr.splitlines():
        if '] Packet:' in line:
            cur = dict(sei=[], vcl=0, bp=False); out.append(cur); continue
        t = line.split('] ', 1)[-1].strip()
        if t in ('Supplemental Enhancement Information', 'Slice Header', 'Sequence Parameter Set', 'Picture Parameter Set', 'Access Unit Delimiter'):
            sect = t; continue
        if t == 'Buffering Period' and cur is not None: cur['bp'] = True
        m = FIELD.search(line)
        if m and cur is not None:
            if sect == 'Supplemental Enhancement Information': cur['sei'].append((m[1], int(m[2])))
            if sect == 'Slice Header' and m[1] == 'nal_unit_type': cur['vcl'] += 1
    return [a for a in out if a['vcl']]
res = []
for cut in sorted(glob.glob('work-sei-hrd-v4/*.h264')):
    src = re.sub(r'_\d+(ns)?\.h264$', '', os.path.basename(cut))
    s, c = aus(f'src/{src}.h264'), aus(cut)
    syn = json.load(open(cut + '.json'))['synthesized']
    K = len(c) - syn
    sk, ck = s[len(s) - K:], c[syn:]
    nextbp = next((i for i, a in enumerate(sk) if a['bp'] and i > 0), K)
    bad, recount = [], 0
    for i, (a, b) in enumerate(zip(sk, ck)):
        if a['sei'] == b['sei']: continue
        da = [(x, y) for x, y in zip(a['sei'], b['sei']) if x != y]
        if len(a['sei']) != len(b['sei']) or any(x[0] != 'cpb_removal_delay' for x, _ in da) or i > nextbp:
            bad.append((i, da[:4], len(a['sei']), len(b['sei'])))
        else:
            recount += 1
    res.append(dict(cut=cut, copied=K, recounted=recount, next_bp_index=nextbp, other_differences=bad[:5], n_other=len(bad)))
    print(os.path.basename(cut), 'copied', K, 'recount', recount, 'next BP at', nextbp, 'OTHER', len(bad), bad[:2])
json.dump(res, open('seidiff-v4.json', 'w'), indent=1)
