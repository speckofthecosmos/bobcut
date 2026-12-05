import type { Scenario } from '../lib/scenario.ts';
const scenario: Scenario = {
  description: 'Sequence player drift vs the app clock while playing',
  config: { simpleMode: false, exportConfirmEnabled: false, askBeforeClose: false },
  async run(ctx) {
    const { open, setFiles, wait, note, page } = ctx;
    const set = process.env['SET'] ?? 'big';
    const files = (await setFiles(set)).slice(0, Number(process.env['COUNT'] ?? 300));
    await open(...files);
    await page.waitForSelector('video[data-sequence-player]', { timeout: 60_000 });
    await wait(3000);
    const r = await page.evaluate(async () => {
      const v = document.querySelector('video[data-sequence-player]') as HTMLVideoElement;
      const master = document.querySelector('video:not([data-sequence-player])') as HTMLVideoElement;
      master.currentTime = 5; await new Promise((r2) => { setTimeout(r2, 2000); });
      const samples: string[] = []; let waiting = 0; let seeks = 0;
      v.addEventListener('waiting', () => { waiting += 1; }); v.addEventListener('seeking', () => { seeks += 1; });
      await master.play();
      for (let k = 0; k < 40; k += 1) { samples.push(`${(master.currentTime).toFixed(3)}/${(v.currentTime - 0.25).toFixed(3)}/${v.readyState}/${v.paused ? 'P' : 'p'}/${master.playbackRate}/${v.playbackRate}`); await new Promise((r2) => { setTimeout(r2, 50); }); }
      master.pause();
      return { waiting, seeks, samples };
    });
    note('drift', r);
  },
};
export default scenario;
