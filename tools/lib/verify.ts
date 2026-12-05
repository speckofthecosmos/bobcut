// Checks a merged output against its ordered inputs (fixtures from make-fixtures.ts, or any clips carrying the code from lib/code.ts).
// Checks: clean decode, duration, stream params, order of the burned-in codes, timestamp gaps, and A/V sync at each clip's flash/beep marker.
import { readFile, access } from 'node:fs/promises';
import { resolve, relative, extname } from 'node:path';
import { ffmpegBuffer, ffmpeg, probe, run, ffprobePath, fps as parseFps, rotationOf } from './ff.ts';
import type { Probe } from './ff.ts';
import { readCode, parsePgm, readCodeAt } from './code.ts';

export const fixturesDir = resolve('fixtures'); // absolute: the app opens these paths from its own cwd, the worktree
const imageExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.bmp', '.tif', '.tiff']);

export interface Check { name: string, ok: boolean, detail: string }
export interface VerifyOptions {
  output: string,
  inputs: string[],
  /** seconds each still image is held (for merges that include images) */
  imageDuration?: number,
  /** override the expected total duration (e.g. when loops are dropped) */
  expectDuration?: number,
  durationTolerance?: number,
  syncTolerance?: number,
  /** frames per second sampled when scanning the output for codes */
  scanFps?: number,
  /** names of checks whose failure is expected (reported, but don't fail the run) */
  allowFail?: string[],
  /** write a contact sheet PNG here: one frame per second (fewer for long outputs), 10 per row, labels readable */
  contactSheet?: string,
}

interface ManifestEntry { file: string, id: number, kind: string, sync?: { flashTime: number } | null }
let manifestPromise: Promise<Map<string, ManifestEntry>> | undefined;
async function manifest() {
  manifestPromise ??= (async () => {
    const map = new Map<string, ManifestEntry>();
    try {
      const m = JSON.parse(await readFile(`${fixturesDir}/MANIFEST.json`, 'utf8')) as { files: ManifestEntry[] };
      for (const f of m.files) map.set(resolve(fixturesDir, f.file), f);
    } catch { /* no manifest: everything is read from the files */ }
    return map;
  })();
  return manifestPromise;
}

interface InputInfo { path: string, isImage: boolean, id: number | undefined, duration: number, hasAudio: boolean, hasVideo: boolean, flashTime: number | undefined, probe: Probe }

async function inputInfo(path: string, imageDuration: number): Promise<InputInfo> {
  const abs = resolve(path);
  const isImage = imageExts.has(extname(abs).toLowerCase());
  const p = await probe(abs);
  const m = (await manifest()).get(abs);
  const hasAudio = p.streams.some((s) => s.codec_type === 'audio');
  const hasVideo = p.streams.some((s) => s.codec_type === 'video');
  const duration = isImage ? imageDuration : Number(p.format.duration);
  let id = m?.id;
  if (id == null && hasVideo) id = (await readCodeAt(abs, isImage ? 0 : Math.min(duration / 2 + 0.2, Math.max(0, duration - 0.2))))?.value;
  return { path: abs, isImage, id, duration, hasAudio, hasVideo, flashTime: m ? m.sync?.flashTime : undefined, probe: p };
}

/** Decodes the whole output once at scanFps and reads the code in each sampled frame */
async function scanCodes(file: string, scanFps: number) {
  // a broken merge can change resolution mid-stream; ffmpeg then rebuilds the filters, which is fine here (each PGM carries its own size)
  const scale = "scale=w='if(lt(iw,ih),180,-2)':h='if(lt(iw,ih),-2,180)':flags=area";
  const { stdout } = await ffmpegBuffer(['-v', 'error', '-i', file, '-an', '-vf', `fps=${scanFps},${scale},format=gray`, '-c:v', 'pgm', '-f', 'image2pipe', '-']).catch((e: Error) => {
    // decode errors on broken files still leave usable frames on stdout
    const m = e as Error & { stdout?: Buffer };
    return { stdout: m.stdout ?? Buffer.alloc(0) };
  });
  const samples: { t: number, id: number | undefined }[] = [];
  let pos = 0; let k = 0;
  while (pos < stdout.length) {
    const g = parsePgm(stdout.subarray(pos));
    const headerLen = (g.data.byteOffset - stdout.subarray(pos).byteOffset);
    pos += headerLen + g.w * g.h;
    samples.push({ t: k / scanFps, id: readCode(g)?.value });
    k += 1;
  }
  return samples;
}

/** Per-frame pts and mean luma of the output's video (for flashes, gaps and frame count). `crop`: measure only that part of the frame */
async function videoFrames(file: string, crop?: string) {
  const { stderr } = await ffmpeg(['-v', 'info', '-i', file, '-an', '-vf', `${crop != null ? `${crop},` : ''}scale=64:-2,showinfo`, '-f', 'null', '-']).catch((e: Error) => ({ stderr: e.message }));
  const frames: { t: number, mean: number }[] = [];
  for (const m of stderr.matchAll(/pts_time:\s*([-\d.e]+).*?mean:\[(\d+)/g)) frames.push({ t: Number(m[1]), mean: Number(m[2]) });
  return frames;
}

function findFlashes(frames: { t: number, mean: number }[]) {
  const flashes: number[] = [];
  for (let i = 0; i < frames.length; i += 1) {
    const window = frames.slice(Math.max(0, i - 8), i + 9).map((f) => f.mean).sort((a, b) => a - b);
    const median = window[Math.floor(window.length / 2)]!;
    if (frames[i]!.mean - median > 40 && (flashes.length === 0 || frames[i]!.t - flashes[flashes.length - 1]! > 0.3)) flashes.push(frames[i]!.t);
  }
  return flashes;
}

/**
 * Beep onsets in the output's audio. byTimestamps: place audio by its packet timestamps (aresample async drops samples
 * that overlap earlier ones and fills gaps), i.e. what the file's timing says. Otherwise every decoded sample is laid
 * end to end, i.e. what a player that plays all samples back-to-back would output.
 */
async function findBeeps(file: string, byTimestamps: boolean) {
  const rate = 16000;
  const { stdout } = await ffmpegBuffer(['-v', 'error', '-i', file, '-vn', ...(byTimestamps ? ['-af', 'aresample=async=1:min_hard_comp=0.01'] : []), '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'])
    .catch((e: Error & { stdout?: Buffer }) => ({ stdout: e.stdout ?? Buffer.alloc(0) }));
  const beeps: number[] = [];
  const n = Math.floor(stdout.length / 2);
  for (let i = 0; i < n; i += 1) {
    if (Math.abs(stdout.readInt16LE(i * 2)) > 0.3 * 32768) {
      const t = i / rate;
      if (beeps.length === 0 || t - beeps[beeps.length - 1]! > 0.3) beeps.push(t);
    }
  }
  return beeps;
}

/** Audio packets whose pts is less than 1 ms after the previous one (e.g. un-trimmed AAC priming packets crammed in at a join) */
async function crammedAudioPackets(file: string) {
  const { stdout } = await run(ffprobePath, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file]).catch(() => ({ stdout: '' }));
  const pts = stdout.split('\n').filter((l) => l.trim()).map((l) => Number.parseFloat(l)).filter((x) => Number.isFinite(x));
  const at: number[] = [];
  // skip the stream's own start (the first clip's priming packet is normal there)
  for (let k = 1; k < pts.length; k += 1) if (pts[k - 1]! > 0.05 && pts[k]! - pts[k - 1]! < 0.001) at.push(r3(pts[k]!));
  return { count: at.length, at: at.slice(0, 10), packets: pts.length };
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

export async function verifyMerge(opts: VerifyOptions) {
  const { output, imageDuration = 3, durationTolerance, syncTolerance = 0.045, scanFps = 4, allowFail = [] } = opts;
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
  await access(output);
  const inputs = await Promise.all(opts.inputs.map(async (p) => inputInfo(p, imageDuration)));
  const out = await probe(output);
  const vStreams = out.streams.filter((s) => s.codec_type === 'video' && s.codec_name !== 'mjpeg' && s.codec_name !== 'png');
  const aStreams = out.streams.filter((s) => s.codec_type === 'audio');
  const v = vStreams[0];
  const a = aStreams[0];
  const outDuration = Number(out.format.duration);

  // 1. clean decode
  const { stderr: decodeErr } = await ffmpeg(['-v', 'error', '-i', output, '-f', 'null', '-']).catch((e: Error) => ({ stderr: e.message }));
  const errLines = decodeErr.split('\n').filter((l) => l.trim());
  add('decode', errLines.length === 0, errLines.length === 0 ? 'ffmpeg -v error decode: no errors' : `${errLines.length} error line(s), first: ${errLines.slice(0, 3).join(' | ')}`);

  // 2. duration
  const expected = opts.expectDuration ?? inputs.reduce((acc, i) => acc + i.duration, 0);
  const tol = durationTolerance ?? 0.1 + 0.05 * inputs.length;
  add('duration', Math.abs(outDuration - expected) <= tol, `output ${r3(outDuration)} s, expected ${r3(expected)} s (sum of inputs${opts.expectDuration != null ? ', overridden' : ''}), diff ${r3(outDuration - expected)} s, tolerance ±${r3(tol)} s`);

  // 3. stream params
  const anyAudio = inputs.some((i) => i.hasAudio);
  const streamDesc = out.streams.map((s) => (s.codec_type === 'video'
    ? `#${s.index} video ${s.codec_name} ${s.profile ?? ''} ${s.width}x${s.height} ${s.pix_fmt} r=${s.r_frame_rate} avg=${s.avg_frame_rate} tb=${s.time_base} rot=${rotationOf(s)} dur=${s.duration}`
    : `#${s.index} ${s.codec_type} ${s.codec_name ?? ''} ${s.sample_rate ? `${s.sample_rate} Hz ${s.channels} ch ${s.channel_layout ?? ''}` : ''} dur=${s.duration}`)).join('; ');
  const paramProblems: string[] = [];
  if (vStreams.length !== 1) paramProblems.push(`${vStreams.length} video streams`);
  if (anyAudio && aStreams.length !== 1) paramProblems.push(`${aStreams.length} audio streams (inputs have audio)`);
  if (v && a && Math.abs(Number(v.duration) - Number(a.duration)) > 0.25) paramProblems.push(`video ${r3(Number(v.duration))} s vs audio ${r3(Number(a.duration))} s`);
  add('streams', paramProblems.length === 0, `${paramProblems.length ? `${paramProblems.join('; ')} -- ` : ''}${streamDesc}`);

  // 4. order: scan the output's codes, collapse runs, compare with the inputs' ids
  const samples = v ? await scanCodes(output, scanFps) : [];
  const runs: { id: number, start: number, end: number, n: number }[] = [];
  for (const s of samples) {
    if (s.id == null) continue;
    const last = runs[runs.length - 1];
    if (last && last.id === s.id) { last.end = s.t; last.n += 1; } else runs.push({ id: s.id, start: s.t, end: s.t, n: 1 });
  }
  const observed = runs.filter((r) => r.n >= 1).map((r) => r.id);
  const expectedIds = inputs.filter((i) => i.hasVideo).map((i) => i.id);
  const unreadable = samples.filter((s) => s.id == null).length;
  let orderOk = observed.length === expectedIds.length && observed.every((id, k) => id === expectedIds[k]);
  let firstDiff = -1;
  for (let k = 0; k < Math.max(observed.length, expectedIds.length); k += 1) if (observed[k] !== expectedIds[k]) { firstDiff = k; break; }
  if (!v) orderOk = false;
  add('order', orderOk, `${observed.length} clips seen, ${expectedIds.length} expected; ${unreadable}/${samples.length} sampled frames had no readable code${firstDiff >= 0 ? `; first difference at position ${firstDiff + 1}: saw ${observed[firstDiff] ?? 'nothing'}, expected ${expectedIds[firstDiff] ?? 'nothing'}` : ''}`);

  // 5. timestamps: monotonic, no big gaps, frame count
  const frames = v ? await videoFrames(output) : [];
  let backwards = 0; let maxGap = 0; let maxGapAt = 0;
  const nominal = 1 / (parseFps(v?.r_frame_rate) || 30);
  for (let k = 1; k < frames.length; k += 1) {
    const d = frames[k]!.t - frames[k - 1]!.t;
    if (d <= 0) backwards += 1;
    if (d > maxGap) { maxGap = d; maxGapAt = frames[k - 1]!.t; }
  }
  const gapLimit = Math.max(0.12, 3.5 * nominal);
  add('timestamps', frames.length > 0 && backwards === 0 && maxGap <= gapLimit, `${frames.length} frames decoded, ${backwards} non-increasing pts, largest gap ${r3(maxGap)} s at ${r3(maxGapAt)} s (limit ${r3(gapLimit)} s)`);

  // 6. A/V sync at each clip's flash/beep marker, measured two ways (see findBeeps)
  // A clip letterboxed or pillarboxed into a merge of another shape has black bars around its white flash frame, which can keep the
  // whole-frame jump under the threshold; so flashes are also looked for in the centre quarter of the frame, which is picture then.
  // (The centre alone misses some: it holds the clip code, which is mostly white for some ids.)
  const centreFlashes = v ? findFlashes(await videoFrames(output, 'crop=iw/4:ih/4')) : [];
  const flashes = [...findFlashes(frames), ...centreFlashes].sort((a, b) => a - b).filter((t, k, all) => k === 0 || t - all[k - 1]! > 0.3);
  const videoInputs = inputs.filter((i) => i.hasVideo && !i.isImage);
  const expectedMarkers = inputs.filter((i) => i.hasVideo && i.hasAudio && !i.isImage && i.flashTime != null).length;
  const syncPairs: Record<string, { flash: number, beep: number | null, offsetMs: number | null }[]> = {};
  for (const [name, byTimestamps] of [['av-sync', true], ['av-sync-samples', false]] as const) {
    const beeps = a ? await findBeeps(output, byTimestamps) : [];
    // When every video input has audio and the counts agree, pair the k-th flash with the k-th beep (exact at any drift).
    // Otherwise, in order: each flash takes the first unused beep from 0.3 s before it to 1.8 s after it (markers are >= 2 s
    // apart, so drift up to ~1.8 s still pairs with the right clip; a clip without audio leaves its flash unpaired).
    const ordinal = flashes.length === beeps.length && flashes.length === videoInputs.length && videoInputs.every((i) => i.hasAudio);
    let nextBeep = 0;
    const pairs = flashes.map((f, k) => {
      let b: number | undefined;
      if (ordinal) b = beeps[k];
      else {
        while (nextBeep < beeps.length && beeps[nextBeep]! < f - 0.3) nextBeep += 1;
        b = nextBeep < beeps.length && beeps[nextBeep]! <= f + 1.8 ? beeps[nextBeep++] : undefined;
      }
      return { flash: r3(f), beep: b == null ? null : r3(b), offsetMs: b == null ? null : Math.round((b - f) * 1000) };
    });
    syncPairs[name] = pairs;
    const measured = pairs.filter((p) => p.offsetMs != null);
    const worst = measured.reduce((m, p) => Math.max(m, Math.abs(p.offsetMs!)), 0);
    const syncOk = measured.length > 0 && worst <= syncTolerance * 1000 && measured.length >= expectedMarkers;
    const firstBad = measured.find((p) => Math.abs(p.offsetMs!) > syncTolerance * 1000);
    add(name, syncOk, `${byTimestamps ? 'audio placed by its timestamps' : 'every decoded audio sample played back-to-back'}: ${flashes.length} flashes, ${beeps.length} beeps, ${measured.length} paired (${expectedMarkers} expected from inputs with audio, ${ordinal ? 'paired by order' : 'paired by time window'}); worst offset ${worst} ms (tolerance ${Math.round(syncTolerance * 1000)} ms); offsets first ${measured[0]?.offsetMs ?? '-'} ms, last ${measured[measured.length - 1]?.offsetMs ?? '-'} ms (positive = audio late)${firstBad ? `; first over tolerance at ${firstBad.flash} s: ${firstBad.offsetMs} ms` : ''}`);
  }
  if (a) {
    const crammed = await crammedAudioPackets(output);
    add('audio-pts', crammed.count === 0, `${crammed.count} of ${crammed.packets} audio packets start <1 ms after the previous one${crammed.count ? ` (at ${crammed.at.join(', ')} s${crammed.count > 10 ? ', ...' : ''}): extra samples that a back-to-back player plays, shifting the audio after each` : ''}`);
  }

  if (opts.contactSheet && v) {
    const every = Math.max(1, Math.ceil(outDuration / 200));
    const n = Math.ceil(outDuration / every);
    await ffmpeg(['-v', 'error', '-y', '-reinit_filter', '0', '-i', output, '-an', '-vf', `fps=1/${every},scale=128:72:force_original_aspect_ratio=decrease:eval=frame,pad=128:72:(ow-iw)/2:(oh-ih)/2,tile=10x${Math.ceil(n / 10)}:padding=2`, '-frames:v', '1', opts.contactSheet]).catch((e: Error) => add('contact-sheet', false, e.message.slice(0, 300)));
  }

  const effective = checks.map((c) => ({ ...c, allowedToFail: !c.ok && allowFail.includes(c.name) }));
  const ok = effective.every((c) => c.ok || c.allowedToFail);
  return {
    ok,
    output,
    outputProbe: { duration: outDuration, size: Number(out.format.size), format: out.format.format_name, streams: streamDesc },
    inputs: inputs.map((i) => ({ path: relative(fixturesDir, i.path).startsWith('..') ? i.path : relative(fixturesDir, i.path), id: i.id, duration: r3(i.duration), audio: i.hasAudio })),
    checks: effective,
    order: { observed, expected: expectedIds, runs: runs.map((r) => ({ id: r.id, from: r3(r.start), to: r3(r.end) })) },
    sync: syncPairs,
    contactSheet: opts.contactSheet,
  };
}

export function formatReport(rep: Awaited<ReturnType<typeof verifyMerge>>) {
  const lines = [`${rep.ok ? 'PASS' : 'FAIL'} ${rep.output}`];
  for (const c of rep.checks) lines.push(`  ${c.ok ? 'ok  ' : c.allowedToFail ? 'xfail' : 'FAIL'} ${c.name.padEnd(10)} ${c.detail}`);
  return lines.join('\n');
}
