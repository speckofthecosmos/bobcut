// For each captured Chromium frame (<out>.mp4@<t>.png): read the burned-in code, and PSNR vs ffmpeg's decode of the same output at t.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { readCode, parsePgm } from '../lib/code.ts';
const FF = 'merge-reencode/ffmpeg/darwin-arm64/';
const M = import.meta.dirname;
const dir = process.argv[2]!;
const files = readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
const plan = JSON.parse(readFileSync(join(M, 'chromium-plan.json'), 'utf8'));
const byOut: Record<string, { n: number, codeOk: number, minPsnr: number, bad: string[] }> = {};
for (const f of files) {
  const [name, tStr] = f.replace(/\.png$/, '').split('@');
  const t = Number(tStr);
  const out = join(M, 'out', name!);
  const item = plan.items.find((i: any) => i.file === out);
  const set = name!.split('-')[0]!;
  // expected id from cumulative input durations
  const fixDir = join(M, 'fix', set);
  const inputs = readdirSync(fixDir).filter((x) => x.endsWith('.mp4')).sort();
  const manifest = JSON.parse(readFileSync(join(M, 'fix', 'MANIFEST.json'), 'utf8')).files;
  let acc = 0; let expected: number | undefined;
  const accepted: number[] = [];
  for (const x of inputs) { const d = Number(execFileSync(FF + 'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(fixDir, x)]).toString()); const id = manifest.find((m: any) => m.file === `${set}/${x}`).id; if (t >= acc && t < acc + d) expected = id; if (t - 2 / 30 >= acc && t - 2 / 30 < acc + d) accepted.push(id); acc += d; }
  if (expected != null) accepted.push(expected);
  const pgm = spawnSync(FF + 'ffmpeg', ['-v', 'error', '-i', join(dir, f), '-vf', "scale=w='if(lt(iw,ih),180,-2)':h='if(lt(iw,ih),-2,180)':flags=area,format=gray", '-c:v', 'pgm', '-f', 'image2pipe', '-']).stdout;
  const code = readCode(parsePgm(pgm))?.value;
  // Chromium shows the frame whose pts <= t; ffmpeg -ss gives the first frame with pts >= t: try both neighbours
  const psnrAt = (tt: number) => { const p = spawnSync(FF + 'ffmpeg', ['-v', 'info', '-i', join(dir, f), '-ss', String(Math.max(0, tt)), '-i', out, '-frames:v', '1', '-lavfi', '[0:v]format=rgb24[a];[1:v]scale=out_color_matrix=bt601,format=rgb24[b];[a][b]psnr', '-f', 'null', '-'], { encoding: 'utf8' }); return Number(/average:(\S+)/.exec(p.stderr)?.[1]?.replace('inf', '99') ?? 0); };
  const psnr = Math.max(psnrAt(t), psnrAt(t - 1 / 30), psnrAt(t - 2 / 30));
  const r = (byOut[name!] ??= { n: 0, codeOk: 0, minPsnr: 99, bad: [] });
  r.n += 1; if (code != null && accepted.includes(code)) r.codeOk += 1; else r.bad.push(`${t.toFixed(2)}s code ${code} expected ${expected}`);
  r.minPsnr = Math.min(r.minPsnr, psnr); if (psnr < 22) r.bad.push(`${t.toFixed(2)}s psnr ${psnr}`);
  void item;
}
console.log(JSON.stringify(byOut, null, 1));
