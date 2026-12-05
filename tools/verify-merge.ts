// Verifies a merged output against its ordered inputs.
//   node tools/verify-merge.ts --output merged.mp4 (--set matching | --inputs a.mp4 b.mp4 ... | --inputs-file list.txt)
//        [--image-duration 3] [--expect-duration S] [--duration-tolerance S] [--sync-tolerance 0.045] [--scan-fps 4]
//        [--allow-fail order,av-sync] [--json report.json] [--contact-sheet sheet.png]
// --set NAME uses every file of that fixture set in name order (the order LosslessCut lists them in when opened together).
// Exit code 0 when every check passes (or is listed in --allow-fail), 1 otherwise.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { verifyMerge, formatReport, fixturesDir } from './lib/verify.ts';

const { values: a, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    output: { type: 'string' }, set: { type: 'string' }, inputs: { type: 'boolean' }, 'inputs-file': { type: 'string' },
    'image-duration': { type: 'string' }, 'expect-duration': { type: 'string' }, 'duration-tolerance': { type: 'string' },
    'sync-tolerance': { type: 'string' }, 'scan-fps': { type: 'string' }, 'allow-fail': { type: 'string' }, json: { type: 'string' }, 'contact-sheet': { type: 'string' },
  },
});

export async function setFiles(set: string) {
  const dir = join(fixturesDir, set);
  return (await readdir(dir)).filter((f) => !f.startsWith('.')).sort().map((f) => join(dir, f));
}

let inputs: string[] = [];
if (a.set) inputs = await setFiles(a.set);
else if (a['inputs-file']) inputs = (await readFile(a['inputs-file'], 'utf8')).split('\n').map((l) => l.trim()).filter(Boolean);
else inputs = positionals;
if (!a.output || inputs.length === 0) {
  console.error('usage: verify-merge.ts --output merged.mp4 (--set matching | --inputs a.mp4 b.mp4 ... | --inputs-file list.txt) [options]');
  process.exit(2);
}
const num = (s?: string) => (s == null ? undefined : Number(s));
const rep = await verifyMerge({
  output: a.output, inputs,
  imageDuration: num(a['image-duration']), expectDuration: num(a['expect-duration']), durationTolerance: num(a['duration-tolerance']),
  syncTolerance: num(a['sync-tolerance']), scanFps: num(a['scan-fps']), allowFail: a['allow-fail']?.split(','), contactSheet: a['contact-sheet'],
});
console.log(formatReport(rep));
if (a.json) await writeFile(a.json, `${JSON.stringify(rep, null, 1)}\n`);
process.exitCode = rep.ok ? 0 : 1;
