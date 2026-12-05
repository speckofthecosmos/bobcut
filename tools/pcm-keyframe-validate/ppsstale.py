"""ppsstale.py SRC_NAME : the v6 review fix "a picture rebuilt after the copy point could use an outdated PPS", on an input
the validator builds itself (v6 pass, 2026-11-22).
Input: src/SRC_NAME.h264 re-sends its PPS before every picture. In every PPS NAL that is the prefix of a picture made
only of B slices, weighted_pred_flag is flipped (7.3.2.2; the flag governs P/SP slices only, so the B slices decode
exactly as before: checked by decoding the original and the modified stream, every frame MD5). pcmcut writes the
pictures it rebuilds after the copy point (B pictures in the source) as P slices of I_PCM macroblocks; a P slice header
carries pred_weight_table() iff weighted_pred_flag, so a rebuilt picture written against the PPS version in force before
the change misparses. Cut points: every N at which pcmcut rebuilds pictures after the copy point (summary pcm_after_copy).
Per N, for tool v5 (../pcm-keyframe-spike/snapshot-v5) and v6 (tool-snapshot-v6), on the ORIGINAL (control) and the
MODIFIED source: pcmcut exit code; raw .h264 decode (ffmpeg, pinned) compared with the source's decode: the last K frames
of the cut against source frames N..end (K = frames from N), frames identical / K.
Writes results-ppsstale-SRC_NAME.jsonl (rows carry the checksums of both tools)."""
import json, os, subprocess, sys
D = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, D)
import validate as V, h264p

name = sys.argv[1]
WD = os.path.join(D, 'work-ppsstale'); os.makedirs(WD, exist_ok=True)
TOOLS = {'v5': os.path.join(D, '..', 'pcm-keyframe-spike', 'snapshot-v5'), 'v6': os.path.join(D, 'tool-snapshot-v6')}
SHA = {t: {'pcmcut': V._sha(os.path.join(p, 'pcmcut.py')), 'mux': V._sha(os.path.join(p, 'mux.py'))} for t, p in TOOLS.items()}


def escape(r):
    out, z = bytearray(), 0
    for b in r:
        if z >= 2 and b <= 3:
            out.append(3); z = 0
        out.append(b); z = z + 1 if b == 0 else 0
    return bytes(out)


def flip_wp(nal):
    r = bytearray(h264p.rbsp(nal))
    b = h264p.BR(bytes(r), 8)
    b.ue(); b.ue(); b.u(1); b.u(1)
    assert b.ue() == 0  # num_slice_groups_minus1
    b.ue(); b.ue()
    pos = b.p
    r[pos // 8] ^= 0x80 >> (pos % 8)
    return escape(bytes(r))


src = open(os.path.join(V.SRC, name + '.h264'), 'rb').read()
nals, pics, sps, spss, ppss = h264p.parse_stream(src)
bpics = {p['first_nal'] for p in pics if p['types'] == {1}}
flip, k = set(), 0
for i, e in enumerate(nals):
    if e['type'] == 8:
        j = i + 1
        while j < len(nals) and nals[j]['type'] not in (1, 5, 8):
            j += 1
        if j in bpics:
            flip.add(i)
mod = bytearray()
for i, e in enumerate(nals):
    mod += b'\x00\x00\x00\x01' + (flip_wp(e['nal']) if i in flip else e['nal'])
mp = os.path.join(WD, name + '_wpflip.h264'); open(mp, 'wb').write(mod)
ref = V.framemd5(os.path.join(V.SRC, name + '.h264'))['hashes']
refm = V.framemd5(mp)['hashes']
print(f'{name}: {len(pics)} pictures, {len(bpics)} B-only, PPS flipped {len(flip)}; source decode unchanged: {ref == refm} '
      f'({len(ref)} frames)', flush=True)
assert ref == refm, 'modified source does not decode like the original'

# cut points: where the v5 matrix (work-run-v5, every N for the E8 sources) rebuilt pictures after the copy point; at most
# MAXN of them, evenly spread; each row records the v6 summary's pcm_after_copy on the modified stream
import glob
Ns = sorted(int(f.rsplit('cut_', 1)[1].split('.')[0]) for f in glob.glob(os.path.join(D, 'work-run-v5', name, 'cut_*.h264.aus.json'))
            if json.load(open(f)).get('pcm_after_aus'))
MAXN = int(sys.argv[2]) if len(sys.argv) > 2 else 25
if len(Ns) > MAXN:
    Ns = [Ns[round(i * (len(Ns) - 1) / (MAXN - 1))] for i in range(MAXN)]
print('cut points with pictures rebuilt after the copy point:', len(Ns), Ns[:20], flush=True)
with open(os.path.join(D, f'results-ppsstale-{name}.jsonl'), 'w') as fo:
    for N in Ns:
        row = dict(src=name, N=N, tool_sha256=SHA, ffmpeg=os.environ.get('FFMPEG'))
        for t, tp in TOOLS.items():
            for kind, s in (('orig', os.path.join(V.SRC, name + '.h264')), ('mod', mp)):
                o = os.path.join(WD, f'{name}_{kind}_{t}_{N}.h264')
                p = subprocess.run([V.PY, os.path.join(tp, 'pcmcut.py'), s, str(N), o], capture_output=True, text=True, timeout=600)
                r = dict(rc=p.returncode)
                if p.returncode in (0, 4):
                    summ = json.loads(p.stdout.strip().splitlines()[-1])
                    got = V.framemd5(o)['hashes']
                    want = ref[N:]
                    tail = got[-len(want):] if len(got) >= len(want) else got
                    r.update(pcm_after=summ.get('pcm_after_copy'), frames=len(got), want=len(want),
                             identical=sum(1 for a, b in zip(tail, want) if a == b),
                             first_bad=next((N + i for i, (a, b) in enumerate(zip(tail, want)) if a != b), None))
                else:
                    r['err'] = p.stderr.strip()[-200:]
                row[f'{t}_{kind}'] = r
        fo.write(json.dumps(row) + '\n'); fo.flush()
        print(N, {k: (v.get('identical'), v.get('want'), v.get('rc')) for k, v in row.items() if k[:2] in ('v5', 'v6')}, flush=True)
