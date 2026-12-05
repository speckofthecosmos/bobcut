// Engine operations through the HTTP API (action `editList`): Autojoin on series sets, Remove loops, Cut, Photo.
// Each result is played as the list and exported; the export is checked frame by frame against the list (check-list-export.py),
// and the list's video frames (what the player plays) against the export's.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Scenario } from '../lib/scenario.ts';

const FF = 'lossless-cut/ffmpeg/darwin-arm64/ffmpeg';
const W = resolve('.'); // absolute: the app opens these paths from its own cwd, the worktree
const ONLY = process.env['ONLY']?.split(',');

function videoHashes(path: string) {
  const args = [...(path.endsWith('.ffconcat') ? ['-f', 'concat', '-safe', '0'] : []), '-i', path, '-map', '0:v:0', '-f', 'framemd5', '-'];
  return execFileSync(FF, ['-v', 'error', ...args], { maxBuffer: 1 << 28 }).toString().split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').at(-1)!.trim());
}
const ls = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.mp4')).map((f) => join(dir, f)).toSorted();
const shuffle = (files: string[]) => files.map((f, i) => [f, (i * 7919) % 97] as const).toSorted((a, b) => a[1] - b[1]).map(([f]) => f);

interface Leaf { kind: string, path?: string, in?: number, out?: number, items?: Leaf[] }

const scenario: Scenario = {
  description: 'Edit engine through the API: autojoin, remove loops, cut, photo; export checked against the list',
  config: { simpleMode: false, exportConfirmEnabled: false, askBeforeClose: false, batchThumbnailsEnabled: false },
  async run(ctx) {
    const { action, wait, note, page, log, exportsDir, outDir, shot } = ctx;
    const failed: string[] = []; // steps keep going after a failure; the scenario still fails at the end
    const step = async (name: string, fn: () => Promise<void>) => {
      if (ONLY != null && !ONLY.includes(name)) return;
      try { await fn(); note(`${name}.ok`, true); } catch (err) { failed.push(name); note(`${name}.error`, String(err)); log('STEP FAILED', name, err); await shot(`${name}-failed`).catch(() => {}); }
    };
    const edit = async (op: object) => {
      await action('editList', op);
      return page.evaluate(() => (window as unknown as { llcEdit: { state: { items: Leaf[] }, last: { ok: boolean, message?: string, reason?: string } } }).llcEdit);
    };
    const listFile = () => readdirSync(exportsDir).find((f) => f.endsWith('-list.ffconcat'));
    // the list is rebuilt after every change: wait until the list file holds this state and the player has it open
    const waitForList = async (state: unknown) => {
      const want = JSON.stringify(state);
      for (let i = 0; i < 600; i += 1) {
        const f = listFile();
        if (f != null && readFileSync(join(exportsDir, f), 'utf8').includes(want.slice(0, 200))) {
          const text = readFileSync(join(exportsDir, f), 'utf8');
          const line = text.split('\n').find((l) => l.startsWith('#llc-edit'));
          if (line != null && line.includes(want.replaceAll("'", String.raw`'\''`))) break;
        }
        await wait(200); // eslint-disable-line no-await-in-loop
      }
      for (let i = 0; i < 300; i += 1) { // eslint-disable-line no-await-in-loop
        if (await page.evaluate(() => !document.body.innerText.includes('Putting the list together') && !document.body.innerText.includes('Loading file'))) break;
        await wait(200);
      }
      await wait(1500);
    };
    // Each export step gets its own folder: two exports with the same duration get the same file name, so the rig's
    // waitForOutput (new names only) would wait out its timeout for the second. Before exporting, the exports dir holds
    // no .mp4 (the previous step's was moved to its own folder), so the first .mp4 that appears and stops growing is this one.
    const waitForStepOutput = async (stepDir: string) => {
      for (let i = 0; i < 600; i += 1) {
        const mp4 = readdirSync(exportsDir).find((f) => f.endsWith('.mp4') && !f.startsWith('.'));
        if (mp4 != null) {
          const path = join(exportsDir, mp4);
          const s1 = statSync(path).size;
          await wait(1000); // eslint-disable-line no-await-in-loop
          if (s1 > 0 && statSync(path).size === s1) {
            const dest = join(stepDir, mp4);
            renameSync(path, dest);
            log('output', dest);
            return dest;
          }
        }
        await wait(500); // eslint-disable-line no-await-in-loop
      }
      throw new Error(`no export in ${exportsDir}`);
    };
    const exportAndCheck = async (name: string) => {
      const f = listFile()!;
      const stepDir = join(outDir, name);
      mkdirSync(stepDir, { recursive: true });
      for (const old of readdirSync(exportsDir).filter((x) => x.endsWith('.mp4'))) renameSync(join(exportsDir, old), join(outDir, `stray-${Date.now()}-${old}`));
      const listCopy = join(stepDir, `${name}.ffconcat`);
      copyFileSync(join(exportsDir, f), listCopy);
      await action('export');
      const out = await waitForStepOutput(stepDir);
      await wait(1000);
      await page.keyboard.press('Escape');
      const checker = spawnSync('python3', [`${W}/tools/series/check-list-export.py`, out, listCopy], { maxBuffer: 1 << 26 });
      const check = String(checker.stdout).trim().split('\n');
      const a = videoHashes(listCopy);
      const b = videoHashes(out);
      note(`${name}.check`, check);
      const firstDifferent = a.findIndex((h, i) => h !== b[i]);
      note(`${name}.previewVsExport`, { listFrames: a.length, exportFrames: b.length, firstDifferent });
      note(`${name}.hows`, readFileSync(listCopy, 'utf8').split('\n').filter((l) => l.startsWith('#llc-part')).map((l) => l.split(' ').slice(-1)[0]));
      if (checker.status !== 0 || a.length !== b.length || firstDifferent !== -1) throw new Error(`${name}: export does not match the list (${check.at(-1)}; list ${a.length} frames, export ${b.length}, first different ${firstDifferent})`);
    };
    const names = (items: Leaf[]): unknown[] => items.map((item) => (item.kind === 'group' ? names(item.items!) : `${item.path!.split('/').pop()}${item.kind === 'piece' ? `[${item.in!.toFixed(2)}-${item.out!.toFixed(2)}]` : ''}`));

    for (const set of ['one-series', 'gaps', 'two-series']) {
      // eslint-disable-next-line no-await-in-loop
      await step(`autojoin-${set}`, async () => {
        await edit({ op: 'clear' });
        const added = await edit({ op: 'add', paths: shuffle(ls(`${W}/fixtures-series/${set}`)) });
        await waitForList(added.state);
        const joined = await edit({ op: 'autojoin' });
        note(`autojoin-${set}.message`, joined.last.ok ? joined.last.message : joined.last.reason);
        note(`autojoin-${set}.result`, names(joined.state.items));
        await waitForList(joined.state);
        if (set === 'one-series') await exportAndCheck(`autojoin-${set}`);
      });
    }

    for (const set of ['nob', 'bframes']) {
      // eslint-disable-next-line no-await-in-loop
      await step(`loops-${set}`, async () => {
        await edit({ op: 'clear' });
        const added = await edit({ op: 'add', paths: ls(`${W}/fixtures-loopcopy/${set}`) });
        await waitForList(added.state);
        const deLooped = await edit({ op: 'removeLoops' });
        note(`loops-${set}.message`, deLooped.last.ok ? deLooped.last.message : deLooped.last.reason);
        note(`loops-${set}.result`, names(deLooped.state.items));
        await waitForList(deLooped.state);
        await exportAndCheck(`loops-${set}`);
      });
    }

    await step('cut-and-photo', async () => {
      await edit({ op: 'clear' });
      await edit({ op: 'add', paths: ls(`${W}/fixtures/matching`).slice(0, 4) });
      // 1.05 s into m02 (m01 is 2.7 s): between keyframes
      await edit({ op: 'cut', t: 3.75 });
      const withPhoto = await edit({ op: 'add', paths: [`${W}/fixtures/images/i1-landscape.jpg`], index: 1 });
      note('cut-and-photo.result', names(withPhoto.state.items));
      await waitForList(withPhoto.state);
      await exportAndCheck('cut-and-photo');
      const undone = await edit({ op: 'undo' });
      note('cut-and-photo.undo', { message: undone.last.message, result: names(undone.state.items) });
    });
    if (failed.length) throw new Error(`steps failed: ${failed.join(', ')}`);
  },
};
export default scenario;
