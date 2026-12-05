"""containers.py SRC N : do the hidden PCM pictures stay hidden outside MP4 edit lists?
Takes work/SRC/cut_N.mp4 (author's mux.py output, edit list hides the leading pictures) and work/SRC/cut_N.h264, makes
  mkv_remux : ffmpeg -c copy of the MP4 into Matroska
  ts_remux  : ffmpeg -c copy of the MP4 into MPEG-TS
  mov_remux : ffmpeg -c copy of the MP4 into MOV (edit list path again, sanity)
  ts_raw    : the raw cut Annex B stream muxed into MPEG-TS at 30 fps (no timing source other than the elementary stream)
and decodes each with ffmpeg software decode, reporting frame count vs expected (src frames - N), whether the first
output frame is source frame N, and how many leading frames are hidden-picture content."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validate import framemd5, run, FF, WORK, source_info, ffprobe_dur


def check(name, N):
    info = source_info(name)
    exp = info['mp4_sw']['hashes'][N:]
    base = os.path.join(WORK, name, f'cut_{N}')
    res = {'src': name, 'N': N, 'expected_frames': len(exp)}
    outs = {
        'mkv_remux': [FF, '-v', 'error', '-y', '-i', base + '.mp4', '-c', 'copy', base + '.mkv'],
        'ts_remux': [FF, '-v', 'error', '-y', '-i', base + '.mp4', '-c', 'copy', base + '.ts'],
        'mov_remux': [FF, '-v', 'error', '-y', '-i', base + '.mp4', '-c', 'copy', base + '.mov'],
        'ts_raw': [FF, '-v', 'error', '-y', '-r', '30', '-i', base + '.h264', '-c', 'copy', base + '.raw.ts'],
    }
    for k, cmd in outs.items():
        rc, _, err = run(cmd)
        path = cmd[-1]
        r = {'mux_rc': rc, 'mux_err': err.strip()[:200]}
        if rc == 0:
            d = framemd5(path, mp4=True)
            got = d['hashes']
            extra = len(got) - len(exp)
            r.update(frames=len(got), extra_leading=extra, first_is_N=bool(got) and got[0] == exp[0],
                     tail_ok=extra >= 0 and got[extra:] == exp, first_pts=d['pts'][0] if d['pts'] else None,
                     stderr=d['stderr'][:200], probe=ffprobe_dur(path))
        res[k] = r
    return res


if __name__ == '__main__':
    pairs = json.loads(sys.argv[1])
    out = [check(s, n) for s, n in pairs]
    json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'containers.json'), 'w'), indent=1)
    for r in out:
        print(r['src'], r['N'], {k: (v.get('frames'), v.get('extra_leading'), v.get('first_is_N'), v.get('tail_ok')) for k, v in r.items() if isinstance(v, dict)})
