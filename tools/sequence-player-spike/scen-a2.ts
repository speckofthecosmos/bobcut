// (a2) The list plays at full quality with the sequence player: selecting an item lands exactly on its first frame,
// seeks are fast, and every frame is shown where items meet.
import { join } from 'node:path';
import type { Scenario } from '../lib/scenario.ts';
import { probe } from '../lib/ff.ts';
import { readCodeAt } from '../lib/code.ts';

const SET = process.env['SET'] ?? 'matching';
const COUNT = Number(process.env['COUNT'] ?? 10);

const scenario: Scenario = {
  description: 'Sequence player: exact landing on items, seek latency, boundary smoothness',
  config: { simpleMode: false, exportConfirmEnabled: false, askBeforeClose: false },
  async run(ctx) {
    const { action, open, setFiles, shot, wait, note, page, log, outDir } = ctx;
    const failed: string[] = []; // steps keep going after a failure; the scenario still fails at the end
    const step = async (name: string, fn: () => Promise<void>) => {
      try { await fn(); note(`${name}.ok`, true); } catch (err) { failed.push(name); note(`${name}.error`, String(err)); log('STEP FAILED', name, err); await shot(`${name}-failed`).catch(() => {}); }
    };
    const seqVideo = page.locator('video[data-sequence-player]');
    const readCode = async (label: string) => {
      const path = join(outDir, `seq-${label}.png`);
      await seqVideo.screenshot({ path });
      return (await readCodeAt(path, 0))?.value;
    };
    const ranges = async () => page.evaluate(() => JSON.stringify((document.querySelector('video[data-sequence-player]') as unknown as { sequencePlayer?: { getBufferedRanges: () => unknown } }).sequencePlayer?.getBufferedRanges()));
    const files = (await setFiles(SET)).slice(0, COUNT);
    const durations = await Promise.all(files.map(async (f) => Number((await probe(f)).format.duration)));
    const starts = durations.map((_d, i) => durations.slice(0, i).reduce((a, b) => a + b, 0));
    const firstId = SET === 'big' ? 301 : SET === 'mixed' ? 101 : 1;

    await step('open', async () => {
      await open(...files);
      await page.waitForSelector('video[data-sequence-player]', { timeout: 60_000 });
      for (let i = 0; i < 100; i += 1) { // eslint-disable-line no-await-in-loop
        if (await seqVideo.evaluate((v: HTMLVideoElement) => v.readyState >= 2)) break;
        await wait(100);
      }
      await wait(1000);
      await shot('sequence-open');
      note('sequencePlayerPresent', await seqVideo.count());
      note('rangesAfterOpen', await ranges());
    });

    await step('rows-land-on-first-frame', async () => {
      const picks = [...new Set([4, 1, Math.min(8, files.length - 1), files.length - 1, 0])];
      const seen: { item: number, expected: number, got: number | undefined, ms: number }[] = [];
      for (const k of picks) {
        // measure: time from the click to the sequence player presenting a frame near the item start
        await page.evaluate(() => { (window as unknown as { seqFrames: number[] }).seqFrames = []; const v = document.querySelector('video[data-sequence-player]') as HTMLVideoElement; const cb = (now: number) => { (window as unknown as { seqFrames: number[] }).seqFrames.push(now); v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb); }); // eslint-disable-line no-await-in-loop
        const t0 = await page.evaluate(() => performance.now()); // eslint-disable-line no-await-in-loop
        await page.locator(`[role="button"][title^="${files[k]!}"]`).first().click(); // eslint-disable-line no-await-in-loop
        await wait(1200); // eslint-disable-line no-await-in-loop
        const frames: number[] = await page.evaluate(() => (window as unknown as { seqFrames: number[] }).seqFrames); // eslint-disable-line no-await-in-loop
        seen.push({ item: k + 1, expected: firstId + k, got: await readCode(`item${k + 1}`), ms: frames.length > 0 ? Math.round(frames.at(-1)! - t0) : -1 }); // eslint-disable-line no-await-in-loop
      }
      note('rowLanding', seen);
      note('rangesAfterRows', await ranges());
    });

    await step('seek-latency', async () => {
      const lat: number[] = [];
      for (let k = 0; k < 12; k += 1) {
        const target = ((k * 0.618) % 1) * (starts.at(-1)! + durations.at(-1)! - 1);
        // eslint-disable-next-line no-await-in-loop
        const ms = await page.evaluate(async (t) => {
          const v = document.querySelector('video[data-sequence-player]') as HTMLVideoElement;
          return new Promise<number>((resolve) => {
            const t0 = performance.now();
            const check = (now: number, meta: { mediaTime: number }) => { if (Math.abs(meta.mediaTime - 0.25 - t) < 0.1) resolve(Math.round(now - t0)); else v.requestVideoFrameCallback(check); };
            v.requestVideoFrameCallback(check);
            const master = document.querySelector('video:not([data-sequence-player])') as HTMLVideoElement;
            master.currentTime = t;
            setTimeout(() => resolve(-1), 3000);
          });
        }, target);
        lat.push(ms);
      }
      note('rangesAfterSeeks', await ranges());
      note('seekLatencyMs', { all: lat, median: lat.toSorted((a, b) => a - b)[6], max: Math.max(...lat), failed: lat.filter((x) => x < 0).length });
    });

    await step('play-across-boundaries', async () => {
      const results: unknown[] = [];
      for (const k of [1, Math.min(4, files.length - 1)]) {
        const b = starts[k]!;
        // eslint-disable-next-line no-await-in-loop
        const r = await page.evaluate(async (boundary) => {
          const v = document.querySelector('video[data-sequence-player]') as HTMLVideoElement;
          const master = document.querySelector('video:not([data-sequence-player])') as HTMLVideoElement;
          master.pause(); master.currentTime = boundary - 1;
          await new Promise((r2) => { setTimeout(r2, 800); });
          const frames: { now: number, t: number, p: number }[] = [];
          const cb = (now: number, meta: { mediaTime: number, presentedFrames: number }) => { frames.push({ now, t: meta.mediaTime - 0.25, p: meta.presentedFrames }); v.requestVideoFrameCallback(cb); };
          v.requestVideoFrameCallback(cb);
          const dropped0 = v.getVideoPlaybackQuality().droppedVideoFrames;
          // every 100 ms: how far the picture is behind the clock (ms), the player's rate, frames dropped so far
          const drifts: string[] = [];
          const driftTimer = setInterval(() => drifts.push(`${Math.round((master.currentTime - (v.currentTime - 0.25)) * 1000)}@${v.playbackRate}/d${v.getVideoPlaybackQuality().droppedVideoFrames - dropped0}`), 100);
          const tPlay = performance.now();
          let firstFrameAfterPlay = -1;
          const first = (now: number) => { firstFrameAfterPlay = Math.round(now - tPlay); };
          v.requestVideoFrameCallback(first);
          await master.play();
          await new Promise((r2) => { setTimeout(r2, 2200); });
          const state = { paused: v.paused, readyState: v.readyState, ct: (v.currentTime - 0.25).toFixed(3), mct: master.currentTime.toFixed(3), rate: v.playbackRate, buffered: Array.from({ length: v.buffered.length }, (_x, i) => `${(v.buffered.start(i) - 0.25).toFixed(2)}-${(v.buffered.end(i) - 0.25).toFixed(2)}`).join(' '), err: v.error?.message, tracks: (v as unknown as { sequencePlayer: { getBufferedRanges: () => unknown, getBufferedParts: () => unknown } }).sequencePlayer.getBufferedRanges(), parts: (v as unknown as { sequencePlayer: { getBufferedParts: () => unknown } }).sequencePlayer.getBufferedParts() };
          clearInterval(driftTimer);
          master.pause();
          const gaps = frames.slice(1).map((f, i) => f.now - frames[i]!.now);
          const jumps = frames.slice(1).map((f, i) => f.t - frames[i]!.t);
          // a callback can report several presented frames at once under main-thread load (presentedFrames advances by more than 1):
          // those frames were shown, only not reported. A real skip is a media jump of more than one frame with presentedFrames + 1.
          const presentedSteps = frames.slice(1).map((f, i) => f.p - frames[i]!.p);
          const trueSkips = jumps.filter((d, i) => d > 0.05 && presentedSteps[i] === 1).length;
          const coalescedCallbacks = presentedSteps.filter((d) => d > 1).length;
          const fps = 30;
          const mediaFramesCovered = frames.length > 1 ? Math.round((frames.at(-1)!.t - frames[0]!.t) * fps) + 1 : frames.length;
          const presented = frames.length > 1 ? frames.at(-1)!.p - frames[0]!.p + 1 : frames.length;
          return { state, boundary, callbacks: frames.length, presented, mediaFramesCovered, trueSkips, coalescedCallbacks, droppedVideoFrames: v.getVideoPlaybackQuality().droppedVideoFrames - dropped0, firstFrameAfterPlayMs: firstFrameAfterPlay, driftMsAtRateDropped: drifts.join(' '), maxWallGapMs: Math.round(Math.max(...gaps)), mediaJumpsOver1Frame: jumps.filter((d) => d > 0.05).length, backwards: jumps.filter((d) => d < -0.001).length, around: frames.filter((f) => Math.abs(f.t - boundary) < 0.15).map((f) => `${f.t.toFixed(3)}(p${f.p})`).join(' ') };
        }, b);
        results.push(r);
      }
      note('boundaries', results);
    });

    await action('closeBatch');
    await wait(1500);
    if (failed.length) throw new Error(`steps failed: ${failed.join(', ')}`);
  },
};
export default scenario;
