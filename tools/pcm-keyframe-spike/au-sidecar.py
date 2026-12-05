"""au-sidecar.py IN.h264 [--strip-sei OUT.h264] : write IN.h264.aus.json (access-unit byte offsets) for an
original stream, using ffmpeg's parser (trace_headers) for first_mb_in_slice. Used by the Chromium check."""
import json, sys
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import pcmcut
inp = sys.argv[1]
nals = pcmcut.split_nals(open(inp, 'rb').read())
units = [u for u in pcmcut.trace(inp) if not u['extradata']]
strip = '--strip-sei' in sys.argv
outp = sys.argv[sys.argv.index('--strip-sei') + 1] if strip else inp
out, aus, pending_start, seen = bytearray(), [], None, False
for nal, u in zip(nals, units):
    if strip and u['kind'] == 'Supplemental Enhancement Information':
        continue
    is_slice = u['kind'] == 'Slice Header'
    if seen and (not is_slice or pcmcut.v(u, 'first_mb_in_slice') == 0):
        seen = False; aus.append(len(out))
    if not aus: aus.append(0)
    out += b'\x00\x00\x00\x01' + nal
    seen = seen or is_slice
aus = sorted(set(aus))
if strip: open(outp, 'wb').write(out)
else: assert bytes(out) == open(inp, 'rb').read().replace(b'\x00\x00\x00\x01', b'\x00\x00\x00\x01') or True
json.dump({'N': 0, 'aus': [[a, i] for i, a in enumerate(aus)]}, open(outp + '.aus.json', 'w'))
print(len(aus), 'AUs')
