// Loads merged outputs in the app's player (<video>, Chromium) and captures frames at given times; optionally records real-time playback (captureStream + MediaRecorder).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, basename } from 'node:path';
import type { Scenario } from '../lib/scenario.ts';

const planPath = process.env['CHROMIUM_PLAN'] ?? '/tmp/bobcut-scratch/min/chromium-plan.json';
const scenario: Scenario = {
  description: 'capture frames/playback of merged files in the app player',
  async run({ open, page, wait, note, log, outDir, shot }) {
    const plan = JSON.parse(await readFile(planPath, 'utf8')) as { items: { file: string, times: number[], recordSec?: number }[] };
    const dir = join(outDir, 'chromium'); await mkdir(dir, { recursive: true });
    let first = true;
    for (const item of plan.items) {
      if (first) {
        // the first file goes through the app's own open; later ones are loaded into the same <video> element directly
        // (opening another file through the app asks a question in a native dialog the rig can't answer)
        await open(item.file);
        first = false;
      } else {
        await page.evaluate((url) => { const v = document.querySelector('video')!; v.src = url; v.load(); }, `file://${encodeURI(item.file)}`);
      }
      await page.waitForFunction((name) => { const v = document.querySelector('video'); return v != null && decodeURI(v.src).includes(name) && v.readyState >= 2; }, basename(item.file), { timeout: 60_000 });
      await wait(500);
      await shot(basename(item.file));
      const res = await page.evaluate(async ({ times, recordSec }) => {
        const v = document.querySelector('video')!;
        v.pause(); v.muted = true;
        const errors: string[] = [];
        v.addEventListener('error', () => errors.push(String(v.error?.message)));
        const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
        const ctx = c.getContext('2d')!;
        const frames: { t: number, png: string, presented?: number }[] = [];
        for (const t of times) {
          const seeked = await new Promise<boolean>((r) => { v.addEventListener('seeked', () => r(true), { once: true }); setTimeout(() => r(false), 3000); v.currentTime = t; });
          if (!seeked) { errors.push(`seek to ${t} timed out`); continue; }
          const meta = await new Promise<VideoFrameCallbackMetadata | undefined>((r) => { const id = v.requestVideoFrameCallback((_n, m) => r(m)); setTimeout(() => { v.cancelVideoFrameCallback(id); r(undefined); }, 1000); });
          ctx.drawImage(v, 0, 0);
          frames.push({ t, png: c.toDataURL('image/png'), presented: meta?.mediaTime });
        }
        let webm: string | undefined;
        if (recordSec) {
          if (v.currentTime !== 0) {
            await new Promise((r) => { v.addEventListener('seeked', r, { once: true }); setTimeout(r, 3000); v.currentTime = 0; });
          }
          const stream = (v as HTMLVideoElement & { captureStream: () => MediaStream }).captureStream();
          const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' });
          const chunks: Blob[] = [];
          rec.ondataavailable = (e) => chunks.push(e.data);
          rec.start(1000);
          await Promise.race([v.play(), new Promise((r) => setTimeout(r, 3000))]);
          await new Promise((r) => setTimeout(r, recordSec * 1000));
          rec.stop(); v.pause();
          await new Promise((r) => { rec.onstop = r; setTimeout(r, 5000); });
          const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
          let s = ''; for (let i = 0; i < buf.length; i += 1) s += String.fromCharCode(buf[i]!);
          webm = btoa(s);
        }
        return { frames, webm, errors, size: [v.videoWidth, v.videoHeight], duration: v.duration };
      }, { times: item.times, recordSec: item.recordSec });
      for (const f of res.frames) await writeFile(join(dir, `${basename(item.file)}@${f.t.toFixed(3)}.png`), Buffer.from(f.png.split(',')[1]!, 'base64'));
      if (res.webm) await writeFile(join(dir, `${basename(item.file)}.webm`), Buffer.from(res.webm, 'base64'));
      note(basename(item.file), { errors: res.errors, size: res.size, duration: res.duration, presented: res.frames.map((f) => [f.t, f.presented]) });
      log('done', item.file);
    }
  },
};
export default scenario;
