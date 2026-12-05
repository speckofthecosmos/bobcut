// Minimal re-encode spike: copy matching files, re-encode odd ones to the reference's params, join with the concat demuxer.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { getConcatInput, getConcatReencodeInputArgs, getConcatReencodeTarget } from '../../merge-reencode/src/renderer/src/util/concat';

const FF = 'merge-reencode/ffmpeg/darwin-arm64/';
const M = '/tmp/bobcut-scratch/min';
const [set, ...variantArgs] = process.argv.slice(2);
const dir = join(M, 'fix', set!);
const paths = readdirSync(dir).filter((f) => f.endsWith('.mp4') && !f.includes('.rot.')).sort().map((f) => join(dir, f));

const ffmpeg = (args: string[], input?: string) => {
  const r = spawnSync(FF + 'ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', ...args], { input, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}\n${r.stderr}`);
  return r.stderr;
};
const probeJson = (p: string) => JSON.parse(execFileSync(FF + 'ffprobe', ['-v', 'error', '-of', 'json', '-show_format', '-show_streams', '-show_data', p]).toString());
const hexOf = (dump: string | undefined) => (dump ?? '').split('\n').map((l) => l.slice(10, 50).replaceAll(' ', '')).join('');

const files = paths.map((path) => {
  const j = probeJson(path);
  const v = j.streams.find((s: any) => s.codec_type === 'video');
  const a = j.streams.find((s: any) => s.codec_type === 'audio');
  const rot = v?.side_data_list?.find((d: any) => d.rotation != null)?.rotation ?? 0;
  const vsig = v ? [v.codec_name, v.width, v.height, v.pix_fmt, v.profile, v.level, v.r_frame_rate, v.time_base, rot, hexOf(v.extradata)].join('|') : 'none';
  const asig = a ? [a.codec_name, a.sample_rate, a.channels, a.sample_fmt, a.profile].join('|') : 'none';
  return { path, j, v, a, vsig, asig, sig: `${vsig}#${asig}`, duration: Number(j.format.duration) };
});
// reference = format with the largest total duration
const byDur = new Map<string, number>();
for (const f of files) byDur.set(f.sig, (byDur.get(f.sig) ?? 0) + f.duration);
const refSig = [...byDur.entries()].sort((x, y) => y[1] - x[1])[0]![0];
const ref = files.find((f) => f.sig === refSig)!;
const copied = files.map((f) => f.sig === refSig);
const total = files.reduce((s, f) => s + f.duration, 0);
const copiedDur = files.reduce((s, f, i) => s + (copied[i] ? f.duration : 0), 0);
console.log(JSON.stringify({ set, ref: basename(ref.path), copied: copied.filter(Boolean).length, odd: files.length - copied.filter(Boolean).length, copiedPct: Math.round(100 * copiedDur / total) }));

const rv = ref.v; const ra = ref.a;
const profile = ({ High: 'high', Main: 'main', Baseline: 'baseline', 'Constrained Baseline': 'baseline' } as Record<string, string>)[rv.profile] ?? 'high';
const refBitrate = Math.floor(Number(rv.bit_rate) * 1.2);
// target = reference params (coded size, fps, pix_fmt), via the branch's builder
const refInput = getConcatInput({ path: ref.path, ffprobeMeta: ref.j });
const target = getConcatReencodeTarget({ inputs: [{ ...refInput, video: { ...refInput.video!, rotation: 0 } }], videoEncoder: { codec: 'X', bitrate: refBitrate } });

type OddEnc = 'x264' | 'x264sps' | 'x264spsinband' | 'vt' | 'hevcvt' | 'all';
function oddVideoArgs(enc: OddEnc) {
  switch (enc) {
    case 'x264': return ['-c:v', 'libx264', '-profile:v', profile, '-level', String(rv.level), ...(rv.has_b_frames === 0 ? ['-bf', '0'] : []), '-b:v', String(refBitrate)];
    case 'x264sps': case 'x264spsinband': return ['-c:v', 'libx264', '-profile:v', profile, '-level', String(rv.level), ...(rv.has_b_frames === 0 ? ['-bf', '0'] : []), '-x264-params', 'sps-id=1', '-b:v', String(refBitrate), ...(enc === 'x264spsinband' ? ['-bsf:v', 'dump_extra=freq=keyframe'] : [])];
    case 'vt': return ['-c:v', 'h264_videotoolbox', '-profile:v', profile, '-b:v', String(Math.floor(Number(rv.bit_rate))), '-g', '30'];
    case 'hevcvt': return ['-c:v', 'hevc_videotoolbox', '-b:v', String(Math.floor(Number(rv.bit_rate))), '-g', '30', '-tag:v', 'hvc1'];
    default: throw new Error(enc);
  }
}
const timescale = rv.time_base.split('/')[1];
function makeOdd(enc: OddEnc, i: number, all = false) {
  const out = join(M, 'tmp', `${set}-${enc}${all ? '-all' : ''}-${i}.mp4`);
  if (existsSync(out)) return out;
  const input = getConcatInput({ path: files[i]!.path, ffprobeMeta: files[i]!.j });
  const args = getConcatReencodeInputArgs({ input, target, outPath: out });
  const fi = args.indexOf('-filter_complex');
  const pre = args.slice(0, fi + 2);
  const maps = ['-map', '[v]', ...(ra ? ['-map', '[a]'] : [])];
  ffmpeg([...pre.slice(1), ...maps, ...oddVideoArgs(enc), ...(ra ? ['-c:a', 'aac', '-b:a', String(ra.bit_rate)] : []), '-video_track_timescale', timescale, '-f', 'mp4', '-y', out]);
  return out;
}

const variants = variantArgs.length ? variantArgs : ['L', 'B1', 'B2', 'B2n', 'B2nc', 'B2nca', 'B4ca', 'Bvtca', 'B2n-mkv', 'B2n-ts'];
for (const variant of variants) {
  const [name0, ext = 'mp4'] = variant.split('-');
  // flags after the base name: n = no auto_convert + merged avcC, c = continuous audio (re-encoded once), a = with aresample async
  const m = /^(L|B1|B2|B4|Bvt)([nca]*)$/.exec(name0!)!;
  const name = m[1]!; const flags = m[2]!;
  const oddEnc: OddEnc = name === 'B1' ? 'x264' : name === 'B4' ? 'x264spsinband' : name === 'Bvt' ? (rv.codec_name === 'hevc' ? 'hevcvt' : 'vt') : 'x264sps';
  const list = files.map((f, i) => (name === 'L' || copied[i] ? f.path : makeOdd(oddEnc, i)));
  let header = '';
  if (flags.includes('n') && name !== 'L') {
    // merged avcC: reference SPS/PPS (id 0) + x264's (id 1)
    const oddPath = list.find((p, i) => !copied[i]);
    if (oddPath) {
      const refC = Buffer.from(hexOf(rv.extradata), 'hex');
      const oddC = Buffer.from(hexOf(probeJson(oddPath).streams.find((s: any) => s.codec_type === 'video').extradata), 'hex');
      const parse = (c: Buffer) => { let p = 5; const sps: Buffer[] = []; const pps: Buffer[] = []; const ns = c[p++]! & 0x1f; for (let k = 0; k < ns; k++) { const l = c.readUInt16BE(p); sps.push(c.subarray(p, p + 2 + l)); p += 2 + l; } const np = c[p++]!; for (let k = 0; k < np; k++) { const l = c.readUInt16BE(p); pps.push(c.subarray(p, p + 2 + l)); p += 2 + l; } return { head: c.subarray(0, 5), sps, pps, rest: c.subarray(p) }; };
      const r = parse(refC); const o = parse(oddC);
      const merged = Buffer.concat([r.head, Buffer.from([0xe0 | (r.sps.length + o.sps.length)]), ...r.sps, ...o.sps, Buffer.from([r.pps.length + o.pps.length]), ...r.pps, ...o.pps, r.rest]);
      header = `stream\nexact_stream_id ${Number(rv.id)}\nstream_extradata ${merged.toString('hex')}\n${ra ? `stream\nexact_stream_id ${Number(ra.id)}\n` : ''}`;
    }
  }
  const concatTxt = `ffconcat version 1.0\n${header}${list.map((p) => `file 'file:${p}'`).join('\n')}\n`;
  const out = join(M, 'out', `${set}-${variant}.${ext}`);
  const audioArgs = flags.includes('c') ? [...(flags.includes('a') ? ['-af', 'aresample=async=1:first_pts=0'] : []), '-c:a', 'aac', '-b:a', String(ra?.bit_rate ?? 128000)] : ['-c:a', 'copy'];
  const t = Date.now();
  try {
    ffmpeg([...(flags.includes('n') ? ['-auto_convert', '0'] : []), '-f', 'concat', '-safe', '0', '-protocol_whitelist', 'file,pipe,fd', '-i', '-', '-map', '0:v:0', '-c:v', 'copy', ...(ra ? ['-map', '0:a:0?', ...audioArgs] : []), ...(name === 'B4' ? ['-tag:v', 'avc3'] : []), ...(ext === 'mp4' ? ['-movflags', '+faststart'] : []), '-ignore_unknown', '-y', out], concatTxt);
    console.log(JSON.stringify({ set, variant, out, sec: (Date.now() - t) / 1000 }));
  } catch (err) { console.log(JSON.stringify({ set, variant, error: String(err).slice(0, 600) })); }
}
