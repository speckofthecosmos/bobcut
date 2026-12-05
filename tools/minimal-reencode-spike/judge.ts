// Judges merged outputs: ffmpeg (verifyMerge), AVFoundation (avconvert decode to ProRes, then verifyMerge on that + PSNR vs ffmpeg decode).
import { spawnSync } from 'node:child_process';
import { readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { verifyMerge } from '../lib/verify.ts';

const M = import.meta.dirname;
const FF = 'merge-reencode/ffmpeg/darwin-arm64/';
const outs = process.argv.slice(2);
const short = (rep: Awaited<ReturnType<typeof verifyMerge>>) => Object.fromEntries(rep.checks.map((c) => [c.name, c.ok ? 'ok' : `FAIL ${c.detail.slice(0, 160)}`]));
for (const out of outs) {
  const set = basename(out).split('-')[0]!;
  const dir = join(M, 'fix', set);
  const inputs = readdirSync(dir).filter((f) => f.endsWith('.mp4')).sort().map((f) => join(dir, f));
  const res: Record<string, unknown> = { out: basename(out) };
  const ff = await verifyMerge({ output: out, inputs });
  res['ffmpeg'] = ff.ok ? 'PASS' : short(ff);
  if (!/\.(mkv|ts)$/.test(out)) {
    const avf = join(M, 'avf', `${basename(out)}.mov`);
    let r = spawnSync('avconvert', ['-s', out, '-o', avf, '-p', 'PresetAppleProRes422LPCM', '--replace'], { encoding: 'utf8' });
    if (r.status !== 0 && /invalid configuration/.test(r.stderr + r.stdout)) { res['avfPreset'] = 'Preset640x480 (ProRes preset refused)'; r = spawnSync('avconvert', ['-s', out, '-o', avf, '-p', 'Preset640x480', '--replace'], { encoding: 'utf8' }); }
    if (r.status !== 0 || !existsSync(avf)) res['avf'] = `avconvert failed: ${(r.stderr || r.stdout).slice(0, 300)}`;
    else {
      const a = await verifyMerge({ output: avf, inputs });
      res['avf'] = a.ok ? 'PASS' : short(a);
      // per-frame PSNR of AVFoundation's decode vs ffmpeg's decode of the same output
      const p = spawnSync(FF + 'ffmpeg', ['-v', 'info', '-i', out, '-i', avf, '-lavfi', '[0:v]format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]psnr=stats_file=-', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1e9 });
      const vals = [...p.stdout.matchAll(/psnr_avg:(\S+)/g)].map((x) => (x[1] === 'inf' ? 99 : Number(x[1])));
      res['psnr'] = { frames: vals.length, min: Math.min(...vals).toFixed(1), below30: vals.filter((x) => x < 30).length };
    }
  }
  console.log(JSON.stringify(res));
}
