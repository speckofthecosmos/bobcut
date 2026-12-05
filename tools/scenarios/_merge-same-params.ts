// Shared body of merge-matching and merge-big: clips with identical params merge losslessly, in order, with the right duration.
// (Files starting with _ are helpers, not scenarios.)
import type { Scenario } from '../lib/scenario.ts';

export function sameParamsMergeScenario(set: string, description: string): Scenario {
  return {
    description,
    async run({ openSet, action, waitText, waitTextGone, hasText, shot, clickButton, dialogText, waitForOutput, verify, note, assert, wait, page }) {
      const files = await openSet(set);
      const name = (p: string) => p.split('/').pop()!;
      await waitText(name(files[files.length - 1]!), 60_000); // the batch list shows file names
      await wait(1500); // the batch panel slides in
      await shot('batch-list');

      await action('concatBatch');
      await waitText('Merge/concatenate files');
      // Simple mode (the default) checks compatibility; the mismatch alert shows until every file's metadata is read
      await waitTextGone('A mismatch was detected', 300_000);
      await wait(500);
      await shot('merge-dialog');
      const text = await dialogText();
      note('mergeDialogText', text);
      assert(new RegExp(`1\\.\\s*${name(files[0]!).replace('.', '\\.')}`).test(text), `dialog lists ${name(files[0]!)} first`);
      assert(await page.getByRole('button', { name: 'Mismatches detected' }).count() === 0, 'no file is flagged as mismatching');

      await clickButton('Merge files');
      await waitText(/Files merged/, 600_000);
      await shot('merge-finished');
      note('finishedDialogText', await dialogText());
      assert(!await hasText(/with warning/), 'merge finished without warnings');

      const output = await waitForOutput({ ext: '.mp4' });
      note('output', output);
      // On master each join keeps one extra AAC packet with a near-duplicate timestamp: audio placed by timestamps is in sync,
      // but played back-to-back it drifts ~30 ms per join (README "Known baseline results"). Recorded, not asserted here.
      const rep = await verify('merged', { output, inputs: files, allowFail: ['av-sync-samples', 'audio-pts'] });
      note('verifyOk', rep.ok);
      for (const c of rep.checks) if (c.name.startsWith('av-sync') || c.name === 'audio-pts') note(c.name, `${c.ok ? 'ok' : 'FAIL'}: ${c.detail}`);
      assert(rep.ok, 'merged output passes decode, duration, streams, order, timestamps and av-sync (by timestamps)');
    },
  };
}
