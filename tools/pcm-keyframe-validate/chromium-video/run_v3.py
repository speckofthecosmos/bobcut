"""Build Chromium <video> jobs from results-sampled-v3.jsonl (up to 2 produced cases per source) and run them in chunks
through Electron under quiet-space. Writes chromium-video/results.json."""
import json, os, subprocess, collections
D = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
E = ROOT + '/lossless-cut/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
rows = [json.loads(l) for l in open(f'{D}/results-sampled-v3.jsonl')]
per = collections.defaultdict(list)
for r in rows:
    if r.get('mp4') and os.path.exists(f"{D}/work/{r['src']}/cut_{r['N']}.mp4") and r['N'] > 0:
        per[r['src']].append(r)
jobs = []
for s, rs in sorted(per.items()):
    info = json.load(open(f'{D}/work/{s}/orig.json'))
    pts = info['mp4_avf']['pts'] or info['mp4_sw']['pts']
    pick = [rs[0], rs[len(rs) // 2]] if len(rs) > 1 else rs
    for r in pick:
        N = r['N']
        if len(pts) <= N: continue
        span = pts[-1] - pts[N]
        jobs.append(dict(id=f'{s}@{N}', cut=f"{D}/work/{s}/cut_{N}.mp4", src=f'{D}/src/{s}.mp4', tN=pts[N] + 0.0002,
                         times=[round(span / 2, 6), round(span, 6)]))
out = []
for i in range(0, len(jobs), 20):
    jp, op = f'{D}/chromium-video/jobs-v3-{i}.json', f'{D}/chromium-video/out-v3-{i}.json'
    json.dump(jobs[i:i + 20], open(jp, 'w'))
    subprocess.run(['quiet-space', '--', E, f'{D}/chromium-video/main.cjs', jp, op], capture_output=True, timeout=900)
    try:
        res = json.load(open(op))
    except Exception as e:
        res = [{'id': j['id'], 'error': 'no output ' + repr(e)} for j in jobs[i:i + 20]]
    if isinstance(res, dict):
        res = [{'id': j['id'], 'error': res.get('error')} for j in jobs[i:i + 20]]
    out += res
summary = []
for j in out:
    if 'error' in j:
        summary.append({'id': j['id'], 'error': j['error']}); continue
    c, s = j['cut'], j['src']
    summary.append({'id': j['id'], 'duration_cut': c['duration'], 'duration_src': s['duration'],
                    'first_shown_is_N': c['atLoad']['md5'] == s['seeks'][0]['md5'],
                    'seeks_match': [a['md5'] == b['md5'] for a, b in zip(c['seeks'], s['seeks'])],
                    'play_first_matches': bool(c['playFirst'] and s['playFirst'] and c['playFirst']['md5'] == s['playFirst']['md5']),
                    'play_first_mediaTime': c['playFirst'] and c['playFirst']['mediaTime']})
json.dump({'summary': summary, 'raw': out}, open(f'{D}/chromium-video/results-v3.json', 'w'), indent=1)
ok = sum(1 for x in summary if x.get('first_shown_is_N') and all(x['seeks_match']) and x['play_first_matches'])
print(f'{ok}/{len(summary)} all-match')
for x in summary:
    if not (x.get('first_shown_is_N') and all(x.get('seeks_match', [False])) and x.get('play_first_matches')):
        print(x)
