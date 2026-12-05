// Fixtures for the minimal re-encode spike. Same marker/code scheme as tools/make-fixtures.ts (code centre, white flash + 1 kHz beep at 0.5 s).
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ffmpeg, pMap } from '../lib/ff.ts';
import { codeFilter } from '../lib/code.ts';

const out = join(import.meta.dirname, 'fix');
type Enc = 'x264' | 'x264nobf' | 'vt' | 'hevcvt' | 'mpeg4';
interface Spec { file: string, id: number, w: number, h: number, fps: number, dur: number, enc: Enc, audio: { rate: number, ch: 1 | 2, enc: 'aac' | 'aac_at' } | null, rotation?: number, vfr?: boolean }
const st = { rate: 48000, ch: 2 as const, enc: 'aac_at' as const };
const specs: Spec[] = [];
// S1 camera: VideoToolbox H.264 "camera" files + odd ones
const cam = (n: number, enc: Enc, o: Partial<Spec>) => specs.push({ file: `cam/${String(n).padStart(2, '0')}.mp4`, id: n, w: 640, h: 360, fps: 30, dur: 10, enc, audio: st, ...o });
cam(1, 'vt', {}); cam(2, 'x264', { w: 854, h: 480, fps: 25, dur: 3, audio: { rate: 48000, ch: 2, enc: 'aac' } }); cam(3, 'vt', {}); cam(4, 'vt', { dur: 4, audio: null }); cam(5, 'vt', {}); cam(6, 'vt', { dur: 3, rotation: 90 }); cam(7, 'vt', {});
// S2 phone/social: 40 short clips, majority VideoToolbox H.264
for (let i = 1; i <= 40; i += 1) {
  const dur = 2 + ((i * 7) % 11) / 10; const k = i % 10;
  const base = { file: `phone/p${String(i).padStart(2, '0')}.mp4`, id: 100 + i, w: 640, h: 360, fps: 30, dur, audio: st };
  if (k <= 5) specs.push({ ...base, enc: 'vt' });
  else if (k <= 7) specs.push({ ...base, enc: 'x264', audio: { rate: 48000, ch: 2, enc: 'aac' } });
  else if (k === 8) specs.push({ ...base, enc: 'mpeg4', audio: { rate: 44100, ch: 1, enc: 'aac' } });
  else specs.push({ ...base, enc: 'hevcvt', w: 360, h: 640 });
}
specs.find((s) => s.id === 120)!.vfr = true; // a VFR clip among the majority format
// S3 HEVC reference
const hv = (n: number, enc: Enc, o: Partial<Spec>) => specs.push({ file: `hevc/h${n}.mp4`, id: 200 + n, w: 640, h: 360, fps: 30, dur: 6, enc, audio: st, ...o });
hv(1, 'hevcvt', {}); hv(2, 'x264', { dur: 3 }); hv(3, 'hevcvt', {}); hv(4, 'hevcvt', { w: 480, h: 270, dur: 3 }); hv(5, 'hevcvt', {});
// S4 B-frames: reference with B-frames, odd without; S4b the reverse
const bf = (set: string, n: number, id: number, enc: Enc, o: Partial<Spec>) => specs.push({ file: `${set}/b${n}.mp4`, id, w: 640, h: 360, fps: 30, dur: 6, enc, audio: { rate: 48000, ch: 2, enc: 'aac' }, ...o });
bf('bf', 1, 301, 'x264', {}); bf('bf', 2, 302, 'x264nobf', { w: 480, h: 270, dur: 3 }); bf('bf', 3, 303, 'x264', {}); bf('bf', 4, 304, 'x264', {});
bf('nobf', 1, 311, 'x264nobf', {}); bf('nobf', 2, 312, 'x264', { w: 480, h: 270, dur: 3 }); bf('nobf', 3, 313, 'x264nobf', {}); bf('nobf', 4, 314, 'x264nobf', {});

const vargs = (e: Enc, fps: number) => ({
  x264: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-g', String(fps), '-pix_fmt', 'yuv420p', '-profile:v', 'high'],
  x264nobf: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-g', String(fps), '-pix_fmt', 'yuv420p', '-profile:v', 'main', '-bf', '0'],
  vt: ['-c:v', 'h264_videotoolbox', '-b:v', '1500k', '-g', String(fps), '-pix_fmt', 'yuv420p', '-profile:v', 'high'],
  hevcvt: ['-c:v', 'hevc_videotoolbox', '-b:v', '1000k', '-g', String(fps), '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'],
  mpeg4: ['-c:v', 'mpeg4', '-q:v', '4', '-g', String(fps)],
}[e]);

async function make(s: Spec) {
  const file = join(out, s.file);
  const frames = Math.round(s.dur * s.fps);
  const ff = Math.round(0.5 * s.fps);
  let v = `[0:v]lutyuv=y=val*0.7+50,${codeFilter(s.id, s.w, s.h)},drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='eq(n,${ff})'`;
  if (s.vfr) v += `,select='lt(n,${s.fps})+not(mod(n,3))'`;
  v += '[v]';
  const inputs = ['-f', 'lavfi', '-i', `testsrc2=size=${s.w}x${s.h}:rate=${s.fps}:duration=${s.dur}`];
  const maps = ['-map', '[v]'];
  if (s.audio) {
    const beep = ff / s.fps;
    const e = `0.05*sin(2*PI*${200 + (s.id % 50) * 12}*t)+0.8*sin(2*PI*1000*t)*between(t\\,${beep}\\,${beep + 0.06})`;
    inputs.push('-f', 'lavfi', '-i', `aevalsrc=${s.audio.ch === 2 ? `${e}|${e}` : e}:c=${s.audio.ch === 2 ? 'stereo' : 'mono'}:s=${s.audio.rate}:d=${s.dur}`);
    maps.push('-map', '1:a', '-c:a', s.audio.enc, '-b:a', '128k');
  }
  const tmp = s.rotation ? `${file}.rot.mp4` : file;
  await ffmpeg(['-v', 'error', '-y', ...inputs, '-filter_complex', v, ...maps, ...vargs(s.enc, s.fps), ...(s.vfr ? ['-fps_mode', 'vfr'] : ['-frames:v', String(frames)]), '-map_metadata', '-1', '-movflags', '+faststart', tmp]);
  if (s.rotation) await ffmpeg(['-v', 'error', '-y', '-display_rotation', String(s.rotation), '-i', tmp, '-c', 'copy', '-movflags', '+faststart', file]);
}
for (const d of ['cam', 'phone', 'hevc', 'bf', 'nobf']) await mkdir(join(out, d), { recursive: true });
await pMap(specs, make, 6);
await writeFile(join(out, 'MANIFEST.json'), JSON.stringify({ files: specs.map((s) => ({ file: s.file, id: s.id, kind: 'clip', sync: s.audio ? { flashTime: Math.round(0.5 * s.fps) / s.fps } : null })) }, null, 1));
console.log('made', specs.length);
