// Smoke / UI check: open a fixture set as a batch and screenshot the batch list (e.g. for batch-thumbnails).
// Set FIXTURE_SET=mixed (or loops, images, big) to open another set; default matching.
import type { Scenario } from '../lib/scenario.ts';

const scenario: Scenario = {
  description: 'Open a fixture set as a batch and screenshot the batch list',
  async run({ openSet, waitText, wait, shot, page, note, assert }) {
    const set = process.env['FIXTURE_SET'] ?? 'matching';
    const files = await openSet(set);
    await waitText(files[files.length - 1]!.split('/').pop()!, 60_000);
    await wait(2500); // let the panel slide in and any per-row work (thumbnails) settle
    await shot(`batch-${set}`);
    const rows = await page.getByText(/^\d+\.\s?\S+\.(mp4|jpg|png)$/).count();
    note('batchRowsVisible', rows);
    assert(rows > 0, 'batch rows are listed');
  },
};
export default scenario;
