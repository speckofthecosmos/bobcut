"""Build Chromium <video> jobs from results-sampled.jsonl (up to 2 produced cases per source) and run them in chunks
through Electron under quiet-space. Writes chromium-video/results.json."""
import json, os, subprocess, collections, sys
SRCJ = sys.argv[1] if len(sys.argv) > 1 else 'results-sampled.jsonl'
TAG = sys.argv[2] if len(sys.argv) > 2 else ''
WORKD = sys.argv[3] if len(sys.argv) > 3 else 'work'
D = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import os; ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)), '..', '..', '..'))  # repository root: a LosslessCut checkout is expected at lossless-cut/ there
E = ROOT + '/lossless-cut/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
rows = [json.loads(l) for l in open(f'{D}/{SRCJ}')]
per = collections.defaultdict(list)
for r in rows:
    if r.get('mp4') and os.path.exists(f"{D}/{WORKD}/{r['src']}/cut_{r['N']}.mp4") and r['N'] > 0:
        per[r['src']].append(r)
jobs, tsha = [], {}
for s, rs in sorted(per.items()):
    info = json.load(open(f'{D}/work/{s}/orig.json'))
    pts = info['mp4_avf']['pts'] or info['mp4_sw']['pts']
    pick = [rs[0], rs[len(rs) // 2]] if len(rs) > 1 else rs
    for r in pick:
        N = r['N']
        if len(pts) <= N: continue
        span = pts[-1] - pts[N]
        tsha[f'{s}@{N}'] = r.get('tool_sha256')
        jobs.append(dict(id=f'{s}@{N}', cut=f"{D}/{WORKD}/{s}/cut_{N}.mp4", src=f'{D}/src/{s}.mp4', tN=pts[N] + 0.0002,
                         times=[round(span / 2, 6), round(span, 6)]))
out = []
for i in range(0, len(jobs), 20):
    jp, op = f'{D}/chromium-video/jobs{TAG}-{i}.json', f'{D}/chromium-video/out{TAG}-{i}.json'
    json.dump(jobs[i:i + 20], open(jp, 'w'))
    pr = subprocess.Popen(['quiet-space', '--', E, f'{D}/chromium-video/main.cjs', jp, op], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        pr.wait(timeout=900)
    except subprocess.TimeoutExpired:  # plain SIGTERM so quiet-space cleans up its desktop; never SIGKILL a window job
        pr.terminate()
        try:
            pr.wait(timeout=60)
        except subprocess.TimeoutExpired:
            print('quiet-space did not exit 60 s after SIGTERM; left running, pid', pr.pid, flush=True)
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
        summary.append({'id': j['id'], 'error': j['error'], 'tool_sha256': tsha.get(j['id'])}); continue
    c, s = j['cut'], j['src']
    summary.append({'id': j['id'], 'tool_sha256': tsha.get(j['id']), 'size_cut': c.get('size'), 'size_src': s.get('size'), 'duration_cut': c['duration'], 'duration_src': s['duration'],
                    'first_shown_is_N': c['atLoad']['md5'] == s['seeks'][0]['md5'],
                    'seeks_match': [a['md5'] == b['md5'] for a, b in zip(c['seeks'], s['seeks'])],
                    'play_first_matches': bool(c['playFirst'] and s['playFirst'] and c['playFirst']['md5'] == s['playFirst']['md5']),
                    'play_first_mediaTime': c['playFirst'] and c['playFirst']['mediaTime']})
tool_sha = sorted({json.dumps(r.get('tool_sha256'), sort_keys=True) for r in rows if r.get('mp4')})
json.dump({'tool_sha256': [json.loads(x) for x in tool_sha], 'summary': summary, 'raw': out}, open(f'{D}/chromium-video/results{TAG}.json', 'w'), indent=1)
ok = sum(1 for x in summary if x.get('first_shown_is_N') and all(x['seeks_match']) and x['play_first_matches'])
print(f'{ok}/{len(summary)} all-match')
for x in summary:
    if not (x.get('first_shown_is_N') and all(x.get('seeks_match', [False])) and x.get('play_first_matches')):
        print(x)
