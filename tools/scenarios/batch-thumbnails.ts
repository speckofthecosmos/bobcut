// Exercises the batch list thumbnails (batch-thumbnails branch). PHASE = matching | big | types | toggle; SIMPLE=0 for advanced mode.
// Thumbnail ffmpeg commands are only in ffmpeg-commands.txt if the app logs them (renderThumbnail passes logCli:false), so the
// scenario also polls `ps` for thumbnail processes (scale=-2:56) to get max concurrency and a count.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Scenario } from '../lib/scenario.ts';
import { readCodeAt } from '../lib/code.ts';

const exec = promisify(execFile);
const phase = process.env['PHASE'] ?? 'matching';
const typesDir = process.env['TYPES_DIR'] ?? '';

const scenario: Scenario = {
  description: 'Batch list thumbnails: appearance, laziness, concurrency, types, setting toggle',
  config: { simpleMode: process.env['SIMPLE'] !== '0', ...(process.env['WRAP_DIR'] && { customFfPath: process.env['WRAP_DIR'] }) },
  async run({ openSet, open, waitText, wait, shot, page, note, assert, action, outDir, log }) {
    const seen = new Set<string>();
    let maxConc = 0;
    let polling = true;
    const poll = (async () => {
      while (polling) {
        try {
          const { stdout } = await exec('ps', ['-axo', 'pid=,command=']);
          const procs = stdout.split('\n').filter((l) => l.includes('scale=-2:56') && !l.includes('ps -axo'));
          maxConc = Math.max(maxConc, procs.length);
          procs.forEach((l) => seen.add(l.trim().split(/\s+/)[0]!));
        } catch { /* ignore */ }
        await new Promise((r) => { setTimeout(r, 15); });
      }
    })();

    const domInfo = () => page.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>('[role=button][title^="/"]')];
      const list = rows[0]?.parentElement ?? null;
      const lr = list?.getBoundingClientRect();
      const vis = rows.filter((r) => { const b = r.getBoundingClientRect(); return lr && b.bottom > lr.top && b.top < lr.bottom; });
      return {
        total: rows.length,
        imgs: rows.filter((r) => r.querySelector('img')).length,
        visibleRows: vis.length,
        visibleImgs: vis.filter((r) => r.querySelector('img')).length,
        heights: [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height * 10) / 10))],
        // name is clipped when the inner span is wider than its clipping parent
        nameClipped: vis.filter((r) => { const s = r.querySelector('span'); return s && s.parentElement && s.getBoundingClientRect().width > s.parentElement.getBoundingClientRect().width + 1; }).length,
        listWidth: list?.getBoundingClientRect().width,
        scrollTop: list?.scrollTop, scrollHeight: list?.scrollHeight, clientHeight: list?.clientHeight,
      };
    });
    const scrollList = (to: 'top' | 'bottom') => page.evaluate((t) => {
      const row = document.querySelector<HTMLElement>('[role=button][title^="/"]');
      const list = row?.parentElement;
      if (list) list.scrollTop = t === 'bottom' ? list.scrollHeight : 0;
    }, to);

    const wrapCount = async () => (await readFile(process.env['WRAP_LOG'] ?? '/dev/null', 'utf8').catch(() => '')).split('\n').filter((l) => l.startsWith('S ')).length;
    const settle = async () => { for (let i = 0; i < 30; i += 1) { const d = await domInfo(); if (d.visibleImgs === d.visibleRows) return; await wait(500); } };
    const step = async <T>(name: string, fn: () => Promise<T>) => { const t = Date.now(); const r = await fn(); note(`ms:${name}`, Date.now() - t); return r; };

    const saveThumbs = async (tag: string) => {
      const dir = join(outDir, `thumbs-${tag}`);
      await mkdir(dir, { recursive: true });
      const items = await page.evaluate(async () => {
        const out: { path: string, data: string | null }[] = [];
        for (const r of document.querySelectorAll<HTMLElement>('[role=button][title^="/"]')) {
          const img = r.querySelector('img');
          if (!img) { out.push({ path: r.title, data: null }); continue; }
          const buf = await (await fetch(img.src)).arrayBuffer();
          out.push({ path: r.title, data: btoa(String.fromCharCode(...new Uint8Array(buf))) });
        }
        return out;
      });
      const res: Record<string, unknown> = {};
      for (const it of items) {
        const name = it.path.split('/').pop()!;
        if (!it.data) { res[name] = 'no-img'; continue; }
        const f = join(dir, `${name}.jpg`);
        await writeFile(f, Buffer.from(it.data, 'base64'));
        try { res[name] = (await readCodeAt(f, 0))?.value ?? 'unreadable'; } catch (e) { res[name] = `err ${(e as Error).message.slice(0, 40)}`; }
      }
      return res;
    };

    const finish = async () => {
      polling = false; await poll;
      note('thumbProcsSeen(ps poll, unreliable)', seen.size); note('maxConcurrentThumbProcs(ps poll)', maxConc);
      // With WRAP_DIR (a wrapper script as customFfPath that logs S/E timestamps for each thumbnail command and delays it 0.3 s) get exact numbers
      const wrapLog = process.env['WRAP_LOG'];
      if (wrapLog) {
        const evs = (await readFile(wrapLog, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => l.split(' ')).map(([k, t, pid]) => ({ k, t: Number(t), pid }));
        const starts = evs.filter((e) => e.k === 'S').length;
        let cur = 0; let max = 0;
        for (const e of [...evs].sort((a, b) => a.t - b.t || (a.k === 'E' ? -1 : 1))) { cur += e.k === 'S' ? 1 : -1; max = Math.max(max, cur); }
        note('thumbCommandsStarted', starts); note('maxConcurrentThumbCommands', max);
      }
      const cl = await readFile(join(outDir, 'console.log'), 'utf8').catch(() => '');
      note('consoleErrors', cl.split('\n').filter((l) => /^(error|warning):/.test(l)).slice(0, 10));
    };

    if (phase === 'matching') {
      const files = await step('open', () => openSet('matching'));
      await waitText(files[0]!.split('/').pop()!, 60_000);
      await wait(1000); await settle();
      await shot('matching-top');
      const d = await domInfo(); note('matching', d);
      assert(d.visibleImgs > 0 && d.visibleImgs === d.visibleRows, `all visible rows have thumbnails (${d.visibleImgs}/${d.visibleRows})`);
      assert(d.heights.length === 1, `constant row height ${JSON.stringify(d.heights)}`);
      note('codes', await saveThumbs('matching'));
      await finish();
    } else if (phase === 'big') {
      const files = await step('open', () => openSet('big'));
      await waitText(files[0]!.split('/').pop()!, 60_000);
      await wait(3000);
      const before = await domInfo(); note('bigBeforeScroll', before);
      note('thumbCmdsBeforeScroll', await wrapCount());
      await shot('big-top');
      // responsiveness probe: longest gap between animation frames during a fast scroll
      await page.evaluate(() => { const w = window as unknown as { __gaps: number[] }; w.__gaps = []; let last = performance.now(); const f = () => { const n = performance.now(); w.__gaps.push(n - last); last = n; requestAnimationFrame(f); }; requestAnimationFrame(f); });
      await step('fastScrollToBottom', async () => {
        for (let i = 1; i <= 10; i += 1) { await page.evaluate((fr) => { const row = document.querySelector<HTMLElement>('[role=button][title^="/"]'); const l = row?.parentElement; if (l) l.scrollTop = l.scrollHeight * fr; }, i / 10); await wait(30); }
      });
      const gaps = await page.evaluate(() => (window as unknown as { __gaps: number[] }).__gaps);
      note('maxFrameGapMs', Math.round(Math.max(...gaps)));
      note('thumbCmdsRightAfterScroll', await wrapCount());
      await wait(1000);
      for (let i = 0; i < 20; i += 1) { const d = await domInfo(); if (d.visibleImgs === d.visibleRows) break; await wait(500); }
      const after = await domInfo(); note('bigAfterScroll', after);
      note('thumbCmdsAfterSettling', await wrapCount());
      await shot('big-bottom');
      note('codesBottom', await saveThumbs('big-bottom'));
      assert(after.visibleImgs === after.visibleRows, `bottom visible rows have thumbnails (${after.visibleImgs}/${after.visibleRows})`);
      assert(await wrapCount() < 100, `fast scroll skipped rows: ${await wrapCount()} thumbnail commands of 300`);
      await finish();
    } else if (phase === 'types') {
      const names = ['a1-audio.m4a', 'j1-junk.mp4', 'm01.mp4', 'm02.mp4', 'i1-landscape.jpg', 'i3-landscape.png'];
      await open(...names.map((n) => join(typesDir, n)));
      await waitText('i3-landscape.png', 60_000);
      await wait(3000);
      await shot('types');
      const info = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[role=button][title^="/"]')].map((r) => `${r.title.split('/').pop()}: ${r.querySelector('img') ? 'img' : 'icon'}`));
      note('rows', info);
      note('codes', await saveThumbs('types'));
      await finish();
    } else if (phase === 'toggle') {
      const files = await step('open', () => openSet('matching'));
      await waitText(files[0]!.split('/').pop()!, 60_000);
      await wait(1000); await settle();
      note('on', await domInfo());
      await shot('toggle-on');
      await action('toggleSettings').catch(() => undefined);
      await wait(800);
      await shot('settings');
      const sw = page.locator('tr', { hasText: 'Show thumbnails in batch file list' }).getByRole('switch');
      assert(await sw.count() === 1, 'setting row present');
      await sw.click();
      await wait(500);
      await page.keyboard.press('Escape');
      await wait(800);
      const off = await domInfo(); note('off', off);
      await shot('toggle-off');
      const hasIcons = await page.evaluate(() => [...document.querySelectorAll('[role=button][title^="/"]')].every((r) => !r.querySelector('img') && r.querySelector('svg')));
      assert(off.imgs === 0 && hasIcons, 'icons return when off');
      const before = await wrapCount();
      await scrollList('bottom'); await wait(1500); await shot('toggle-off-bottom');
      note('thumbCmdsAfterOffScroll', (await wrapCount()) - before);
      assert(await wrapCount() === before, 'no thumbnail commands after off');
      // remove a row, close the batch
      const n0 = (await domInfo()).total;
      await page.locator('[role=button][title^="/"]').first().locator('svg[role=button]').click();
      await wait(800);
      note('rowsAfterRemove', [n0, (await domInfo()).total]);
      await shot('after-remove');
      await action('closeBatch').catch((e: Error) => log('closeBatch', e.message));
      await wait(1000);
      await shot('after-close');
      await finish();
    }
  },
};
export default scenario;
