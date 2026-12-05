// Characterise the weak spot: frames dropped while playing across a boundary right after a burst of seeks (parts still loading).
import type { Scenario } from '../lib/scenario.ts';

const scenario: Scenario = {
  description: 'Sequence player: drops after a seek burst vs after buffering has settled',
  config: { simpleMode: false, exportConfirmEnabled: false, askBeforeClose: false },
  async run(ctx) {
    const { open, setFiles, wait, note, page } = ctx;
    const files = (await setFiles('big')).slice(0, 300);
    await open(...files);
    await page.waitForSelector('video[data-sequence-player]', { timeout: 60_000 });
    await wait(3000);
    const results: unknown[] = [];
    for (const [label, settleMs, burst] of [['burst+0.8s', 800, true], ['burst+5s', 5000, true], ['noburst+0.8s', 800, false], ['burst+0.8s', 800, true], ['burst+5s', 5000, true]] as const) {
      for (const boundary of [100, 202, 404]) {
        // eslint-disable-next-line no-await-in-loop
        const r = await page.evaluate(async ({ b, settle, doBurst }) => {
          const v = document.querySelector('video[data-sequence-player]') as HTMLVideoElement;
          const master = document.querySelector('video:not([data-sequence-player])') as HTMLVideoElement;
          master.pause();
          if (doBurst) for (let k = 0; k < 12; k += 1) { master.currentTime = (k * 47.3) % 590; await new Promise((r2) => { setTimeout(r2, 60); }); }
          master.currentTime = b - 1;
          await new Promise((r2) => { setTimeout(r2, settle); });
          const longTasks: number[] = [];
          const po = new PerformanceObserver((list) => list.getEntries().forEach((e) => longTasks.push(Math.round(e.duration))));
          po.observe({ type: 'longtask', buffered: false });
          const q0 = v.getVideoPlaybackQuality();
          const frames: { now: number, t: number, p: number }[] = [];
          const cb = (now: number, meta: { mediaTime: number, presentedFrames: number }) => { frames.push({ now, t: meta.mediaTime - 0.25, p: meta.presentedFrames }); v.requestVideoFrameCallback(cb); };
          v.requestVideoFrameCallback(cb);
          await master.play();
          await new Promise((r2) => { setTimeout(r2, 2200); });
          master.pause();
          po.disconnect();
          const q1 = v.getVideoPlaybackQuality();
          const jumps = frames.slice(1).map((f, i) => f.t - frames[i]!.t);
          const coalesced = frames.slice(1).filter((f, i) => f.p - frames[i]!.p > 1).length;
          return { b, coalescedCallbacks: coalesced, presented: frames.at(-1)!.p - frames[0]!.p, frames: frames.length, jumps: jumps.filter((d) => d > 0.05).length, dropped: q1.droppedVideoFrames - q0.droppedVideoFrames, longTasks: longTasks.length, longestTaskMs: Math.max(0, ...longTasks), jumpAt: frames.slice(1).filter((f, i) => f.t - frames[i]!.t > 0.05).map((f) => f.t.toFixed(2)).join(' ') };
        }, { b: boundary, settle: settleMs, doBurst: burst });
        results.push({ label, ...(r as object) });
      }
    }
    note('weak', results);
  },
};
export default scenario;
