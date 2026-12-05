// Merge a fixture folder with "Re-encode files that don't match?" on; record the dialog's cost sentence and verify the output.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Scenario } from '../lib/scenario.ts';

const dir = process.env['MERGE_DIR']!;
const scenario: Scenario = {
  description: `merge ${dir} with re-encode on`,
  config: { simpleMode: false },
  async run({ open, action, waitText, page, shot, clickButton, key, dialogText, waitForOutput, verify, note, assert, wait }) {
    const files = readdirSync(dir).filter((f) => /\.(mp4|mov)$/.test(f)).sort().map((f) => join(dir, f));
    await open(...files);
    await waitText(files[files.length - 1]!.split('/').pop()!);
    await wait(1500);
    await action('concatBatch');
    await waitText('Merge/concatenate files');
    await clickButton('Options');
    await waitText('Merge options');
    await page.getByRole('checkbox', { name: /Re-encode files that don't match/ }).click();
    await shot('options');
    await key('Escape');
    await wait(500);
    const sentence = page.getByText(/will be re-encoded/).first();
    await sentence.waitFor({ timeout: 60_000 });
    await sentence.scrollIntoViewIfNeeded();
    await shot('merge-dialog');
    const text = await sentence.innerText();
    note('costSentence', text);
    note('flagged', await page.getByRole('button', { name: 'Mismatches detected' }).count());
    await clickButton('Merge files');
    await page.getByText(/Files merged|merge finished|Merge finished/i).first().waitFor({ timeout: 300_000 });
    await wait(500);
    await shot('merged');
    note('finishedDialog', await dialogText());
    const output = await waitForOutput({ ext: '.mp4' });
    note('output', output);
    const rep = await verify('merged', { output, inputs: files });
    note('checks', Object.fromEntries(rep.checks.map((c) => [c.name, `${c.ok ? 'ok' : 'FAIL'}: ${c.detail}`])));
    assert(rep.checks.find((c) => c.name === 'decode')?.ok && rep.checks.find((c) => c.name === 'order')?.ok, 'output decodes cleanly with all clips in order');
  },
};
export default scenario;
