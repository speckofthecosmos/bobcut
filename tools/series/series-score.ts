// Scores series ordering (orderSeries in a LosslessCut worktree's src/common/seriesOrder.ts) on a folder of clips whose
// file NAME order is the answer key. Prints numbers and clip indices only (1-based positions in name order), never file names.
//   node series-score.ts <folder> [--src <worktree>] [--seed N]
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values: opts, positionals } = parseArgs({ allowPositionals: true, options: { src: { type: 'string' }, seed: { type: 'string' } } });
const src = opts.src ?? 'merge-loop-cut';
const ffDir = process.env['LLC_FF_DIR'] ?? 'lossless-cut/ffmpeg/darwin-arm64';
const { findLoop, loopThumbWidth, loopThumbHeight, maxLoopDetectDuration } = await import(pathToFileURL(resolve(src, 'src/common/loopDetect.ts')).href); // --src is relative to the working folder
const { orderSeries } = await import(pathToFileURL(resolve(src, 'src/common/seriesOrder.ts')).href);

const folder = positionals[0];
if (!folder) { console.error('usage: series-score.ts <folder> [--src worktree] [--seed N]'); process.exit(2); }
const files = readdirSync(folder).filter((f) => /\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(f) && !f.startsWith('.')).sort();
const n = files.length;
const t0 = performance.now();

// decode like detectLoop does (src/main/ffmpeg.ts), then keep each clip's frames without its repeated loop
let loopsFound = 0;
const thumbPixels = loopThumbWidth * loopThumbHeight;
const kept = files.map((file) => {
  const path = join(folder, file);
  const probe = JSON.parse(execFileSync(`${ffDir}/ffprobe`, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate:format=duration', '-of', 'json', path]).toString());
  const [num, den] = String(probe.streams[0]?.avg_frame_rate ?? '30/1').split('/').map(Number);
  const fps = Math.min(num! / (den || 1) || 30, 60);
  const frames = new Uint8Array(execFileSync(`${ffDir}/ffmpeg`, ['-v', 'error', '-i', path, '-map', 'v:0', '-filter:v', `fps=${fps},scale=${loopThumbWidth}:${loopThumbHeight},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 }));
  const loop = Number(probe.format.duration) <= maxLoopDetectDuration ? findLoop(frames, fps) : undefined;
  if (!loop) return frames;
  loopsFound += 1;
  return Uint8Array.from((loop.ranges as [number, number][]).flatMap(([a, b]) => [...frames.subarray(a * thumbPixels, b * thumbPixels)]));
});
const decodeMs = performance.now() - t0;

// present the clips in a shuffled order, so ties can't fall back to the answer key
let state = Number(opts.seed ?? 1);
const random = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
const shuffled = files.map((_, i) => i);
for (let i = n - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!]; }
const t1 = performance.now();
const result = orderSeries(shuffled.map((i) => kept[i]!)) as { groups: number[][], joins: { from: number, to: number, cost: number, confident: boolean }[] };
const orderMs = performance.now() - t1;

const key = (i: number) => shuffled[i]! + 1; // 1-based position in name order
const isKeyPair = (from: number, to: number) => key(to) === key(from) + 1;
const within = result.joins.filter((j) => j.confident);
const splits = result.joins.filter((j) => !j.confident);
const reproduced = result.joins.filter((j) => isKeyPair(j.from, j.to)).length;

console.log(`clips ${n}, loops removed in ${loopsFound}`);
console.log(`answer-key adjacent pairs reproduced in the overall order: ${reproduced} of ${n - 1}`);
console.log(`within groups (confident joins): ${within.filter((j) => isKeyPair(j.from, j.to)).length} of ${within.length} correct`);
console.log(`across splits (closest guesses): ${splits.filter((j) => isKeyPair(j.from, j.to)).length} of ${splits.length} correct`);
console.log(`groups ${result.groups.length}, sizes ${result.groups.map((g) => g.length).join(' ')}`);
console.log(`order: ${result.groups.map((g) => g.map((i) => key(i)).join(' ')).join(' | ')}`);
splits.forEach((j) => console.log(`split after #${key(j.from)} -> #${key(j.to)}: cost ${j.cost.toFixed(1)} steps (${isKeyPair(j.from, j.to) ? 'right' : 'wrong'})`));
within.filter((j) => !isKeyPair(j.from, j.to)).forEach((j) => console.log(`WRONG confident join #${key(j.from)} -> #${key(j.to)}: cost ${j.cost.toFixed(1)} steps`));
console.log(`time: decode + loop detection ${(decodeMs / 1000).toFixed(1)} s, ordering ${(orderMs / 1000).toFixed(2)} s`);
