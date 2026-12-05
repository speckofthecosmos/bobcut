// Increment (a): the batch list is the edit. Files arrive sorted by name, the whole list plays as one, Export writes the whole list.
// Preview == export: the list file (what the player decodes) and the exported file must have the same video frames.
import { copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Scenario } from '../lib/scenario.ts';
import { probe } from '../lib/ff.ts';
import { readCodeAt } from '../lib/code.ts';

const FF = 'lossless-cut/ffmpeg/darwin-arm64/ffmpeg';
const SET = process.env['SET'] ?? 'matching';
const COUNT = Number(process.env['COUNT'] ?? 10);

function videoHashes(path: string) {
  const args = [...(path.endsWith('.ffconcat') ? ['-f', 'concat', '-safe', '0'] : []), '-i', path, '-map', '0:v:0', '-f', 'framemd5', '-'];
  return execFileSync(FF, ['-v', 'error', ...args], { maxBuffer: 1 << 28 }).toString().split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').at(-1)!.trim());
}

const scenario: Scenario = {
  description: 'List mode: name order, whole list plays as one, export = list, preview frames = export frames, cleanup',
  config: { simpleMode: false, exportConfirmEnabled: false, askBeforeClose: false, autoSaveProjectFile: true },
  async run(ctx) {
    const { action, open, setFiles, shot, wait, note, page, waitForOutput, verify, log, assert, exportsDir, outDir } = ctx;
    const failed: string[] = []; // steps keep going after a failure; the scenario still fails at the end
    const step = async (name: string, fn: () => Promise<void>) => {
      try { await fn(); note(`${name}.ok`, true); } catch (err) { failed.push(name); note(`${name}.error`, String(err)); log('STEP FAILED', name, err); await shot(`${name}-failed`).catch(() => {}); }
    };
    const rowNames = async () => page.$$eval('[role="button"][title^="/"]', (els) => els.map((e) => (e as HTMLElement).title.split('\n')[0]!.split('/').pop()!));
    const readVideoCode = async (label: string) => {
      const path = join(outDir, `video-${label}.png`);
      await page.locator('video').last().screenshot({ path });
      return (await readCodeAt(path, 0))?.value;
    };
    const listPath = () => readdirSync(exportsDir).find((f) => f.endsWith('-list.ffconcat'));

    const files = (await setFiles(SET)).slice(0, COUNT);
    const durations = await Promise.all(files.map(async (f) => Number((await probe(f)).format.duration)));
    const shuffled = files.map((f, i) => [f, (i * 7919) % 97] as const).toSorted((a, b) => a[1] - b[1]).map(([f]) => f);

    let listCopy = '';
    await step('open-sorted-and-play', async () => {
      const t0 = Date.now();
      await open(...shuffled);
      for (let i = 0; i < 600 && !listPath(); i += 1) await wait(200); // eslint-disable-line no-await-in-loop
      const names = await rowNames();
      note('rows', names.slice(0, 5).concat(['...', String(names.length)]));
      assert(names.join() === files.map((f) => f.split('/').pop()).join(), 'items are in name order');
      // wait until the player has the list open
      for (let i = 0; i < 600; i += 1) { // eslint-disable-line no-await-in-loop
        const d = await page.evaluate(() => document.querySelector('video')?.duration);
        if (d != null && Number.isFinite(d) && d > 1) break;
        await wait(200);
      }
      note('secondsToPlayable', (Date.now() - t0) / 1000);
      await wait(3000);
      await shot('list-open');
      const total = durations.reduce((a, b) => a + b, 0);
      note('playerDuration', await page.evaluate(() => document.querySelector('video')?.duration));
      note('expectedDuration', total);
      const lp = listPath()!;
      listCopy = join(outDir, 'list-copy.ffconcat');
      copyFileSync(join(exportsDir, lp), listCopy);
      note('listFile', readFileSync(listCopy, 'utf8').split('\n').filter((l) => l.startsWith('#llc-part')).map((l) => l.split(' ').slice(-2).join(' ')));
    });

    await step('select-row-seeks', async () => {
      const seen: { item: string, id: number | undefined, seekMs: number }[] = [];
      for (const k of [4, 0, Math.min(8, files.length - 1)]) {
        const name = files[k]!.split('/').pop()!;
        const t0 = Date.now();
        await page.locator(`[role="button"][title^="${files[k]!}"]`).first().click(); // eslint-disable-line no-await-in-loop
        await wait(2500); // eslint-disable-line no-await-in-loop
        seen.push({ item: name, id: await readVideoCode(name), seekMs: Date.now() - t0 }); // eslint-disable-line no-await-in-loop
      }
      note('rowSeeks', seen);
      await shot('after-row-seeks');
    });

    await step('export-equals-preview', async () => {
      await action('export');
      await wait(4000);
      await shot('export-started');
      note('afterExportDialog', (await ctx.dialogText()).slice(0, 400));
      const out = await waitForOutput({ ext: process.env['EXT'] ?? '.mp4', timeoutMs: 120_000 });
      note('exportOutput', out);
      const rep = await verify('list-export', { output: out, inputs: files, allowFail: ['av-sync', 'av-sync-samples', 'audio-pts'] });
      note('verify', rep.checks.map((c) => `${c.name}:${c.ok}:${c.detail.slice(0, 140)}`));
      const a = videoHashes(listCopy);
      const b = videoHashes(out);
      const firstDiff = a.findIndex((h, i) => h !== b[i]);
      note('previewVsExport', { previewFrames: a.length, exportFrames: b.length, firstDifferentFrame: firstDiff });
      assert(a.length === b.length && firstDiff === -1, 'exported video frames are the frames the list plays');
    });

    await step('cleanup', async () => {
      const cacheLine = readFileSync(listCopy, 'utf8').split('\n').find((l) => l.startsWith('#llc-cache'));
      const cacheDir = cacheLine?.match(/'(.*)'/)?.[1];
      await action('closeBatch');
      await wait(3000);
      const left = readdirSync(exportsDir).filter((f) => !f.includes('-list-00.'));
      note('exportsDirAfterClose', left);
      note('cacheDirGone', cacheDir == null ? 'no cache' : !existsSync(cacheDir));
      await shot('closed');
    });
    if (failed.length) throw new Error(`steps failed: ${failed.join(', ')}`);
  },
};
export default scenario;
