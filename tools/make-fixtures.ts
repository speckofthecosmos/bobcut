// Generates the shared, deterministic fixture set for LosslessCut merge e2e tests, with the bundled ffmpeg.
//   node tools/make-fixtures.ts [--out DIR] [--only matching,mixed,loops,images,big] [--force]
// Default out: fixtures. Existing files are kept unless --force; MANIFEST.json is always rewritten.
//
// Every video frame carries: a human label (top-left, e.g. "M07"), a machine-readable code (lib/code.ts) and,
// on clips with a sync marker, one all-white frame at ~0.5 s with a 60 ms 1 kHz beep starting at the same instant
// (verify-merge.ts uses the pair to measure A/V sync at each join). Audio otherwise is a quiet tone unique per clip.
import { mkdir, writeFile, access, rm, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { ffmpeg, probe, pMap, rotationOf, ffmpegPath } from './lib/ff.ts';
import { codeFilter, readCodeAt } from './lib/code.ts';

const execFileP = promisify(execFile);
const { values: args } = parseArgs({ options: { out: { type: 'string' }, only: { type: 'string' }, force: { type: 'boolean' }, jobs: { type: 'string' } } });
const outDir = args.out ?? 'fixtures';
const only = args.only?.split(',');
const jobs = Number(args.jobs ?? 4);
const font = '/System/Library/Fonts/Menlo.ttc';
const loopcutPy = 'loopcut/loopcut.py';

type Encoder = 'libx264' | 'hevc_videotoolbox';
interface AudioSpec { rate: number, channels: 1 | 2 }
interface ClipSpec {
  set: string, file: string, id: number, label: string,
  w: number, h: number, fps: number, frames: number, encoder: Encoder,
  audio: AudioSpec | null, rotation?: number, vfr?: boolean, sync: boolean, crf?: number,
}
interface LoopSpec {
  set: 'loops', file: string, id: number, label: string, periodSec: number,
  /** pieces of the base loop (seconds), played in order; ['black', frames] appends black frames */
  pieces: ([number, number] | ['black', number])[],
  expectedRanges: [number, number][] | null, note: string,
}
interface ImageSpec { set: 'images', file: string, id: number, label: string, w: number, h: number }

const exists = async (p: string) => access(p).then(() => true, () => false);
const pad = (n: number, len: number) => String(n).padStart(len, '0');
const durOf = (i: number) => 2 + ((i * 7) % 11) / 10; // 2.0 .. 3.0 s, varied so neighbours differ

// ---------- specs ----------
const matching: ClipSpec[] = Array.from({ length: 40 }, (_, k) => {
  const i = k + 1;
  return { set: 'matching', file: `matching/m${pad(i, 2)}.mp4`, id: i, label: `M${pad(i, 2)}`, w: 320, h: 180, fps: 30, frames: Math.round(durOf(i) * 30), encoder: 'libx264', audio: { rate: 48000, channels: 2 }, sync: true };
});

const geometries = [[320, 180], [180, 320], [256, 144], [360, 640], [426, 240]] as const;
const rates = [30, 25, 30, 24];
const mixed: ClipSpec[] = Array.from({ length: 40 }, (_, k) => {
  const i = k + 1;
  // x01 is the reference (same params as matching/), the rest vary
  if (i === 1) return { set: 'mixed', file: 'mixed/x01.mp4', id: 100 + i, label: 'X01', w: 320, h: 180, fps: 30, frames: Math.round(durOf(i) * 30), encoder: 'libx264', audio: { rate: 48000, channels: 2 }, sync: true };
  const [w, h] = geometries[i % geometries.length]!;
  const fr = rates[i % rates.length]!;
  const encoder: Encoder = i % 3 === 0 ? 'hevc_videotoolbox' : 'libx264';
  let audio: AudioSpec | null = { rate: 48000, channels: 2 };
  if (i % 7 === 0) audio = null;
  else if (i % 5 === 3) audio = { rate: 44100, channels: 1 };
  const spec: ClipSpec = { set: 'mixed', file: `mixed/x${pad(i, 2)}.mp4`, id: 100 + i, label: `X${pad(i, 2)}`, w, h, fps: fr, frames: Math.round(durOf(i) * fr), encoder, audio, sync: true };
  if (i === 10) Object.assign(spec, { w: 320, h: 180, encoder: 'libx264', rotation: 90 }); // stored landscape, displays portrait
  if (i === 20) Object.assign(spec, { w: 320, h: 180, fps: 30, frames: 75, encoder: 'libx264', vfr: true }); // 30 fps for 1 s, then 10 fps
  return spec;
});

const big: ClipSpec[] = Array.from({ length: 300 }, (_, k) => {
  const i = k + 1;
  return { set: 'big', file: `big/b${pad(i, 3)}.mp4`, id: 300 + i, label: `B${pad(i, 3)}`, w: 160, h: 90, fps: 30, frames: 60, encoder: 'libx264', audio: { rate: 48000, channels: 1 }, sync: true, crf: 32 };
});

// Loop recipes follow loopcut/tests/test_synthetic.sh (testsrc2 base loop, concat of trims), at 180x320 30 fps.
// expectedRanges use loopcut's convention: frame ranges [start, end) to keep, in play order.
const loops: LoopSpec[] = [
  { set: 'loops', file: 'loops/l1-loop3s-x2.mp4', id: 201, label: 'L1', periodSec: 3, pieces: [[0, 3], [0, 3]], expectedRanges: [[0, 90]], note: '3 s loop played twice from its start' },
  { set: 'loops', file: 'loops/l2-loop2s-x3.mp4', id: 202, label: 'L2', periodSec: 2, pieces: [[0, 2], [0, 2], [0, 2]], expectedRanges: [[0, 60]], note: '2 s loop played 3 times' },
  { set: 'loops', file: 'loops/l3-loop4s-x2.mp4', id: 203, label: 'L3', periodSec: 4, pieces: [[0, 4], [0, 4]], expectedRanges: [[0, 120]], note: '4 s loop played twice' },
  { set: 'loops', file: 'loops/l4-loop3s-x3.mp4', id: 204, label: 'L4', periodSec: 3, pieces: [[0, 3], [0, 3], [0, 3]], expectedRanges: [[0, 90]], note: '3 s loop played 3 times' },
  { set: 'loops', file: 'loops/l5-saved-midloop.mp4', id: 205, label: 'L5', periodSec: 3, pieces: [[1, 3], [0, 3], [0, 1.5]], expectedRanges: [[60, 90], [0, 60]], note: 'saved 1 s into a 3 s loop: plays to its end, repeats from the start, stops partway (loopcut saved_midloop)' },
  { set: 'loops', file: 'loops/l6-saved-at-start.mp4', id: 206, label: 'L6', periodSec: 3, pieces: [[0, 3], [0, 1.5], ['black', 1]], expectedRanges: [[0, 90]], note: 'the loop, 1.5 s of it again, then one black frame (loopcut saved_at_start)' },
  { set: 'loops', file: 'loops/l7-no-loop.mp4', id: 207, label: 'L7', periodSec: 6, pieces: [[0, 6]], expectedRanges: null, note: '6 s of moving pattern, never repeats' },
  { set: 'loops', file: 'loops/l8-trailing-black.mp4', id: 208, label: 'L8', periodSec: 3, pieces: [[0, 3], [0, 3], ['black', 30]], expectedRanges: [[0, 90]], note: '3 s loop twice, then 1 s of black' },
];

const images: ImageSpec[] = [
  { set: 'images', file: 'images/i1-landscape.jpg', id: 901, label: 'I1', w: 640, h: 360 },
  { set: 'images', file: 'images/i2-portrait.jpg', id: 902, label: 'I2', w: 360, h: 640 },
  { set: 'images', file: 'images/i3-landscape.png', id: 903, label: 'I3', w: 480, h: 270 },
  { set: 'images', file: 'images/i4-portrait.png', id: 904, label: 'I4', w: 270, h: 480 },
  { set: 'images', file: 'images/i5-square.jpg', id: 905, label: 'I5', w: 400, h: 400 },
];

// ---------- builders ----------
const tmpDir = join(outDir, '.tmp');
const bitexact = ['-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', '-map_metadata', '-1'];

async function makeLabel(text: string, minDim: number) {
  const p = join(tmpDir, `label-${text}-${minDim}.png`);
  if (!await exists(p)) {
    await execFileP('magick', ['-background', '#000000b0', '-fill', 'white', '-font', font, '-pointsize', String(Math.max(10, Math.round(minDim / 7))), `label: ${text} `, p]);
  }
  return p;
}

const lift = 'lutyuv=y=val*0.7+50'; // keeps the picture well above black, so letterbox bars are distinguishable
const videoCodecArgs = (encoder: Encoder, fr: number, crf = 28) => (encoder === 'libx264'
  ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-g', String(fr), '-keyint_min', String(fr), '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-profile:v', 'high']
  : ['-c:v', 'hevc_videotoolbox', '-b:v', '250k', '-g', String(fr), '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p']);

const flashFrameOf = (fr: number) => Math.round(0.5 * fr);
const toneFreq = (id: number) => 200 + (id % 50) * 12;

async function makeClip(s: ClipSpec) {
  const out = join(outDir, s.file);
  const dur = s.frames / s.fps;
  const label = await makeLabel(s.label, Math.min(s.w, s.h));
  const ff = flashFrameOf(s.fps);
  const beep = ff / s.fps;
  const lx = Math.round(s.w * 0.03);
  const ly = Math.round(s.h * 0.03);
  let vchain = `[0:v]${lift}[bg];[bg][1:v]overlay=x=${lx}:y=${ly}:shortest=1,${codeFilter(s.id, s.w, s.h)}`;
  if (s.sync) vchain += `,drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='eq(n,${ff})'`;
  if (s.vfr) vchain += `,select='lt(n,${s.fps})+not(mod(n,3))'`;
  vchain += '[v]';
  const inputs = ['-f', 'lavfi', '-i', `testsrc2=size=${s.w}x${s.h}:rate=${s.fps}:duration=${dur}`, '-loop', '1', '-framerate', String(s.fps), '-i', label];
  const maps = ['-map', '[v]'];
  if (s.audio) {
    const e = `0.05*sin(2*PI*${toneFreq(s.id)}*t)${s.sync ? `+0.8*sin(2*PI*1000*t)*between(t\\,${beep}\\,${beep + 0.06})` : ''}`;
    inputs.push('-f', 'lavfi', '-i', `aevalsrc=${s.audio.channels === 2 ? `${e}|${e}` : e}:c=${s.audio.channels === 2 ? 'stereo' : 'mono'}:s=${s.audio.rate}:d=${dur}`);
    maps.push('-map', '2:a', '-c:a', 'aac', '-b:a', s.audio.channels === 2 ? '64k' : '32k');
  }
  const tmp = s.rotation ? join(tmpDir, `rot-${s.id}.mp4`) : out;
  await ffmpeg(['-v', 'error', '-y', ...inputs, '-filter_complex', vchain, ...maps, ...videoCodecArgs(s.encoder, s.fps, s.crf),
    ...(s.vfr ? ['-fps_mode', 'vfr'] : ['-frames:v', String(s.frames)]), ...bitexact, '-movflags', '+faststart', tmp]);
  if (s.rotation) {
    await ffmpeg(['-v', 'error', '-y', '-display_rotation', String(s.rotation), '-i', tmp, '-c', 'copy', ...bitexact, '-movflags', '+faststart', out]);
  }
}

async function makeLoop(s: LoopSpec) {
  const out = join(outDir, s.file);
  const w = 180; const h = 320; const fr = 30;
  const label = await makeLabel(s.label, w);
  const base = join(tmpDir, `loopbase-${s.id}.mkv`);
  // the base loop, lossless, with label + code baked in
  await ffmpeg(['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=${fr}:duration=${s.periodSec}`, '-loop', '1', '-framerate', String(fr), '-i', label,
    '-filter_complex', `[0:v]${lift}[bg];[bg][1:v]overlay=x=5:y=10:shortest=1,${codeFilter(s.id, w, h)},format=yuv420p[v]`, '-map', '[v]', '-c:v', 'ffv1', base]);
  const inputs: string[] = [];
  const parts: string[] = [];
  let total = 0;
  s.pieces.forEach((piece, i) => {
    if (piece[0] === 'black') {
      const frames = piece[1];
      inputs.push('-f', 'lavfi', '-i', `color=black:size=${w}x${h}:rate=${fr}:duration=${frames / fr}`);
      parts.push(`[${i}:v]format=yuv420p,setpts=PTS-STARTPTS[p${i}]`);
      total += frames / fr;
    } else {
      const [a, b] = piece;
      inputs.push('-i', base);
      parts.push(`[${i}:v]trim=start=${a}:end=${b},setpts=PTS-STARTPTS[p${i}]`);
      total += b - a;
    }
  });
  const n = s.pieces.length;
  const fc = `${parts.join(';')};${s.pieces.map((_, i) => `[p${i}]`).join('')}concat=n=${n}:v=1:a=0[v]`;
  inputs.push('-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${total}`);
  await ffmpeg(['-v', 'error', '-y', ...inputs, '-filter_complex', fc, '-map', '[v]', '-map', `${n}:a`, '-ac', '2',
    ...videoCodecArgs('libx264', fr, 16), '-c:a', 'aac', '-b:a', '64k', ...bitexact, '-movflags', '+faststart', out]);
}

async function makeImage(s: ImageSpec) {
  const out = join(outDir, s.file);
  const label = await makeLabel(s.label, Math.min(s.w, s.h));
  const isJpeg = s.file.endsWith('.jpg');
  await ffmpeg(['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${s.w}x${s.h}:rate=1:duration=1`, '-i', label,
    '-filter_complex', `[0:v]${lift}[bg];[bg][1:v]overlay=x=${Math.round(s.w * 0.03)}:y=${Math.round(s.h * 0.03)},${codeFilter(s.id, s.w, s.h)}${isJpeg ? ',format=yuvj420p' : ',format=rgb24'}[v]`,
    '-map', '[v]', '-frames:v', '1', ...(isJpeg ? ['-c:v', 'mjpeg', '-q:v', '3'] : ['-c:v', 'png']), ...bitexact, '-update', '1', out]);
}

// ---------- main ----------
const want = (set: string) => !only || only.includes(set);
await mkdir(tmpDir, { recursive: true });
for (const set of ['matching', 'mixed', 'loops', 'images', 'big']) if (want(set)) await mkdir(join(outDir, set), { recursive: true });

type AnySpec = ClipSpec | LoopSpec | ImageSpec;
const all: AnySpec[] = [...matching, ...mixed, ...loops, ...images, ...big];
const todo = all.filter((s) => want(s.set));
let made = 0;
const t0 = Date.now();
await pMap(todo, async (s) => {
  const out = join(outDir, s.file);
  if (!args.force && await exists(out)) return;
  if ('pieces' in s) await makeLoop(s);
  else if (s.set === 'images') await makeImage(s as ImageSpec);
  else await makeClip(s as ClipSpec);
  made += 1;
  if (made % 50 === 0) console.log(`made ${made}/${todo.length}`);
}, jobs);
console.log(`made ${made} files in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---------- loopcut cross-check (its answers are the reference for loop-detect) ----------
const loopcutResults: Record<string, unknown> = {};
if (await exists(loopcutPy) && await exists(join(outDir, loops[0]!.file))) {
  try {
    const files = loops.map((l) => join(outDir, l.file));
    // loopcut wants ffmpeg/ffprobe on PATH: put the bundled ones first
    const { stdout } = await execFileP('python3', [loopcutPy, '--json', ...files], { env: { ...process.env, PATH: `${join(ffmpegPath, '..')}:${process.env['PATH']}` }, maxBuffer: 1 << 26 });
    const results = JSON.parse(stdout) as { loop?: { ranges?: unknown } | null }[];
    results.forEach((r, i) => { loopcutResults[loops[i]!.file] = r.loop ? r.loop.ranges ?? r.loop : null; });
  } catch (err) {
    console.warn('loopcut cross-check failed:', (err as Error).message.slice(0, 500));
  }
}

// ---------- manifest (probed truth + read-back of the burned-in code) ----------
const present: AnySpec[] = [];
for (const s of all) if (await exists(join(outDir, s.file))) present.push(s);
const entries = await pMap(present, async (s) => {
  const path = join(outDir, s.file);
  const p = await probe(path);
  const v = p.streams.find((st) => st.codec_type === 'video');
  const a = p.streams.find((st) => st.codec_type === 'audio');
  const duration = Number(p.format.duration);
  const base = { file: s.file, set: s.set, id: s.id, label: s.label };
  const probed = {
    formatDuration: duration,
    video: v && { codec: v.codec_name, profile: v.profile, width: v.width, height: v.height, pix_fmt: v.pix_fmt, r_frame_rate: v.r_frame_rate, avg_frame_rate: v.avg_frame_rate, time_base: v.time_base, duration: Number(v.duration), nb_frames: Number(v.nb_frames), rotation: rotationOf(v) },
    audio: a ? { codec: a.codec_name, sample_rate: Number(a.sample_rate), channels: a.channels, duration: Number(a.duration) } : null,
  };
  if (s.set === 'images') {
    const img = s as ImageSpec;
    const code = await readCodeAt(path, 0);
    return { ...base, kind: 'image', expected: { width: img.w, height: img.h, orientation: img.w > img.h ? 'landscape' : img.w < img.h ? 'portrait' : 'square' }, probed, codeReadBack: code?.value ?? null };
  }
  if ('pieces' in s) {
    const code = await readCodeAt(path, 0.25);
    return { ...base, kind: 'loop', note: s.note, expected: { width: 180, height: 320, fps: 30, periodSec: s.periodSec, periodFrames: s.periodSec * 30, pieces: s.pieces, expectedRanges: s.expectedRanges, frames: Math.round(duration * 30) }, loopcut: s.file in loopcutResults ? loopcutResults[s.file] : 'not run', probed, codeReadBack: code?.value ?? null };
  }
  const c = s as ClipSpec;
  const dur = c.frames / c.fps;
  const ff = flashFrameOf(c.fps);
  const code = await readCodeAt(path, Math.min(dur / 2 + 0.2, dur - 0.2));
  return {
    ...base,
    kind: 'clip',
    expected: {
      container: 'mp4', encoder: c.encoder, codec: c.encoder === 'libx264' ? 'h264' : 'hevc', width: c.w, height: c.h,
      displayWidth: c.rotation === 90 || c.rotation === 270 ? c.h : c.w, displayHeight: c.rotation === 90 || c.rotation === 270 ? c.w : c.h,
      fps: c.fps, frames: c.vfr ? undefined : c.frames, vfr: Boolean(c.vfr), rotation: c.rotation ?? 0, duration: dur,
      audio: c.audio, deterministicBytes: c.encoder === 'libx264',
    },
    sync: c.sync ? { flashFrame: ff, flashTime: ff / c.fps, beepTime: ff / c.fps, beepFreq: 1000, beepMs: 60, toneFreq: c.audio ? toneFreq(c.id) : null } : null,
    probed,
    codeReadBack: code?.value ?? null,
  };
}, 8);

const bad = entries.filter((e) => e.codeReadBack !== e.id);
const manifest = {
  generatedBy: 'tools/make-fixtures.ts',
  ffmpeg: ffmpegPath,
  codeFormat: 'see tools/lib/code.ts (4x4 grid, 10-bit id + 2 check bits)',
  idRanges: { matching: '1-40', mixed: '101-140', loops: '201-208', big: '301-600', images: '901-905' },
  sets: Object.fromEntries(['matching', 'mixed', 'loops', 'images', 'big'].map((set) => {
    const es = entries.filter((e) => e.set === set);
    return [set, { count: es.length, totalDuration: Math.round(es.reduce((acc, e) => acc + (e.kind === 'image' ? 0 : e.probed.formatDuration), 0) * 1000) / 1000 }];
  })),
  files: entries,
};
await writeFile(join(outDir, 'MANIFEST.json'), `${JSON.stringify(manifest, null, 1)}\n`);
await rm(tmpDir, { recursive: true, force: true });
console.log(`MANIFEST.json: ${entries.length} files; code read-back failures: ${bad.length}${bad.length ? ` (${bad.map((b) => b.file).join(', ')})` : ''}`);
for (const l of loops) if (l.file in loopcutResults) console.log(`loopcut ${l.file}: got ${JSON.stringify(loopcutResults[l.file])}, expected ${JSON.stringify(l.expectedRanges)}`);
const dirs = await readdir(outDir);
console.log('sets present:', dirs.filter((d) => !d.startsWith('.') && d !== 'MANIFEST.json').join(', '));
if (bad.length) process.exitCode = 1;
