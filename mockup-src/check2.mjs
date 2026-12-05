// Real-mouse checks of the mockup in chromium, webkit and firefox (headless).
// Run: ENGINES=chromium,webkit,firefox node check2.mjs   (SHOTS=<dir> to choose where screenshots go)
// LOOK=aura|losslesscut runs every check in that look (default: the page's default, Aura).
import { createRequire } from 'node:module';
const require = createRequire(new URL('../tools/package.json', import.meta.url));
const pw = require('playwright-core');

const FILE = new URL('../index.html', import.meta.url).href;
const SHOTS = process.env.SHOTS || '/tmp/bobcut-scratch/ribbon/shots3/';
const ENGINES = (process.env.ENGINES || 'chromium,webkit,firefox').split(',');
const LOOK = process.env.LOOK || '';
const TAG = LOOK ? `${LOOK}-` : '';
const results = [];
const ok = (eng, name, cond, detail = '') => { results.push({ eng, name, pass: !!cond, detail }); console.log(`${cond ? 'PASS' : 'FAIL'}  [${eng}] ${name}${detail ? '  ' + detail : ''}`); };

async function open(browser, w, h, storage, look = LOOK) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  if (look) await ctx.addInitScript((l) => { try { localStorage.setItem('lcm-look', l); } catch (e) { /* ignore */ } }, look);
  const page = await ctx.newPage();
  const errors = [], requests = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => { if (r.url() !== FILE) requests.push(r.url()); });
  await page.goto(FILE);
  if (storage) { await page.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage); await page.reload(); }
  await page.waitForTimeout(300);
  return { page, ctx, errors, requests };
}
const names = (page) => page.evaluate(() => window.__mock.items.map((it) => it.k === 'group' ? `G[${it.items.map((c) => c.k === 'clip' ? c.clip.replace(/\.\w+$/, '') : 'photo').join(',')}]` : it.k === 'clip' ? it.clip.replace(/\.\w+$/, '') : 'photo'));
const objs = (page) => page.evaluate(() => window.__view.objs());
const zoom = (page) => page.evaluate(() => window.__view.zoom);
const center = (o) => ({ x: o.x + Math.min(o.w, 200) / 2, y: o.y + o.h / 2 });
async function clearAll(page) { await page.click('#startOver'); await page.waitForTimeout(350); }
const settle = (page) => page.waitForTimeout(900);

// a real mouse drag: press, move in steps, re-aim at a target computed after the drag starts, release
async function mouseDrag(page, from, aim) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 4, { steps: 3 });
  await page.waitForTimeout(80);
  let to = await aim();
  await page.mouse.move(to.x, to.y, { steps: 14 });
  await page.waitForTimeout(320);
  to = await aim();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.waitForTimeout(320);
  return to;
}

async function scripted(E, browser) {
  const { page, ctx, errors, requests } = await open(browser, 1440, 900);

  // 1. drop: fit fills the table
  await page.click('[data-demo="drop"]');
  await settle(page);
  let n = await names(page);
  ok(E, 'drop: 12 strips sorted by name', n.join() === 'IMG_4410,shot_01,shot_02,shot_03,shot_04,shot_05,shot_06,shot_07,shot_09,shot_10,shot_11,shot_12', n.join());
  const fill = await page.evaluate(() => ({ used: document.querySelector('#surface').scrollHeight, h: document.querySelector('#table').clientHeight, sh: window.__view.zoom.SH }));
  ok(E, 'fit fills the table, no scroll', fill.used <= fill.h + 1 && fill.used >= fill.h * 0.75, `${fill.used}/${fill.h}px, strips ${fill.sh}px`);
  const ftext = (await page.textContent('#findText')).replace(/\s+/g, ' ');
  ok(E, 'summary line', /6 of 12 clips have a repeated loop/.test(ftext) && /2 don't match the rest/.test(ftext), ftext.slice(0, 100));
  ok(E, 'findings on the strips', (await page.locator('.frag .mis').count()) === 2 && (await page.locator('.frag[data-first="1"][title*="repeated loop"]').count()) === 6);
  let o = await objs(page);
  await page.mouse.move(o[1].x + o[1].w * 0.5, o[1].y + 30, { steps: 4 });
  await page.waitForTimeout(150);
  ok(E, 'skim: enlarged frame + skimmer on the strip', await page.isVisible('#loupe') && await page.isVisible('#skim'));

  // 2. click a strip: the table zooms to it, the strip stays under the pointer
  const z0 = await zoom(page);
  o = await objs(page);
  const click = { x: o[2].x + o[2].w * 0.3, y: o[2].y + o[2].h * 0.5 };
  const tClick = await page.evaluate(({ x, y }) => window.__view.timeAt(x, y), click);
  await page.mouse.click(click.x, click.y);
  await page.waitForTimeout(500);
  let z = await zoom(page);
  ok(E, 'click zooms to the strip', z.pps > z0.pps * 1.2 && z.ret === 'fit', `${z0.pps.toFixed(1)} -> ${z.pps.toFixed(1)} px/s`);
  const sp = await page.evaluate((t) => window.__view.screenPos(t), tClick);
  ok(E, 'clicked moment stays on the pointer line', sp && Math.abs(sp.y + sp.h / 2 - click.y) < sp.h / 2 + 2, sp ? `${(sp.y + sp.h / 2).toFixed(0)} vs ${click.y.toFixed(0)}` : 'none');
  await page.screenshot({ path: `${SHOTS}${TAG}${E}-02-zoomed.png` });

  // 3. cut where the pointer is (B)
  o = await objs(page);
  await page.mouse.move(o[2].x + o[2].total * 0.6, o[2].y + 30, { steps: 5 });
  await page.waitForTimeout(150);
  await page.keyboard.press('b');
  await page.waitForTimeout(450);
  n = await names(page);
  ok(E, 'cut: one strip becomes two', n.length === 13 && n[2] === 'shot_02' && n[3] === 'shot_02', n.slice(0, 5).join());
  const pieces = await page.evaluate(() => window.__mock.items.slice(2, 4).map((it) => [it.in, it.out]));
  ok(E, 'cut lands at the pointed moment (60% of 9 s)', Math.abs(pieces[0][1] - 5.4) < 0.2 && Math.abs(pieces[1][0] - pieces[0][1]) < 1e-9, JSON.stringify(pieces));
  o = await objs(page);
  ok(E, 'visible gap between the two pieces', o[3].x - (o[2].x + o[2].w) > 2 || o[3].y > o[2].y, `${(o[3].x - (o[2].x + o[2].w)).toFixed(1)}px`);
  await page.screenshot({ path: `${SHOTS}${TAG}${E}-03-cut.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  z = await zoom(page);
  ok(E, 'Esc: back to the zoom you had', z.fit && z.ret == null);
  await page.keyboard.press('ControlOrMeta+z');
  ok(E, 'undo cut', (await names(page)).length === 12);

  // 4. zoom controls: keys, wheel about the pointer, slider, fit
  await page.keyboard.press('ControlOrMeta+Equal');
  await page.waitForTimeout(200);
  z = await zoom(page);
  ok(E, 'Cmd+ zooms in', !z.fit && z.pps > z0.pps * 1.5, z.pps.toFixed(1));
  await page.keyboard.press('ControlOrMeta+Minus');
  await page.keyboard.press('ControlOrMeta+0');
  await page.waitForTimeout(500);
  ok(E, 'Cmd-0 fits', (await zoom(page)).fit);
  o = await objs(page);
  const wp = { x: o[4].x + o[4].w * 0.5, y: o[4].y + o[4].h * 0.5 };
  await page.mouse.move(wp.x, wp.y);
  const tw = await page.evaluate(({ x, y }) => window.__view.timeAt(x, y), wp);
  await page.keyboard.down('Control');
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(60); }
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  z = await zoom(page);
  const sp2 = await page.evaluate((t) => window.__view.screenPos(t), tw);
  ok(E, 'pinch / Cmd-scroll zooms about the pointer (rows: same line)', z.pps > z0.pps * 1.3 && sp2 && Math.abs(sp2.y + sp2.h / 2 - wp.y) < sp2.h / 2 + 2, `${z.pps.toFixed(1)} px/s`);
  await page.locator('#zoomSlider').fill('1000');
  await page.waitForTimeout(150);
  z = await zoom(page);
  ok(E, 'slider reaches frame level', Math.abs(z.pps - z.maxPps) < 1, `${z.pps.toFixed(0)} of ${z.maxPps.toFixed(0)} px/s`);
  await page.screenshot({ path: `${SHOTS}${TAG}${E}-04-frame-level.png` });
  await page.click('#zoomFit');
  await page.waitForTimeout(500);
  ok(E, 'Fit button', (await zoom(page)).fit);

  // 5. shift-drop: joined in picture order; the guess is marked
  await clearAll(page);
  await page.click('[data-demo="shiftdrop"]');
  await settle(page);
  n = await names(page);
  ok(E, 'shift-drop: 2 Autojoin groups + outsider', n.join(' | ') === 'G[shot_04,shot_11,shot_01,shot_09,shot_06,shot_02,shot_12] | G[shot_07,shot_03,shot_10,shot_05] | IMG_4410', n.join(' | '));
  ok(E, 'rail: cyan under Autojoin groups, guess marked', (await page.locator('.rail.auto').count()) >= 2 && (await page.locator('.rail.hand').count()) === 0 && (await page.locator('.mark.guess').count()) >= 1);
  ok(E, 'continuity: return line drawn across wrapped lines', (await page.locator('.cont-svg path').count()) === 1);
  await page.screenshot({ path: `${SHOTS}${TAG}${E}-05-shiftdrop.png` });

  // 6. group / ungroup by hand
  await clearAll(page);
  await page.click('[data-demo="drop"]');
  await settle(page);
  o = await objs(page);
  await page.keyboard.down('Shift');
  await page.mouse.click(o[1].x + 10, o[1].y + 30);
  await page.mouse.click(o[3].x + 10, o[3].y + 30);
  await page.keyboard.up('Shift');
  ok(E, 'shift-click: 3 selected, no zoom', (await page.evaluate(() => window.__mock.sel.length)) === 3 && (await zoom(page)).fit);
  const beforeGroup = await page.evaluate(() => JSON.stringify(window.__mock.items));
  await page.mouse.click(o[2].x + 10, o[2].y + 30, { button: 'right' });
  ok(E, 'right-click menu', await page.isVisible('#menu'));
  await page.click('#menu [data-act="group"]');
  await settle(page);
  n = await names(page);
  ok(E, 'group: one object, grey rail', n.length === 10 && n[1] === 'G[shot_01,shot_02,shot_03]' && (await page.locator('.rail.hand').count()) >= 1, n[1]);
  o = await objs(page);
  await page.mouse.click(o[1].x + 10, o[1].y + 30, { button: 'right' });
  await page.click('#menu [data-act="ungroup"]');
  await page.waitForTimeout(400);
  ok(E, 'ungroup(group(x)) == x, rail gone', (await page.evaluate(() => JSON.stringify(window.__mock.items))) === beforeGroup && (await page.locator('.rail').count()) === 0);
  await page.keyboard.press('Escape');
  if (!(await zoom(page)).fit) { await page.keyboard.press('ControlOrMeta+0'); await page.waitForTimeout(500); }

  // 7. drag a strip (rows): IMG_4410 to just before shot_03
  o = await objs(page);
  await mouseDrag(page, center(o[0]), async () => { const cur = await objs(page); const t = cur.find((x) => x.uid === o[3].uid); return { x: t.x + 4, y: t.y + 30 }; });
  ok(E, 'drag: insertion gap shown', await page.isVisible('.ph'));
  await page.mouse.up();
  await page.waitForTimeout(450);
  n = await names(page);
  ok(E, 'drag strip: reordered', n.slice(0, 4).join() === 'shot_01,shot_02,IMG_4410,shot_03', n.slice(0, 4).join());

  // 8. drag a group as one object
  await page.evaluate(() => { const m = window.__mock; m.run('group', [m.items[0].uid, m.items[1].uid]); m.setSel([]); });
  await page.waitForTimeout(450);
  o = await objs(page);
  const gUid = o[0].uid;
  await mouseDrag(page, { x: o[0].x + 12, y: o[0].y + 30 }, async () => { const cur = await objs(page); const t = cur.filter((x) => x.uid !== gUid)[3]; return { x: t.x + t.w - 4, y: t.y + 30 }; });
  const shown = await page.evaluate(() => window.__view.dropIndex);
  await page.mouse.up();
  await page.waitForTimeout(450);
  n = await names(page);
  ok(E, 'drag group: moves as one, lands where the gap was shown', shown >= 3 && n[shown] === 'G[shot_01,shot_02]' && n.length === 11, `gap at ${shown}: ` + n.slice(0, 6).join(' | '));

  // 9. selection box from empty space after the last strip
  o = await objs(page);
  const last = o[o.length - 1];
  const tb = await page.locator('#table').boundingBox();
  const sameLine = o.filter((x) => Math.abs(x.y - last.y) < 2).length;
  await page.mouse.move(Math.min(tb.x + tb.width - 8, last.x + last.w + 40), last.y + last.h + 10);
  await page.mouse.down();
  await page.mouse.move(tb.x + 10, last.y + 10, { steps: 10 });
  await page.mouse.up();
  const selN = await page.evaluate(() => window.__mock.sel.length);
  ok(E, 'selection box', selN === sameLine && selN > 0, `${selN} of ${sameLine} on the last line`);
  await page.keyboard.press('Escape');

  // 10. drag the demo photo control between strips 2 and 3
  const pb = await page.locator('[data-demo="photo"]').boundingBox();
  o = await objs(page);
  await mouseDrag(page, { x: pb.x + 20, y: pb.y + 12 }, async () => { const cur = await objs(page); const t = cur.find((x) => x.uid === o[2].uid); return { x: t.x + 4, y: t.y + 30 }; });
  await page.mouse.up();
  await page.waitForTimeout(450);
  n = await names(page);
  ok(E, 'drag demo photo between strips', n[2] === 'photo' && n.length === 12, n.slice(0, 4).join());

  // 11. edges
  {
    const before = await page.evaluate(() => JSON.stringify(window.__mock.items));
    const st = await page.evaluate(() => window.__mock.pure.flatten(window.__mock.items)[3].start);
    await page.evaluate((t) => window.__mock.run('cut', t + 0.03), st);
    ok(E, 'edge: cut at the very start of a strip is refused, with a reason', (await page.evaluate(() => JSON.stringify(window.__mock.items))) === before && /Too close to the edge/.test(await page.textContent('#toast')));
    const one = await page.evaluate(() => { const m = window.__mock; const c = m.items.find((it) => it.k === 'clip'); return m.run('autojoin', [c.uid]); });
    ok(E, 'edge: autojoin on one clip is refused, with a reason', one === null && /two or more clips/.test(await page.textContent('#toast')));
    const nested = await page.evaluate(() => { const m = window.__mock; const a = m.items[5].uid, b = m.items[6].uid, c = m.items[7].uid; const g1 = m.run('group', [a, b]).sel[0]; const g2 = m.run('group', [g1, c]).sel[0]; m.run('ungroup', [g2]); const it = m.items.find((x) => x.uid === g1); const r = !!it && it.k === 'group' && it.items.length === 2; m.undo(); m.undo(); m.undo(); return r; });
    ok(E, 'edge: ungrouping a nested group removes one layer', nested);
    ok(E, 'edge: undo restores the list', (await page.evaluate(() => JSON.stringify(window.__mock.items))) === before);
  }

  // 12. ribbon layout: key, remembered, and every interaction still works
  await page.keyboard.press('l');
  await page.waitForTimeout(300);
  ok(E, 'L switches to one ribbon', (await zoom(page)).layout === 'ribbon' && await page.evaluate(() => document.querySelector('#table').classList.contains('ribbon')));
  await page.reload(); await page.waitForTimeout(300);
  ok(E, 'layout remembered after reload', (await zoom(page)).layout === 'ribbon');
  await page.click('[data-demo="drop"]');
  await settle(page);
  const rf = await page.evaluate(() => { const t = document.querySelector('#table'); return { sw: t.scrollWidth, cw: t.clientWidth, sh: t.scrollHeight, ch: t.clientHeight }; });
  ok(E, 'ribbon fit: one line, fits the width', rf.sw <= rf.cw + 1 && rf.sh <= rf.ch + 1, JSON.stringify(rf));
  await page.screenshot({ path: `${SHOTS}${TAG}${E}-06-ribbon-fit.png` });
  o = await objs(page);
  const rp = { x: o[5].x + o[5].w * 0.5, y: o[5].y + o[5].h * 0.5 };
  await page.mouse.move(rp.x, rp.y);
  const tr = await page.evaluate(({ x, y }) => window.__view.timeAt(x, y), rp);
  await page.keyboard.down('Control');
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(60); }
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  const after = await page.evaluate(({ x, y }) => window.__view.timeAt(x, y), rp);
  z = await zoom(page);
  ok(E, 'ribbon: zoom keeps the moment under the pointer', z.pps > z0.pps && Math.abs(after - tr) < 0.15, `${tr.toFixed(2)} -> ${after.toFixed(2)} s`);
  ok(E, 'ribbon: strips grow taller as you zoom', z.SH > z.fitSH, `${z.fitSH} -> ${z.SH}px`);
  ok(E, 'ribbon: scrolls sideways when zoomed', await page.evaluate(() => { const t = document.querySelector('#table'); return t.scrollWidth > t.clientWidth; }));
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(150);
  ok(E, 'ribbon: plain wheel scrolls sideways', await page.evaluate(() => document.querySelector('#table').scrollLeft > 0));
  await page.screenshot({ path: `${SHOTS}${TAG}${E}-07-ribbon-zoomed.png` });
  await page.keyboard.press('ControlOrMeta+0'); await page.waitForTimeout(500);
  o = await objs(page);
  await mouseDrag(page, center(o[0]), async () => { const cur = await objs(page); const t = cur.find((x) => x.uid === o[3].uid); return { x: t.x + 3, y: t.y + t.h / 2 }; });
  await page.mouse.up(); await page.waitForTimeout(450);
  n = await names(page);
  ok(E, 'ribbon: drag reorder', n.slice(0, 4).join() === 'shot_01,shot_02,IMG_4410,shot_03', n.slice(0, 4).join());
  o = await objs(page);
  const tb2 = await page.locator('#table').boundingBox();
  await page.mouse.move(o[4].x + 5, tb2.y + tb2.height - 12);
  await page.mouse.down();
  await page.mouse.move(o[6].x + o[6].w - 5, o[6].y + 5, { steps: 8 });
  await page.mouse.up();
  ok(E, 'ribbon: selection box', (await page.evaluate(() => window.__mock.sel.length)) === 3, String(await page.evaluate(() => window.__mock.sel.length)));
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('j');
  await settle(page);
  n = await names(page);
  ok(E, 'ribbon: autojoin', n.length === 3 && n[0].startsWith('G[shot_04'), n.join(' | '));
  o = await objs(page);
  await page.mouse.move(o[0].x + o[0].w * 0.4, o[0].y + o[0].h / 2, { steps: 4 });
  await page.waitForTimeout(120);
  await page.keyboard.press('b');
  ok(E, 'ribbon: cut with B', (await page.evaluate(() => window.__mock.items[0].items.length)) === 8);
  await page.keyboard.press('l');
  await page.waitForTimeout(300);
  ok(E, 'L back to rows', (await zoom(page)).layout === 'rows');

  // 13. preview on demand
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__mock.seek(0));
  await page.keyboard.press('Space');
  await page.waitForTimeout(700);
  const pv = await page.evaluate(() => ({ open: window.__mock.preview, t: window.__mock.t, playing: window.__mock.playing }));
  ok(E, 'Space opens preview and plays', pv.open && pv.playing && pv.t > 0.3, JSON.stringify(pv));
  await page.keyboard.press('Space');
  ok(E, 'Space closes preview', !(await page.evaluate(() => window.__mock.preview)));
  { // Space plays from the marker even with a strip selected; Shift-Space plays the selection from its start
    const oo = await objs(page);
    await page.mouse.click(oo[2].x + oo[2].w * 0.6, oo[2].y + oo[2].h / 2); await page.waitForTimeout(450);
    const t0 = await page.evaluate(() => window.__mock.t);
    await page.keyboard.press('Space'); await page.waitForTimeout(250);
    const t1 = await page.evaluate(() => window.__mock.t);
    ok(E, 'Space with a selection plays from the marker', t1 >= t0 && t1 < t0 + 1.2 && t0 > 0, `${t0.toFixed(2)} -> ${t1.toFixed(2)}`);
    await page.keyboard.press('Space');
    await page.keyboard.press('Shift+Space'); await page.waitForTimeout(250);
    const t2 = await page.evaluate(() => window.__mock.t);
    ok(E, 'Shift-Space plays the selection from its start', t2 < t0 - 0.05, `${t2.toFixed(2)} (marker was ${t0.toFixed(2)})`);
    await page.keyboard.press('Space'); await page.keyboard.press('Escape'); await page.waitForTimeout(450);
  }

  // 14. output bar, export
  const what = (await page.textContent('#what')).replace(/\s+/g, ' ');
  ok(E, 'what you will get', /one video/.test(what) && /copied untouched/.test(what) && /re-encoded/.test(what), what.slice(0, 120));
  await page.click('#bExport');
  await page.waitForTimeout(1400);
  ok(E, 'export: plain result, no dialog', /Exported .*no file was written/.test(await page.textContent('#toast')));

  // 15. how it works + design options
  ok(E, 'how-it-works off by default', (await page.locator('.ann').count()) === 0 && !(await page.isVisible('#hiwPanel')));
  await page.click('label.hiw-toggle'); await page.waitForTimeout(200);
  ok(E, 'how-it-works on: names, joins, data, log', (await page.locator('.ann.kind').count()) > 0 && /list: /.test(await page.textContent('#hiwData')) && /autojoin/.test(await page.textContent('#hiwLog')));
  await page.click('#load300'); await page.waitForTimeout(600);
  const ms = Number(((await page.textContent('#toast')).match(/in (\d+) ms/) || [])[1]);
  ok(E, '300 strips: laid out and drawn', (await names(page)).length === 300 && ms < 1500, `${ms} ms`);
  await page.click('label.hiw-toggle'); await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}${TAG}${E}-08-300.png` });
  await page.keyboard.press('l'); await page.waitForTimeout(300);
  ok(E, '300 strips in the ribbon', (await names(page)).length === 300 && await page.evaluate(() => { const t = document.querySelector('#table'); return t.scrollWidth > t.clientWidth; }));
  await page.keyboard.press('l');
  ok(E, 'how-it-works off: no annotations', (await page.locator('.ann').count()) === 0);
  await page.keyboard.press('d');
  ok(E, 'D opens design options', await page.isVisible('#designPanel'));
  await page.click('#designPanel input[value="outline"]');
  await page.click('#designPanel input[value="edges"]');
  ok(E, 'design options apply and are remembered', await page.evaluate(() => document.querySelector('#app').dataset.joins === 'outline' && document.querySelector('#app').dataset.cont === 'edges' && localStorage.getItem('lcm-joins') === 'outline'));
  await page.click('#designPanel input[value="rail"]'); await page.click('#designPanel input[value="line"]');
  await page.keyboard.press('Escape');

  let guard = 0;
  while ((await page.evaluate(() => window.__mock.hist.pos)) > 0 && guard++ < 400) await page.keyboard.press('ControlOrMeta+z');
  ok(E, 'undo everything', (await names(page)).length === 0);
  ok(E, 'no console errors', errors.length === 0, errors.slice(0, 3).join(' / '));
  ok(E, 'no network requests', requests.length === 0, requests.slice(0, 3).join(' '));
  await ctx.close();
}

// large windows: fit fills the table; screenshots of each design option
async function sizes(E, browser) {
  for (const [w, h] of [[2560, 1440], [3456, 2234]]) {
    const { page, ctx, errors } = await open(browser, w, h);
    await page.click('[data-demo="drop"]'); await settle(page);
    const f = await page.evaluate(() => ({ used: document.querySelector('#surface').scrollHeight, h: document.querySelector('#table').clientHeight, sh: window.__view.zoom.SH }));
    ok(E, `${w}x${h}: fit fills the table`, f.used <= f.h + 1 && f.used >= f.h * 0.75, `${f.used}/${f.h}px, strips ${f.sh}px`);
    { // strips here are taller than the enlarged frame: skimming shows the line, not the enlarged frame
      const o = await objs(page);
      await page.mouse.move(o[1].x + o[1].w * 0.5, o[1].y + 30, { steps: 4 }); await page.waitForTimeout(150);
      ok(E, `${w}x${h}: no enlarged frame over a strip at least as tall as it`, f.sh >= 126 && !(await page.isVisible('#loupe')) && await page.isVisible('#skim'), `strips ${f.sh}px`);
      await page.mouse.move(2, 2);
    }
    await page.screenshot({ path: `${SHOTS}${TAG}${E}-${w}-drop.png` });
    await page.click('#startOver'); await page.click('[data-demo="shiftdrop"]'); await settle(page);
    // add a group joined by hand so all three join kinds are on screen
    await page.evaluate(() => { const m = window.__mock; m.run('dropFiles'); const its = m.items; m.run('group', [its[3].uid, its[4].uid, its[5].uid]); m.setSel([]); });
    await settle(page);
    if (w === 2560) {
      for (const j of ['rail', 'outline', 'marks']) for (const c of ['line', 'marks', 'edges']) {
        if (j !== 'rail' && c !== 'line') continue; // each joins option with the default lines, and each lines option with the default joins
        await page.evaluate(([jj, cc]) => { window.__view.setDesign('joins', jj); window.__view.setDesign('cont', cc); }, [j, c]);
        await page.waitForTimeout(250);
        await page.screenshot({ path: `${SHOTS}${TAG}${E}-${w}-design-${j}-${c}.png` });
      }
      await page.evaluate(() => { window.__view.setDesign('joins', 'rail'); window.__view.setDesign('cont', 'line'); });
    } else await page.screenshot({ path: `${SHOTS}${TAG}${E}-${w}-mixed.png` });
    await page.evaluate(() => document.querySelector('#load300').click()); await page.waitForTimeout(800);
    const s3 = await page.evaluate(() => ({ sh: window.__view.zoom.SH, scroll: document.querySelector('#table').scrollHeight > document.querySelector('#table').clientHeight }));
    ok(E, `${w}x${h}: 300 strips lay out`, (await names(page)).length === 300, JSON.stringify(s3));
    ok(E, `${w}x${h}: no console errors`, errors.length === 0, errors.slice(0, 2).join(' / '));
    await ctx.close();
  }
}


// Looks: the default, switching, remembering and migrating, and the colour roles each look promises
async function looks(E, browser) {
  { // a fresh browser: Aura is the default; the footer keeps the credit and reserves the name
    const { page, ctx, errors, requests } = await open(browser, 1440, 900, null, '');
    ok(E, 'look: Aura is the default', await page.evaluate(() => document.documentElement.dataset.look === 'aura' && localStorage.getItem('lcm-look') === null));
    const foot = (await page.textContent('footer.credit')).replace(/\s+/g, ' ');
    ok(E, 'footer: credit and CC0', foot.includes('Design: speckofthecosmos. Free to use however you like (CC0). If you build it, a design credit is appreciated.'), foot.slice(0, 80));
    ok(E, 'look: two choices, Aura and LosslessCut', (await page.evaluate(() => [...document.querySelectorAll('#designPanel input[name="look"]')].map((i) => i.value).join())) === 'aura,losslesscut');
    await page.keyboard.press('d');
    for (const look of ['losslesscut', 'aura']) {
      await page.click(`#designPanel input[name="look"][value="${look}"]`);
      ok(E, `look: Design options switches to ${look} and remembers it`, await page.evaluate((l) => document.documentElement.dataset.look === l && localStorage.getItem('lcm-look') === l, look));
    }
    await page.click('#designPanel input[name="look"][value="losslesscut"]');
    await page.reload(); await page.waitForTimeout(300);
    ok(E, 'look: remembered after reload', await page.evaluate(() => document.documentElement.dataset.look === 'losslesscut' && document.querySelector('#designPanel input[value="losslesscut"]').checked));
    ok(E, 'look: no console errors, no network requests', errors.length === 0 && requests.length === 0, errors.concat(requests).slice(0, 2).join(' / '));
    await ctx.close();
  }
  for (const old of ['spectra', 'spectra-aura']) { // the dropped looks become Aura
    const { page, ctx } = await open(browser, 1200, 800, { 'lcm-look': old }, '');
    ok(E, `look: a stored "${old}" opens as Aura and is rewritten`, await page.evaluate(() => document.documentElement.dataset.look === 'aura' && localStorage.getItem('lcm-look') === 'aura'));
    await ctx.close();
  }
  for (const look of ['aura', 'losslesscut']) {
    const { page, ctx, errors, requests } = await open(browser, 1440, 900, null, look);
    // repeated loops and portrait clips, on a plain drop of the 12 clips
    await page.click('[data-demo="drop"]'); await settle(page);
    const L = await page.evaluate(() => {
      const DPR = Math.min(2, window.devicePixelRatio || 1);
      const out = { clips: {}, spans: [], kids: true, wash: [] };
      document.querySelectorAll('.frag.rep[data-first="1"]').forEach((f) => {
        const name = f.title.split(',')[0], info = window.__view.clipInfo(name), w = f.getBoundingClientRect().width;
        const bars = [...f.querySelectorAll('.lb:not(.orig)')], orig = f.querySelector('.lb.orig');
        out.clips[name] = bars.length ? getComputedStyle(bars[0]).backgroundColor : null;
        if ([...f.children].some((c) => !c.matches('canvas, .lbl, .mis, .lb'))) out.kids = false;
        if ([...f.querySelectorAll('.lb')].some((b) => b.offsetTop !== 0 || b.offsetHeight > 7)) out.kids = false;
        if (!f.classList.contains('cl') && !f.classList.contains('cr')) {
          const passW = w * info.pass / (info.pass * (bars.length + 1));
          const l = Math.min(...bars.map((b) => b.offsetLeft)), r = Math.max(...bars.map((b) => b.offsetLeft + b.offsetWidth));
          out.spans.push({ name, l, r, w, passW, origR: orig ? orig.offsetLeft + orig.offsetWidth : -1 });
          // the picture is not tinted: one pass of a loop is the same picture as the next, so their average colours match
          const cv = f.querySelector('canvas'), cx = cv.getContext('2d'), H = cv.height, y0 = Math.round(H * 0.25), y1 = Math.round(H * 0.95);
          const mean = (x0, x1) => { const d = cx.getImageData(Math.round(x0 * DPR), y0, Math.max(1, Math.round((x1 - x0) * DPR)), y1 - y0).data; const m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; } const n = d.length / 4; return m.map((v) => v / n); };
          const a = mean(0, passW), b = mean(passW, 2 * passW);
          out.wash.push(Math.max(...a.map((v, i) => Math.abs(v - b[i]))));
        }
      });
      return out;
    });
    const cols = Object.values(L.clips);
    ok(E, `${look}: every repeated loop has a bar along the top, a different colour per loop`, cols.length === 6 && cols.every(Boolean) && new Set(cols).size === 6, JSON.stringify(L.clips));
    ok(E, `${look}: the bar spans only the repeated passes (first pass a hairline)`, L.spans.length >= 3 && L.spans.every((x) => Math.abs(x.l - x.passW) <= 2 && Math.abs(x.r - x.w) <= 1.5 && x.origR > 0 && x.origR <= x.passW + 1), JSON.stringify(L.spans.slice(0, 2)));
    ok(E, `${look}: no wash over the footage (only thin bars on the strip; repeated passes look like the first)`, L.kids && L.wash.length >= 3 && L.wash.every((v) => v < 14), JSON.stringify(L.wash.map((v) => v.toFixed(1))));
    const P = await page.evaluate(() => {
      const DPR = Math.min(2, window.devicePixelRatio || 1);
      const res = {};
      document.querySelectorAll('.frag[data-first="1"]').forEach((f) => {
        const name = f.title.split(',')[0]; if (!/shot_06|IMG_4410/.test(name)) return;
        const cv = f.querySelector('canvas'), cx = cv.getContext('2d'), W = cv.width, H = cv.height, d = cx.getImageData(0, Math.round(H * 0.2), W, Math.round(H * 0.6)).data, rows = Math.round(H * 0.6);
        let run = 0, longest = 0;
        for (let x = 0; x < W; x++) { let black = true; for (let y = 0; y < rows; y += 3) { const i = (y * W + x) * 4; if (d[i] + d[i + 1] + d[i + 2] > 30) { black = false; break; } } run = black ? run + 1 : 0; longest = Math.max(longest, run); }
        res[name] = { longest: longest / DPR, glyph: !!f.querySelector('.mis svg.shape') };
      });
      return res;
    });
    ok(E, `${look}: portrait and 4:3 strips show no black side bars, and carry the shape badge`, Object.keys(P).length === 2 && Object.values(P).every((v) => v.longest <= 2 && v.glyph), JSON.stringify(P));
    { // the enlarged frame takes the clip's shape; Preview still shows the bars
      const u6 = await page.evaluate(() => window.__mock.items.find((it) => it.clip === 'shot_06.mp4').uid);
      const o6 = (await objs(page)).find((x) => x.uid === u6);
      await page.mouse.move(o6.x + o6.w * 0.5, o6.y + o6.h * 0.6, { steps: 3 }); await page.waitForTimeout(200);
      const lb = await page.evaluate(() => { const c = document.querySelector('#loupe canvas'); return { vis: document.querySelector('#loupe').style.display === 'block', w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height }; });
      ok(E, `${look}: the enlarged frame over a portrait strip is portrait, no bars`, lb.vis && Math.abs(lb.w / lb.h - 1080 / 1920) < 0.02, JSON.stringify(lb));
      await page.mouse.move(2, 2);
      await page.evaluate(() => { const m = window.__mock, f = m.pure.flatten(m.items).find((x) => x.leaf.clip === 'shot_06.mp4'); m.seek(f.start + 0.4); });
      await page.keyboard.press('Space'); await page.waitForTimeout(200);
      const pb = await page.evaluate(() => { const c = document.querySelector('#qlCanvas'), x = c.getContext('2d'); const px = (u) => { const d = x.getImageData(Math.round(c.width * u), Math.round(c.height * 0.5), 1, 1).data; return d[0] + d[1] + d[2]; }; return { edge: px(0.08), mid: px(0.5) }; });
      ok(E, `${look}: Preview still pillarboxes a portrait clip`, pb.edge < 10 && pb.mid > 30, JSON.stringify(pb));
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    }
    // roles, on all three join kinds with a selection and the playhead
    await page.click('#startOver'); await page.waitForTimeout(300);
    await page.click('[data-demo="shiftdrop"]'); await settle(page);
    await page.evaluate(() => { const m = window.__mock; m.run('dropFiles'); const its = m.items; m.run('group', [its[3].uid, its[4].uid, its[5].uid]); m.setSel([its[1].uid]); m.seek(20); });
    await settle(page);
    const o = await objs(page);
    await page.mouse.move(o[4].x + 30, o[4].y + 20, { steps: 3 }); await page.waitForTimeout(150);
    const c = await page.evaluate(() => {
      const probe = (v) => { const i = document.createElement('i'); i.style.color = `var(${v})`; document.body.appendChild(i); const r = getComputedStyle(i).color; i.remove(); return r; };
      const cs = (sel, pseudo) => { const n = document.querySelector(sel); return n ? getComputedStyle(n, pseudo) : null; };
      const T = { y: probe('--sp-yellow'), c: probe('--sp-cyan'), m: probe('--sp-magenta'), v: probe('--sp-violet') };
      const sig = (s) => s && [s.height, s.backgroundColor, s.backgroundImage, s.borderTopStyle, s.borderTopColor].join('|');
      const ph = document.createElement('div'); ph.className = 'ph'; document.querySelector('#surface').appendChild(ph); const gap = getComputedStyle(ph).borderTopColor; ph.remove();
      return {
        T, playhead: cs('#playhead').backgroundColor, skim: cs('#skim').backgroundColor, dur: cs('.frag .lbl .d').color, total: cs('.outbar .tc').color,
        loupeTime: cs('#loupeTime').color, scrubFill: cs('#qlFill').backgroundColor, qlTime: cs('#qlTime').color,
        sel: cs('.selrect').borderTopColor, btn: cs('#bPreview').color, exp: cs('#bExport').color, gap,
        mis: cs('.frag .mis').color, count: cs('.findings b').color, loops: [...document.querySelectorAll('.lb:not(.orig)')].map((b) => getComputedStyle(b).backgroundColor),
        hand: sig(cs('.rail.hand')), auto: sig(cs('.rail.auto')), handBg: cs('.rail.hand').backgroundColor, autoImg: cs('.rail.auto').backgroundImage,
        guess: cs('.mark.guess', '::before').borderTopStyle, guessC: cs('.mark.guess', '::before').borderTopColor,
        cont: getComputedStyle(document.querySelector('.cont-svg path')).stroke, font: getComputedStyle(document.body).fontFamily,
      };
    });
    if (look === 'losslesscut') {
      ok(E, 'LosslessCut look: white playhead, red skimmer, yellow selection, grey rail, no Lato', c.playhead === 'rgb(238, 238, 238)' && c.skim === 'rgb(229, 72, 77)' && c.sel === 'rgb(255, 214, 10)' && c.handBg === 'rgb(123, 123, 123)' && !/Lato/.test(c.font), JSON.stringify([c.playhead, c.skim, c.sel, c.handBg]));
      ok(E, 'LosslessCut look: no loop colour is selection yellow, skimmer red or Autojoin cyan', c.loops.length > 0 && c.loops.every((x) => !['rgb(255, 214, 10)', 'rgb(229, 72, 77)', 'rgb(0, 162, 199)'].includes(x)), JSON.stringify([...new Set(c.loops)]));
    } else {
      const T = c.T;
      ok(E, 'aura: yellow is time and position (playhead, skimmer, durations, timecodes, scrub)', [c.playhead, c.skim, c.dur, c.total, c.loupeTime, c.scrubFill, c.qlTime].every((x) => x === T.y), JSON.stringify([c.playhead, c.dur, c.qlTime]));
      ok(E, 'aura: cyan is interface (selection, buttons, export, drop gap)', [c.sel, c.btn, c.exp, c.gap].every((x) => x === T.c), JSON.stringify([c.sel, c.btn, c.gap]));
      ok(E, 'aura: magenta is what the app found (badge, counts)', c.mis === T.m && c.count === T.m, JSON.stringify([c.mis, c.count]));
      ok(E, 'aura: violet is structure (by-hand join, return line, guess)', c.handBg === T.v && c.guessC === T.v && /display-p3 0\.48 0 1|123, 0, 255/.test(c.cont), JSON.stringify([c.handBg, c.guessC, c.cont]));
      ok(E, 'aura: by hand, Autojoin and a guess look different', c.hand !== c.auto && c.guess === 'dashed' && /gradient/.test(c.autoImg), JSON.stringify([c.hand, c.auto]));
      ok(E, 'aura: no accent does two jobs, and no loop colour is an accent', new Set([T.y, T.c, T.m, T.v]).size === 4 && c.sel !== c.playhead && c.handBg !== c.sel && c.count !== c.playhead && c.loops.length > 0 && c.loops.every((x) => ![T.y, T.c, T.m, T.v].includes(x)));
      ok(E, 'aura: Lato, embedded', /^Lato/.test(c.font) && await page.evaluate(() => document.fonts.check('16px Lato')));
      await page.keyboard.press('Escape'); await page.waitForTimeout(400);
      const oo = await objs(page);
      await page.mouse.move(oo[6].x + oo[6].w * 0.5, oo[6].y + 30, { steps: 3 }); await page.waitForTimeout(150);
      await page.keyboard.press('b'); await page.waitForTimeout(60);
      const sw = await page.locator('.swipe').count();
      await page.waitForTimeout(700);
      ok(E, 'aura: a cut shows the claw cuts for a moment, then they are gone', sw === 1 && (await page.locator('.swipe').count()) === 0, String(sw));
    }
    ok(E, `${look}: no console errors, no network requests`, errors.length === 0 && requests.length === 0, errors.concat(requests).slice(0, 2).join(' / '));
    await ctx.close();
  }
}

for (const eng of ENGINES) {
  const browser = await pw[eng].launch({ headless: true });
  try { await scripted(eng, browser); } catch (err) { ok(eng, 'script ran to the end', false, String(err).split('\n')[0]); }
  try { await looks(eng, browser); } catch (err) { ok(eng, 'looks ran to the end', false, String(err).split('\n')[0]); }
  if (eng === 'chromium') {
    try { await sizes(eng, browser); } catch (err) { ok(eng, 'sizes ran to the end', false, String(err).split('\n')[0]); }
    // narrow
    const { page, ctx, errors } = await open(browser, 900, 700);
    await page.click('[data-demo="shiftdrop"]'); await page.click('[data-demo="photo"]');
    await settle(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(eng, '900: no page-level horizontal scroll', overflow <= 0, String(overflow));
    await page.locator('.frame-scroll').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}${TAG}${eng}-09-narrow-900.png`, fullPage: true });
    ok(eng, '900: no console errors', errors.length === 0, errors.join(' / '));
    await ctx.close();

    // property test on the model, through the same actions the view uses
    const P = await open(browser, 1200, 800);
    const r = await P.page.evaluate(() => {
      const m = window.__mock, Pu = m.pure;
      let seed = 4242; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      const pick = (a) => a[Math.floor(rnd() * a.length)];
      const fails = []; const J = () => JSON.stringify(m.items);
      const check = (tag) => {
        const flat = Pu.flatten(m.items), total = Pu.totalOf(m.items), sum = flat.reduce((a, f) => a + (f.end - f.start), 0);
        if (Math.abs(total - sum) > 1e-6) fails.push(`${tag}: total`);
        for (let i = 0; i < flat.length; i++) { if (flat[i].end - flat[i].start <= 0) fails.push(`${tag}: empty`); if (i && Math.abs(flat[i].start - flat[i - 1].end) > 1e-9) fails.push(`${tag}: gap`); }
        for (let k = 0; k < 15 && total > 0; k++) { const t = rnd() * total; const hits = flat.filter((f) => t >= f.start && t < f.end); if (hits.length !== 1 || Pu.leafAt(flat, t) !== hits[0]) fails.push(`${tag}: t maps to ${hits.length}`); }
      };
      let actions = 0, rounds = 0, undos = 0;
      for (let seq = 0; seq < 250; seq++) {
        m.run('clear'); m.run('dropFiles', undefined, rnd() < 0.5);
        const steps = 4 + Math.floor(rnd() * 8);
        for (let s = 0; s < steps; s++) {
          const items = m.items; if (!items.length) { m.run('dropFiles'); continue; }
          const before = J(), hp = m.hist.pos, n = items.length;
          const act = pick(['cut', 'cut', 'group', 'ungroup', 'autojoin', 'remove', 'move', 'move', 'photo', 'removeLoops', 'groupRound']);
          const a = Math.floor(rnd() * n), b = Math.min(n, a + 1 + Math.floor(rnd() * 4));
          const range = items.slice(a, b).map((it) => it.uid), scattered = items.filter(() => rnd() < 0.4).map((it) => it.uid);
          if (act === 'cut') m.run('cut', rnd() * Pu.totalOf(items));
          else if (act === 'group') m.run('group', rnd() < 0.5 ? range : scattered);
          else if (act === 'ungroup') { const gs = items.filter((it) => it.k === 'group').map((it) => it.uid); m.run('ungroup', gs.length ? [pick(gs)] : range); }
          else if (act === 'autojoin') m.run('autojoin', rnd() < 0.5 ? range : scattered);
          else if (act === 'remove') { if (n > 2) m.run('remove', [pick(items).uid]); }
          else if (act === 'move') m.run('move', rnd() < 0.5 ? range : scattered, Math.floor(rnd() * (n + 1)));
          else if (act === 'photo') m.run('addPhoto', Math.floor(rnd() * (n + 1)));
          else if (act === 'removeLoops') m.run('removeLoops');
          else if (act === 'groupRound' && range.length >= 2) { m.run('group', range); m.run('ungroup', [m.items[a].uid]); if (J() !== before) fails.push('ungroup(group(x)) != x'); rounds++; }
          actions++; check(`seq ${seq} ${act}`);
          if (act !== 'groupRound' && m.hist.pos === hp + 1) { const after = J(); m.undo(); if (J() !== before) fails.push(`${act}: undo`); m.redo(); if (J() !== after) fails.push(`${act}: redo`); undos++; }
        }
      }
      return { actions, rounds, undos, fails: fails.slice(0, 10), n: fails.length };
    });
    ok(eng, `property: ${r.actions} random actions, ${r.undos} undo/redo checks, ${r.rounds} group/ungroup round trips`, r.n === 0, r.fails.join(' ; '));
    ok(eng, 'property: no console errors', P.errors.length === 0, P.errors.slice(0, 2).join(' / '));
    await P.ctx.close();
  }
  await browser.close();
}
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
