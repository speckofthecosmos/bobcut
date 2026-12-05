// Baseline: mixed/ (two encoders, portrait+landscape, several resolutions and frame rates, a rotation flag,
// clips without audio, mono 44.1 kHz, one VFR) shows the mismatch warning; records what today's lossless merge produces.
// This scenario passes when the warning and the mismatch details are shown and the merge outcome is recorded;
// the output's verify report (expected to fail on master) is the baseline the re-encode branch must beat.
import type { Scenario } from '../lib/scenario.ts';

const scenario: Scenario = {
  description: 'Open mixed/ (40 clips, mismatched params), check the mismatch warning, record what lossless merge produces',
  async run({ openSet, action, waitText, hasText, shot, clickButton, key, dialogText, waitForOutput, verify, note, assert, wait, page, log }) {
    const files = await openSet('mixed');
    await waitText('x40.mp4');
    await wait(1500);
    await action('concatBatch');
    await waitText('Merge/concatenate files');
    // every file's metadata arrives in one state update; then the per-file warning buttons appear
    const mismatchButtons = page.getByRole('button', { name: 'Mismatches detected' });
    await mismatchButtons.first().waitFor({ state: 'attached', timeout: 60_000 });
    await wait(500);
    const flagged = await mismatchButtons.count();
    note('filesFlagged', flagged);
    assert(await hasText('A mismatch was detected in at least one file'), 'the mismatch alert is shown');
    await shot('merge-dialog-mismatch');
    // the alert sits below the fold of the dialog at this viewport
    await page.getByText('A mismatch was detected in at least one file').scrollIntoViewIfNeeded();
    await shot('merge-dialog-alert');
    const dialog = await dialogText();
    note('mergeDialogText', dialog);

    // the per-file details (first flagged file)
    await mismatchButtons.first().click();
    await waitText('Expected');
    await wait(300);
    await shot('mismatch-details');
    note('firstMismatchDetails', await dialogText());
    await key('Escape');
    await wait(500);
    assert(await hasText('Merge/concatenate files'), 'the merge dialog is still open after closing the details');

    // what does today's lossless merge do with these?
    await clickButton('Merge files');
    const outcome = await Promise.race([
      page.getByText(/Files merged/).first().waitFor({ timeout: 180_000 }).then(() => 'merged'),
      page.getByText('Try each of the following before merging again').first().waitFor({ timeout: 180_000 }).then(() => 'failed'),
    ]);
    note('mergeOutcome', outcome);
    await wait(500);
    await shot(`merge-${outcome}`);
    note('outcomeDialogText', await dialogText());
    if (outcome === 'failed') { log('lossless merge failed (baseline recorded)'); return; }

    const output = await waitForOutput({ ext: '.mp4' });
    note('output', output);
    const rep = await verify('merged', { output, inputs: files, allowFail: ['decode', 'duration', 'streams', 'order', 'timestamps', 'av-sync', 'av-sync-samples', 'audio-pts'] });
    note('baselineFailedChecks', rep.checks.filter((c) => !c.ok).map((c) => c.name));
    note('baselineChecks', Object.fromEntries(rep.checks.map((c) => [c.name, `${c.ok ? 'ok' : 'FAIL'}: ${c.detail}`])));
  },
};
export default scenario;
