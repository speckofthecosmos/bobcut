"""Chromium (Electron 45 WebCodecs) check of every case in work/results.json, software and hardware decode.
Run as: quiet-space -- .venv/bin/python chromium-matrix.py   (opens hidden Electron windows)"""
import json, os, subprocess
E = 'lossless-cut/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
D = os.path.dirname(os.path.abspath(__file__))
res = json.load(open(f'{D}/work/results.json'))
out = []
for r in res:
    if 'cut' not in r: continue
    src = r['case'].split('_')[0]
    src = next(s for s in os.listdir(f'{D}/src') if s.endswith('.h264') and r['case'].startswith(s[:-5]))[:-5]
    row = {'case': r['case']}
    for a in ('prefer-software', 'prefer-hardware'):
        p = subprocess.run([E, f'{D}/chromium/main.cjs', f'{D}/work/orig_{src}.h264', f'{D}/work/{r["case"]}.h264',
                            str(r['cut']['cut_display']), str(r['cut']['hidden']), a], capture_output=True, text=True, timeout=150)
        lines = [l for l in p.stdout.splitlines() if l.startswith('{"accel') or l.startswith('{"error')]
        j = json.loads(lines[-1]) if lines else {'error': p.stdout[-200:]}
        row[a] = 'OK' if j.get('identical') else f"DIFF {j}"
    out.append(row); print(json.dumps(row), flush=True)
json.dump(out, open(f'{D}/work/chromium-results.json', 'w'), indent=1)
