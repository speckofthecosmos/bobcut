// Merge with "Remove repeated loops?" on. Env: MERGE_FILES = comma-separated paths relative to fixtures/ (in merge order),
// LOOPS_OFF=1 to merge without the option (baseline), ALLOW_FAIL = comma-separated verify checks allowed to fail,
// EXPECT_DURATION = expected output seconds for files that aren't in fixtures/MANIFEST.json.
import { readFile } from 'node:fs/promises';
import type { Scenario } from '../lib/scenario.ts';

const scenario: Scenario = {
  description: `merge ${process.env['MERGE_FILES']?.split(',').length} files with Remove repeated loops ${process.env['LOOPS_OFF'] ? 'OFF' : 'ON'}`,
  config: { simpleMode: false },
  async run({ open, action, waitText, shot, clickButton, dialogText, waitForOutput, verify, note, assert, wait, page, fixturesDir, log }) {
    const rel = process.env['MERGE_FILES']!.split(',');
    const files = rel.map((f) => `${fixturesDir}/${f}`);
    const manifest = JSON.parse(await readFile(`${fixturesDir}/MANIFEST.json`, 'utf8')) as { files: { file: string, expected: { fps?: number, frames?: number, expectedRanges?: [number, number][] }, probed: { formatDuration: number } }[] };
    // expected output duration: loops keep their expectedRanges, other clips their whole duration
    const expectDuration = process.env['EXPECT_DURATION'] ? Number(process.env['EXPECT_DURATION']) : rel.reduce((acc, f) => {
      const e = manifest.files.find((m) => m.file === f)!;
      const ranges = e.expected.expectedRanges;
      return acc + (ranges ? ranges.reduce((a, [s, t]) => a + (t - s), 0) / e.expected.fps! : e.probed.formatDuration);
    }, 0);
    note('expectDuration', expectDuration);

    await open(...files);
    await wait(2000);
    await action('concatBatch');
    await waitText('Merge/concatenate files');
    await wait(1000);
    let detectSec: number | undefined;
    if (!process.env['LOOPS_OFF']) {
      await clickButton('Options');
      await waitText('Merge options');
      const t0 = Date.now();
      await page.getByRole('checkbox', { name: /Remove repeated loops/ }).click();
      await shot('options');
      await clickButton('Close');
      await waitText(/Repeated loops found in \d+ of \d+ files/, 600_000);
      detectSec = (Date.now() - t0) / 1000;
      note('detectSeconds', detectSec);
      note('loopMarkers', await page.getByTitle('Repeated loop found: only one pass is merged').count());
    }
    await wait(500);
    await shot('merge-dialog');
    note('mergeDialogText', await dialogText());
    const t1 = Date.now();
    await clickButton('Merge files');
    const outcome = await Promise.race([
      page.getByText(/Files merged/).first().waitFor({ timeout: 1_800_000 }).then(() => 'merged'),
      page.getByText('Try each of the following before merging again').first().waitFor({ timeout: 1_800_000 }).then(() => 'failed'),
    ]);
    note('mergeSeconds', (Date.now() - t1) / 1000);
    note('mergeOutcome', outcome);
    await wait(500);
    await shot(`merge-${outcome}`);
    note('outcomeDialogText', await dialogText());
    assert(outcome === 'merged', 'merge finished');
    const output = await waitForOutput({ ext: '.mp4' });
    note('output', output);
    log('output', output);
    const allowFail = process.env['ALLOW_FAIL'] ? process.env['ALLOW_FAIL'].split(',') : [];
    const rep = await verify('merged', { output, inputs: files, expectDuration, allowFail });
    note('checks', Object.fromEntries(rep.checks.map((c) => [c.name, `${c.ok ? 'ok' : 'FAIL'}: ${c.detail}`])));
    assert(rep.ok, 'verify passes');
  },
};
export default scenario;
