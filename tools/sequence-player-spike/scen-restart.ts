// Sequence player decoder-restart path (SequencePlayerView.tsx onError), triggered from the test without changing the app:
// the scenario patches SourceBuffer.prototype.appendBuffer in the page so that the next append(s) carry broken data. MediaSource then
// ends the stream with a decode error, the <video> gets `error` set and fires `error`, which is what the VideoToolbox -12909 did.
// Checks: (1) one bad append -> the player is destroyed and started again, and lands on the right first frames afterwards;
// (2) bad appends every time -> after 3 restarts it gives up (onUnsupported) and the sequence player is removed.
import { join } from 'node:path';
import type { Scenario } from '../lib/scenario.ts';
import { probe } from '../lib/ff.ts';
import { readCodeAt } from '../lib/code.ts';

const SET = process.env['SET'] ?? 'matching';
const COUNT = Number(process.env['COUNT'] ?? 10);

type Mode = 'box' | 'mdat';

const scenario: Scenario = {
  description: 'Sequence player: restart after a decode error, give up after 3',
  config: { simpleMode: false, exportConfirmEnabled: false, askBeforeClose: false },
  async run(ctx) {
    const { open, setFiles, shot, wait, note, page, log, outDir } = ctx;
    const warnings: string[] = [];
    page.on('console', (m) => { if (/Sequence player/.test(m.text())) warnings.push(`${m.type()}: ${m.text()}`); });
    const failed: string[] = []; // steps keep going after a failure; the scenario still fails at the end
    const step = async (name: string, fn: () => Promise<void>) => {
      try { await fn(); note(`${name}.ok`, true); } catch (err) { failed.push(name); note(`${name}.error`, String(err)); log('STEP FAILED', name, err); await shot(`${name}-failed`).catch(() => {}); }
    };
    const seqVideo = page.locator('video[data-sequence-player]');
    const files = (await setFiles(SET)).slice(0, COUNT);
    const durations = await Promise.all(files.map(async (f) => Number((await probe(f)).format.duration)));
    const starts = durations.map((_d, i) => durations.slice(0, i).reduce((a, b) => a + b, 0));
    const firstId = SET === 'big' ? 301 : SET === 'mixed' ? 101 : 1;

    const readCode = async (label: string) => {
      const path = join(outDir, `restart-${label}.png`);
      await seqVideo.screenshot({ path });
      return (await readCodeAt(path, 0))?.value;
    };
    const waitReady = async () => {
      for (let i = 0; i < 100; i += 1) { // eslint-disable-line no-await-in-loop
        if (await seqVideo.count() > 0 && await seqVideo.evaluate((v: HTMLVideoElement) => v.readyState >= 2 && v.error == null)) return true;
        await wait(100);
      }
      return false;
    };
    // tag the current player object, so a restart (a new object from createSequencePlayer) can be told apart
    const tagPlayer = async (tag: string) => seqVideo.evaluate((v, t) => { const p = (v as unknown as { sequencePlayer?: Record<string, unknown> }).sequencePlayer; if (p) p['__tag'] = t; return p != null; }, tag);
    const playerTag = async () => (await seqVideo.count() === 0 ? 'gone' : seqVideo.evaluate((v) => String((v as unknown as { sequencePlayer?: Record<string, unknown> }).sequencePlayer?.['__tag'] ?? 'untagged')));
    // arm `times` broken appends (a large number = every append until disarmed)
    const arm = async (mode: Mode, times: number) => page.evaluate(({ m, n }) => {
      const w = window as unknown as { origAppend?: SourceBuffer['appendBuffer'], badAppends: number, badLeft: number };
      w.origAppend ??= SourceBuffer.prototype.appendBuffer;
      w.badLeft = n; w.badAppends = 0;
      const orig = w.origAppend;
      SourceBuffer.prototype.appendBuffer = function patched(this: SourceBuffer, data: BufferSource) {
        if (w.badLeft > 0) {
          w.badLeft -= 1; w.badAppends += 1;
          let bytes: Uint8Array;
          if (m === 'box') {
            // a top-level box whose size (2) is smaller than its own header: the MP4 parser must reject it
            bytes = new Uint8Array([0, 0, 0, 2, 0x6d, 0x6f, 0x6f, 0x66, 0, 0, 0, 0, 0, 0, 0, 0]);
          } else {
            // the real part with its media data scrambled
            const view = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array((data as ArrayBufferView).buffer, (data as ArrayBufferView).byteOffset, (data as ArrayBufferView).byteLength);
            bytes = new Uint8Array(view);
            for (let i = 0; i + 3 < bytes.length; i += 1) {
              if (bytes[i] === 0x6d && bytes[i + 1] === 0x64 && bytes[i + 2] === 0x61 && bytes[i + 3] === 0x74) {
                for (let j = i + 4; j < bytes.length; j += 1) bytes[j]! ^= 0xa5;
                break;
              }
            }
          }
          return orig.call(this, bytes as Uint8Array<ArrayBuffer>);
        }
        return orig.call(this, data);
      };
    }, { m: mode, n: times });
    const disarm = async () => page.evaluate(() => {
      const w = window as unknown as { origAppend?: SourceBuffer['appendBuffer'], badAppends: number };
      if (w.origAppend) SourceBuffer.prototype.appendBuffer = w.origAppend;
      return w.badAppends;
    });
    const seekMaster = async (t: number) => page.evaluate((tt) => { const m = document.querySelector('video:not([data-sequence-player])') as HTMLVideoElement; m.pause(); m.currentTime = tt; }, t);
    const landOn = async (k: number, label: string) => {
      await page.locator(`[role="button"][title^="${files[k]!}"]`).first().click();
      await wait(1500);
      return { item: k + 1, expected: firstId + k, got: await readCode(`${label}-item${k + 1}`) };
    };

    await step('open', async () => {
      await open(...files);
      await page.waitForSelector('video[data-sequence-player]', { timeout: 60_000 });
      note('readyAfterOpen', await waitReady());
      await wait(1000);
      note('landingBefore', await landOn(2, 'before'));
    });

    for (const mode of ['box', 'mdat'] as const) {
      // eslint-disable-next-line no-await-in-loop
      await step(`one-restart-${mode}`, async () => {
        const w0 = warnings.length;
        await tagPlayer(`before-${mode}`);
        await arm(mode, 1);
        // far from what is buffered (and from the other steps' targets), so new parts are appended. Needs a set longer than
        // the player keeps buffered (about 60 s ahead): SET=big
        const k = mode === 'box' ? files.length - 2 : Math.floor(files.length * 0.7);
        await seekMaster(starts[k]! + 0.1);
        let tag = '';
        for (let i = 0; i < 80; i += 1) { // eslint-disable-line no-await-in-loop
          tag = await playerTag();
          if (tag !== `before-${mode}`) break;
          await wait(100);
        }
        const bad = await disarm();
        note(`one-restart-${mode}.badAppends`, bad);
        note(`one-restart-${mode}.playerAfter`, tag);
        note(`one-restart-${mode}.warnings`, warnings.slice(w0));
        note(`one-restart-${mode}.readyAfterRestart`, await waitReady());
        await wait(1000);
        note(`one-restart-${mode}.landings`, [await landOn(k, `after-${mode}`), await landOn(1, `after-${mode}`)]);
      });
    }

    await step('give-up-after-3', async () => {
      const w0 = warnings.length;
      await tagPlayer('before-giveup');
      await arm('box', 1000);
      await seekMaster(starts[Math.floor(files.length * 0.4)]! + 0.1);
      let gone = false;
      for (let i = 0; i < 150; i += 1) { // eslint-disable-line no-await-in-loop
        if (await seqVideo.count() === 0) { gone = true; break; }
        await wait(100);
      }
      const bad = await disarm();
      note('give-up-after-3.badAppends', bad);
      note('give-up-after-3.sequencePlayerRemoved', gone);
      note('give-up-after-3.warnings', warnings.slice(w0));
      await wait(1000);
      await shot('after-give-up');
      // the fallback: the main player is what is left
      note('give-up-after-3.mainVideo', await page.evaluate(() => { const m = document.querySelector('video:not([data-sequence-player])') as HTMLVideoElement | null; return m && { readyState: m.readyState, error: m.error?.message ?? null, src: m.currentSrc.slice(0, 40) }; }));
    });
    if (failed.length) throw new Error(`steps failed: ${failed.join(', ')}`);
  },
};
export default scenario;
