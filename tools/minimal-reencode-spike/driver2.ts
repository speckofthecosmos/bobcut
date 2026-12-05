// Replicates the new reencodeConcatFiles (+ concatFiles' command) outside Electron with the real pure builder.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pMap from '../../merge-reencode/node_modules/p-map/index.js';
import { getConcatInput, getConcatProblems, getConcatReencodeInputArgs, getConcatReencodeOutputArgs, getConcatReencodePlan, getConcatReencodeTarget, getConcatReferenceIndex, getConcatSegment } from '../../merge-reencode/src/renderer/src/util/concat';
import { getRealVideoStreams } from '../../merge-reencode/src/renderer/src/util/streams';

const FF = 'merge-reencode/ffmpeg/darwin-arm64/';
const [fixDir, outPath, outFormat = 'mp4'] = process.argv.slice(2);
const lossy = process.env['LOSSY'];
const encOverride = process.env['ENC']; // e.g. h264_videotoolbox, to compare encoders
const paths = readdirSync(fixDir!).filter((f) => /\.(mp4|mov)$/.test(f)).sort().map((f) => join(fixDir!, f));
const files = paths.map((path) => ({ path, ffprobeMeta: JSON.parse(execFileSync(FF + 'ffprobe', ['-of', 'json', '-show_chapters', '-show_format', '-show_entries', 'stream', '-i', path, '-hide_banner'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()) }));
const entries = files.map((f) => [f.path, f] as const);
const referenceIndex = getConcatReferenceIndex(entries);
const problems = getConcatProblems(entries, referenceIndex);
const plan = getConcatReencodePlan({ files: entries, problems, referenceIndex, outFormat, lossyMode: lossy != null });
const inputs = files.map((f) => getConcatInput(f));
const ref = [files[referenceIndex]!, ...files].find((f) => getRealVideoStreams(f.ffprobeMeta.streams).length > 0)!;
const [vs] = getRealVideoStreams(ref.ffprobeMeta.streams);
const mapVideoCodec = (codec: string) => ({ av1: 'libsvtav1' }[codec] ?? codec);
const codec = encOverride ?? (plan.reencodeAll ? (lossy ?? mapVideoCodec(vs!.codec_name)) : 'libx264');
const target = getConcatReencodeTarget({ inputs: [inputs[referenceIndex]!, ...inputs], videoEncoder: { codec, bitrate: Math.floor(parseInt(vs!.bit_rate!, 10) * 1.2) } });
const reencodeIndexes = inputs.flatMap((input, i) => (plan.reencodeAll || plan.reencodePaths.includes(input.path) ? [i] : []));
const segs = inputs.map((input) => getConcatSegment({ input, target }).duration);
const total = segs.reduce((a, b) => a + b, 0); const reDur = reencodeIndexes.reduce((a, i) => a + segs[i]!, 0);
console.log(JSON.stringify({ reference: paths[referenceIndex]!.split('/').pop(), reencodeAll: plan.reencodeAll, reason: plan.reencodeAll ? plan.reason : undefined, reencoded: reencodeIndexes.length, of: inputs.length, reencodedPct: Math.round(100 * reDur / total) }));
const run = (args: string[], stdin?: string) => new Promise<void>((res, rej) => { const p = spawn(FF + 'ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] }); let e = ''; p.stderr.on('data', (d) => { e += d; }); if (stdin) p.stdin.write(stdin); p.stdin.end(); p.on('close', (c) => (c === 0 ? res() : rej(new Error(e.slice(-1500))))); });
const tmp = outPath + '-tmp'; rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp);
const t0 = Date.now();
const done = new Map(await pMap(reencodeIndexes, async (i) => {
  const o = join(tmp, String(i).padStart(5, '0') + (plan.reencodeAll ? '.mkv' : '.mp4'));
  const args = getConcatReencodeInputArgs({ input: inputs[i]!, target, outPath: o, matchReference: plan.reencodeAll ? undefined : plan.matchReference });
  if (i === reencodeIndexes[0]) console.log('first re-encode cmd: ffmpeg', args.join(' '));
  await run(args); return [i, o] as const;
}, { concurrency: 2 }));
const t1 = Date.now();
const list = inputs.map((input, i) => done.get(i) ?? input.path);
const finalArgs = ['-hide_banner', '-f', 'concat', '-safe', '0', '-protocol_whitelist', 'file,pipe,fd', '-i', '-', ...getConcatReencodeOutputArgs(target, { resyncAudio: !plan.reencodeAll, outFormat }), ...(['mp4', 'mov'].includes(outFormat) ? ['-movflags', '+faststart'] : []), '-ignore_unknown', '-f', outFormat, '-y', outPath!];
console.log('final cmd: ffmpeg', finalArgs.join(' '));
await run(finalArgs, list.map((p) => "file 'file:" + p + "'").join('\n'));
rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify({ reencodeSec: (t1 - t0) / 1000, finalSec: (Date.now() - t1) / 1000 }));
