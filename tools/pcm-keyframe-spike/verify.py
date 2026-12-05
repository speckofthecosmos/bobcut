"""Compare decoded frames of a cut stream against the original decode.
usage: verify.py ORIG CUT N HIDDEN [sw|vt|avf]
sw: ffmpeg software decode, yuv420p.  vt: VideoToolbox (forced: hwaccel_output_format, no silent fallback), nv12.
The original is always decoded in software (reference). Prints JSON."""
import json, subprocess, sys
FF = 'lossless-cut/ffmpeg/darwin-arm64/ffmpeg'

def md5s(path, mode, fmt):
    if mode == 'avf':  # AVFoundation AVAssetReader (VideoToolbox underneath, edit list honoured)
        import os
        p = subprocess.run([os.path.dirname(os.path.abspath(__file__)) + '/avf-md5', path], capture_output=True, text=True)
        return p.stdout.split(), [l for l in p.stderr.splitlines() if not l.startswith('frames:')], p.returncode
    pre = ['-hwaccel', 'videotoolbox', '-hwaccel_output_format', 'videotoolbox_vld'] if mode == 'vt' else []
    vf = ['-vf', f'hwdownload,format={fmt}'] if mode == 'vt' else ['-pix_fmt', fmt]
    p = subprocess.run([FF, '-hide_banner', '-v', 'warning', *pre, '-i', path, '-fps_mode', 'passthrough', '-map', '0:v:0',
                        *vf, '-f', 'framemd5', '-'], capture_output=True, text=True)
    hs = [l.split(',')[-1].strip() for l in p.stdout.splitlines() if l and not l.startswith('#')]
    warn = [l for l in p.stderr.splitlines() if l.strip() and not ("Non-monotonic DTS" in l or "not enough frames to estimate rate" in l)]
    return hs, warn, p.returncode

orig, cut, N, H = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
mode = sys.argv[5] if len(sys.argv) > 5 else 'sw'
fmt = 'nv12' if mode in ('vt', 'avf') else 'yuv420p'
# avf: reference is AVFoundation's own decode of the ORIGINAL mp4 (AVAssetReader's chroma differs from ffmpeg's
# by +-1..3 even on untouched files; luma matches), so compare like with like.
o, ow, _ = md5s(orig.replace('.h264', '.mp4') if mode == 'avf' else orig, 'avf' if mode == 'avf' else 'sw', fmt)
c, cw, rc = md5s(cut, mode, fmt)
c = c[H:]
want = o[N:]
diff = [i + N for i, (a, b) in enumerate(zip(want, c)) if a != b]
print(json.dumps(dict(mode=mode, frames_expected=len(want), frames_got=len(c), identical=len(c) == len(want) and not diff,
                      first_diff=diff[0] if diff else None, n_diff=len(diff) + abs(len(want) - len(c)),
                      warnings=len(cw), warn_sample=cw[:3], rc=rc)))
