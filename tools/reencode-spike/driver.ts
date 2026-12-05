// Replicates reencodeConcatFiles + concatFiles (useFfmpegOperations.ts) outside Electron, using the real builder.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pMap from '../../merge-reencode/node_modules/p-map/index.js';
import { getConcatInput, getConcatReencodeInputArgs, getConcatReencodeOutputArgs, getConcatReencodeTarget, getConcatSegment, getConcatProblems } from '../../merge-reencode/src/renderer/src/util/concat';
import { getRealVideoStreams } from '../../merge-reencode/src/renderer/src/util/streams';
import { parseFfmpegProgressLine } from '../../merge-reencode/src/main/progress';

const FF = 'merge-reencode/ffmpeg/darwin-arm64/';
const [fixDir, outPath, concurrencyStr, extra] = process.argv.slice(2);
const concurrency = Number(concurrencyStr ?? 2);
const paths = readdirSync(fixDir!).filter((f) => f.endsWith('.mp4')).sort().map((f) => join(fixDir!, f));
// same ffprobe args as readFileFfprobeMeta
const files = paths.map((path) => ({ path, ffprobeMeta: JSON.parse(execFileSync(FF + 'ffprobe', ['-of', 'json', '-show_chapters', '-show_format', '-show_entries', 'stream', '-i', path, '-hide_banner'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()) }));
const problems = getConcatProblems(files.map((f) => [f.path, f] as const));
console.log('files', files.length, 'with problems', Object.keys(problems).length, 'rotation problems', Object.values(problems).flat().filter((p) => p.type === 'parameter_mismatch' && p.key === 'rotation').length, 'missing', Object.values(problems).flat().filter((p) => p.type === 'missing').length);

const inputs = files.map((f) => getConcatInput(f));
// getCodecParams (smartcut.ts): mapVideoCodec(codec_name), bitrate * 1.2
const ref = files.find((f) => getRealVideoStreams(f.ffprobeMeta.streams).length > 0)!;
const [vs] = getRealVideoStreams(ref.ffprobeMeta.streams);
const mapVideoCodec = (codec: string) => ({ av1: 'libsvtav1' }[codec] ?? codec);
const videoEncoder = { codec: process.env['LOSSY'] ?? mapVideoCodec(vs!.codec_name), bitrate: Math.floor(Math.floor(parseInt(vs!.bit_rate!, 10) * 1.2)) };
const target = getConcatReencodeTarget({ inputs, videoEncoder });
console.log('target', JSON.stringify(target));

function run(args: string[], duration: number | undefined, onProgress: (p: number) => void, stdin?: string) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(FF + 'ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let buf = ''; let all = '';
    p.stderr.on('data', (d) => { const s = d.toString(); all += s; buf += s; const lines = buf.split(/[\r\n]/); buf = lines.pop()!; for (const line of lines) { try { const pr = parseFfmpegProgressLine({ line, duration }); if (pr != null) onProgress(pr); } catch (err) { parseErrors += 1; } } });
    if (stdin != null) { p.stdin.write(stdin); }
    p.stdin.end();
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(all.slice(-2000)))));
  });
}

let parseErrors = 0;
const t0 = Date.now();
const segmentDurations = inputs.map((input) => getConcatSegment({ input, target }).duration);
const totalDuration = segmentDurations.reduce((a, b) => a + b, 0);
const progresses = inputs.map(() => 0);
const progressLog: number[] = [];
const onProgress = (p: number) => { progressLog.push(p); };
const tmpDir = join(outPath + '-tmp'); rmSync(tmpDir, { recursive: true, force: true }); mkdirSync(tmpDir);
const tmpPaths = await pMap(inputs, async (input, i) => {
  const tmpPath = join(tmpDir, String(i).padStart(5, '0') + '.mkv');
  const ffmpegArgs = getConcatReencodeInputArgs({ input, target, outPath: tmpPath });
  if (i === 0 || i === 6) console.log('ffmpeg', ffmpegArgs.map((a) => (/[^\w/.:-]/.test(a) ? "'" + a + "'" : a)).join(' '));
  await run(ffmpegArgs, segmentDurations[i], (progress) => { progresses[i] = progress; onProgress((progresses.reduce((a, p, j) => a + p * segmentDurations[j]!, 0) / totalDuration) * 0.9); });
  return tmpPath;
}, { concurrency });
const t1 = Date.now();
// concatFiles args (preserveMetadataOnMerge/chapters optional via EXTRA=meta)
const withMeta = extra === 'meta';
const ffmpegArgs = [
  '-hide_banner',
  '-f', 'concat', '-safe', '0', '-protocol_whitelist', 'file,pipe,fd', '-i', '-',
  ...(withMeta ? ['-i', files[0]!.path] : []),
  ...getConcatReencodeOutputArgs(target),
  ...(withMeta ? ['-map_metadata', '1'] : []),
  '-movflags', '+faststart',
  '-ignore_unknown',
  '-f', 'mp4', '-y', outPath!,
];
console.log('final ffmpeg', ffmpegArgs.join(' '));
const concatTxt = tmpPaths.map((file) => "file 'file:" + file.replaceAll("'", "'\\''") + "'").join('\n');
await run(ffmpegArgs, totalDuration, (p) => onProgress(0.9 + p * 0.1), concatTxt);
rmSync(tmpDir, { recursive: true, force: true });
const mono = progressLog.every((p, i) => i === 0 || p >= progressLog[i - 1]! - 0.02);
console.log('convert wall s', (t1 - t0) / 1000, 'final wall s', (Date.now() - t1) / 1000, 'progress updates', progressLog.length, 'max', Math.max(...progressLog).toFixed(3), 'roughly monotonic', mono, 'total expected', totalDuration.toFixed(3), 'progress parse errors (app logs and ignores these)', parseErrors);
