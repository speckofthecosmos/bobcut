import { execFileSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
const M = import.meta.dirname;
const FP = 'merge-reencode/ffmpeg/darwin-arm64/ffprobe';
const dur = (p: string) => Number(execFileSync(FP, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p]).toString());
const outs = process.argv.slice(2);
const items = outs.map((o) => {
  const [file, rec] = o.split('@');
  const set = basename(file!).split('-')[0]!;
  const dir = set === 'matching' ? 'fixtures/matching' : join(M, 'fix', set);
  const inputs = readdirSync(dir).filter((f) => f.endsWith('.mp4')).sort().map((f) => join(dir, f));
  let t = 0; const times: number[] = [];
  for (const p of inputs) { const d = dur(p); times.push(t + 0.5 / 30, t + 5.5 / 30, t + d / 2); t += d; }
  return { file: join(M, 'out', basename(file!)), times: set === 'matching' ? [] : times, ...(rec ? { recordSec: Math.ceil(t) + 1 } : {}) };
});
writeFileSync(join(M, 'chromium-plan.json'), JSON.stringify({ items }, null, 1));
console.log(items.map((i) => [basename(i.file), i.times.length, i.recordSec]));
