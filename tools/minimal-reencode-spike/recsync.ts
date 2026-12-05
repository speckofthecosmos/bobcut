// A/V offsets at each clip's flash/beep in a Chromium playback recording (webm from captureStream + MediaRecorder)
import { readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { verifyMerge } from '../lib/verify.ts';
for (const webm of process.argv.slice(2)) {
  const set = basename(webm).split('-')[0]!;
  const dir = set === 'matching' ? 'fixtures/matching' : join(import.meta.dirname, 'fix', set);
  const inputs = readdirSync(dir).filter((f) => f.endsWith('.mp4')).sort().map((f) => join(dir, f));
  const r = await verifyMerge({ output: webm, inputs, syncTolerance: 0.1 });
  const offs = r.sync['av-sync']!.map((p) => p.offsetMs);
  console.log(basename(webm), 'flashes', r.sync['av-sync']!.length, 'offsets ms (audio late +):', JSON.stringify(offs));
}
