"""strictref.py : add the '-strict 1' raw reference decode (validate.source_info) to every cached source and list the
sources where it differs from ffmpeg's default raw decode. Writes strictref.json."""
import os, json
from concurrent.futures import ProcessPoolExecutor
import validate as V

if __name__ == '__main__':
    names = sorted(f[:-5] for f in os.listdir(V.SRC) if f.endswith('.h264'))
    with ProcessPoolExecutor(4) as ex:
        infos = list(ex.map(V.source_info, names))
    diff = []
    for i in infos:
        a, b = i['raw'], i['raw_strict']
        if a['hashes'] != b['hashes'] or a['rc'] != b['rc']:
            diff.append(dict(src=i['name'], default_frames=len(a['hashes']), strict_frames=len(b['hashes']),
                             pictures=len(i.get('pics') or []), rc=(a['rc'], b['rc']),
                             default_stderr=a['stderr'][:150], strict_stderr=b['stderr'][:150]))
    json.dump(dict(sources=len(infos), differs=diff), open(os.path.join(V.D, 'strictref.json'), 'w'), indent=1)
    print(len(infos), 'sources;', len(diff), 'where -strict 1 changes the source raw decode')
    for d in diff:
        print(' ', d)
