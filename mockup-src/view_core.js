
/* =========================================================================
   6. VIEW: one surface. The strips ARE the items: you move, cut and join
   them, and nothing else shows the sequence.
   Size is one zoom for the whole table. "Fit" (the default) makes the whole
   edit as large as the table allows, strip height and time scale together,
   and re-fits after every change and on resize. Zoom goes from fit to one
   frame per picture tile. Clicking a strip zooms to it; clicking off goes
   back to the zoom you had. Two layouts: rows that wrap (scroll down) or one
   ribbon (scroll sideways).
   ========================================================================= */
const $ = (s) => document.querySelector(s);
const TAB = 14, PADX = 52, PADT = 18, TAIL = 18; // TAIL: room under the last line for join rails
const K_FIT = 0.3;         // at fit, px per second per px of strip height (one picture tile is about 6 s)
const K_FIT_MAX = 1.0;     // fit never zooms in past this, so one short strip doesn't fill the screen
const K_REAL = 0.667;      // "real time" for click-to-zoom: a tile is about 2.7 s
const SH_MIN = 48, SH_MAX_ROWS = 360, SH_MAX_RIBBON = 440;
const ZOOM_MS = 280, FLIP_MS = 260;
const DPR = Math.min(2, window.devicePixelRatio || 1);
const ICON = {
  loop: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M13.2 6.2A5.5 5.5 0 0 0 3.4 4.6"/><path d="M3 1.8v3.1h3.1"/><path d="M2.8 9.8a5.5 5.5 0 0 0 9.8 1.6"/><path d="M13 14.2v-3.1H9.9"/></svg>',
  warn: '<svg viewBox="0 0 16 16"><path fill="currentColor" d="M8 1.3 15.2 14H.8z"/><path fill="#1a1a1a" d="M7.2 5.6h1.6l-.3 4.6h-1zM7.2 11.2h1.6v1.6H7.2z"/></svg>',
  play: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.2v11.6L13.5 8z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M3.5 2h3v12h-3zm6 0h3v12h-3z"/></svg>',
};
// The "doesn't match" glyph: the output's frame with the clip's own shape inside it, so it reads as "will be fitted with bars".
function shapeGlyph(ar) {
  const W = 18, H = 10.125, iw = Math.min(W - 3, (H - 3) * ar), ih = iw / ar;
  return `<svg class="shape" viewBox="-1 -1 20 12.125" aria-hidden="true"><rect x="0" y="0" width="${W}" height="${H}" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/><rect x="${(W - iw) / 2}" y="${(H - ih) / 2}" width="${iw}" height="${ih}" rx=".6" fill="currentColor"/></svg>`;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const ease = (s) => s < 0.5 ? 4 * s * s * s : 1 - Math.pow(-2 * s + 2, 3) / 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function rowName(it) { return it.k === 'group' ? `Group of ${allLeaves(it).length}` : leafName(it); }
const LOOKS = ['aura', 'losslesscut'];
const isAura = () => V.look === 'aura';
// Each source clip with a repeated loop gets its own loop colour (--loop-1..6, then they repeat), in file order.
const LOOP_IDX = {}; CLIP_DEFS.filter((d) => d[4] > 1).forEach((d, i) => { LOOP_IDX[d[0]] = (i % 6) + 1; });
// A clip's own shape: its picture tiles are drawn at this aspect, so a clip of another shape shows no bars on the strip.
const clipAR = (clip) => CLIPS[clip].w / CLIPS[clip].h;
function lookFromStore() {
  const v = store.get('lcm-look', 'aura');
  if (LOOKS.includes(v)) return v;
  store.set('lcm-look', 'aura'); // earlier look names stored by older builds map to Aura
  return 'aura';
}
const store = { get(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode: not remembered */ } } };

S.skim = null; S.hiw = false;
const V = {
  layout: store.get('lcm-layout', 'rows') === 'ribbon' ? 'ribbon' : 'rows',
  joins: store.get('lcm-joins', 'rail'), cont: store.get('lcm-cont', 'line'), space: store.get('lcm-space', 'close'),
  look: lookFromStore(),
  fit: true, pps: 20, fitPps: 20, fitSH: 72, SH: 72, LW: 800,
  top0: PADT,     // top of the first line; the ribbon sits in the middle of the table
  ret: null,      // zoom to go back to when you click off a strip you zoomed to
  anim: null,     // running zoom animation
};
const table = $('#table'), surface = $('#surface'), app = $('#app');
let lastL = null;

/* ---------- geometry ---------- */
// between objects. 'spaced' is the first design; 'close' and 'touch' answer "the gaps read as gaps in the video"
const gapFor = (SH) => V.space === 'touch' ? JOIN_GAP : V.space === 'close' ? 6 : Math.round(clamp(SH * 0.14, 10, 28));
const JOIN_GAP = 2;                                                  // between joined strips: they read as one object
const lgapFor = (SH) => Math.round(clamp(SH * 0.3, 30, 64));       // between lines
const lineHFor = (SH) => TAB + SH + lgapFor(SH);
const minWFor = (SH, inGroup) => Math.round(SH * (inGroup ? 0.5 : 0.72));
const tileW = (SH) => SH * 16 / 9;
const lineTop = (line) => V.top0 + line * lineHFor(V.SH);
const maxPps = () => 30 * tileW(V.layout === 'ribbon' ? ribbonCap() : V.fitSH); // one frame per picture tile
const realPps = () => K_REAL * V.SH;
function ribbonCap() { return clamp(table.clientHeight - PADT * 2 - TAB - 40, SH_MIN, SH_MAX_RIBBON); }
// In the ribbon, strips grow taller as you zoom in, up to the table height.
function shFor(pps) { return V.layout === 'rows' ? V.fitSH : clamp(pps / K_FIT, V.fitSH, ribbonCap()); }

/* ---------- flow: objects laid end to end, wrapping like words ---------- */
// The same walk is used to measure (for fitting) and to lay out (for drawing).
function flow(items, ph, pps, SH, LW, out) {
  const gap = gapFor(SH);
  let line = 0, x = 0;
  const entries = items.map((it) => ({ it }));
  if (ph) entries.splice(Math.min(ph.idx, entries.length), 0, { ph: true });
  const starts = out ? new Map(flatten(S.items).map((f) => [f.leaf.uid, f])) : null;
  for (const e of entries) {
    if (e.ph) {
      if (x > 0 && x + ph.w > LW) { line++; x = 0; }
      if (out) out.frags.push({ kind: 'ph', key: 'ph', line, x, w: ph.w });
      x += ph.w + gap; continue;
    }
    const it = e.it, inG = it.k === 'group', leaves = allLeaves(it);
    const ws = leaves.map((l) => Math.max(minWFor(SH, inG), lenOf(l) * pps));
    const W = ws.reduce((a, b) => a + b, 0) + JOIN_GAP * (leaves.length - 1);
    if (x > 0 && x + W > LW) { line++; x = 0; }
    const obj = out ? { uid: it.uid, it, frags: [], line0: line } : null;
    leaves.forEach((l, j) => {
      if (j) x += JOIN_GAP;
      if (x > 0 && LW - x < 24) { line++; x = 0; }
      const f = starts && starts.get(l.uid);
      let rem = ws[j], off = 0, i = 0;
      while (rem > 0.01) {
        let avail = LW - x;
        if (avail < 24 && x > 0) { line++; x = 0; avail = LW; }
        const take = Math.min(avail, rem);
        if (out) {
          const fr = {
            kind: 'leaf', key: l.uid + '#' + i, leaf: l, top: it.uid, line, x, w: take, wFull: ws[j],
            f0: off / ws[j], f1: (off + take) / ws[j], first: j === 0 && i === 0, leafFirst: i === 0,
            jl: j > 0 && i === 0, jr: j < leaves.length - 1 && rem - take <= 0.01, cl: i > 0, cr: rem - take > 0.01,
            t0: f.start + (off / ws[j]) * (f.end - f.start), t1: f.start + ((off + take) / ws[j]) * (f.end - f.start),
          };
          out.frags.push(fr); obj.frags.push(fr);
        }
        x += take; rem -= take; off += take; i++;
        if (rem > 0.01) { line++; x = 0; }
      }
    });
    if (out) out.objs.push(obj);
    x += gap;
  }
  return { lines: line + 1, width: x - gap };
}
function layoutNow(items, ph) {
  const L = { frags: [], objs: [] };
  const m = flow(items, ph, V.pps, V.SH, V.layout === 'ribbon' ? Infinity : V.LW, L);
  L.lines = m.lines; L.width = m.width;
  L.objs.forEach((o) => { o.first = o.frags[0]; });
  return L;
}

/* ---------- fit: as large as the table allows ---------- */
function computeFit() {
  const W = Math.max(200, table.clientWidth - PADX * 2), H = Math.max(120, table.clientHeight - PADT * 2);
  V.LW = W;
  const items = S.items;
  if (!items.length) { V.fitSH = 96; V.fitPps = K_FIT * V.fitSH; return; }
  // largest pps (up to cap) that keeps the edit within maxLines at height SH
  const bestPps = (SH, maxLines, LW, lo, hi) => {
    if (flow(items, null, lo, SH, LW).lines > maxLines) return null;
    for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (flow(items, null, m, SH, LW).lines <= maxLines) lo = m; else hi = m; }
    return lo;
  };
  // Taller strips need more lines, so the largest height that still fits is found by halving.
  const largestSH = (lo, hi, feasible) => {
    if (!feasible(lo)) return null;
    while (hi - lo > 2) { const m = (lo + hi) / 2; if (feasible(m)) lo = m; else hi = m; }
    return Math.floor(lo);
  };
  if (V.layout === 'rows') {
    const maxLines = (SH) => Math.floor((H + lgapFor(SH) - TAIL) / lineHFor(SH));
    const SH = largestSH(SH_MIN, SH_MAX_ROWS, (sh) => maxLines(sh) >= 1 && flow(items, null, K_FIT * sh, sh, W).lines <= maxLines(sh));
    if (SH != null) { V.fitSH = SH; V.fitPps = bestPps(SH, maxLines(SH), W, K_FIT * SH, K_FIT_MAX * SH); return; }
    // too many to fit at the smallest size: smallest size, and the table scrolls
    V.fitSH = SH_MIN; V.fitPps = K_FIT * SH_MIN;
    return;
  }
  // ribbon: one line as wide as the table; height follows from the time scale
  const SH = largestSH(SH_MIN, ribbonCap(), (sh) => flow(items, null, K_FIT * sh, sh, W).lines <= 1);
  if (SH != null) { V.fitSH = SH; V.fitPps = bestPps(SH, 1, W, K_FIT * SH, K_FIT_MAX * SH); return; }
  // even the smallest strips don't fit one line: smallest size, slowest time scale that still fits, else scroll sideways
  V.fitSH = SH_MIN;
  let lo = 0.01, hi = K_FIT * SH_MIN;
  if (flow(items, null, lo, SH_MIN, W).lines > 1) { V.fitPps = K_FIT * SH_MIN; return; }
  for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (flow(items, null, m, SH_MIN, W).lines <= 1) lo = m; else hi = m; }
  V.fitPps = lo;
}
function setPps(pps) {
  const lo = V.fitPps, hi = Math.max(V.fitPps, maxPps());
  V.pps = clamp(pps, lo, hi);
  V.SH = shFor(V.pps);
  V.fit = Math.abs(V.pps - V.fitPps) < V.fitPps * 0.002;
}

/* ---------- strip pictures: frame tiles, cached per scale bucket ---------- */
const leafKey = (l) => l.k === 'photo' ? `p${l.v}@${l.dur}` : `${l.clip}@${l.in.toFixed(3)}-${l.out.toFixed(3)}`;
// A strip is drawn only where it is on screen, from tiles. A tile is one
// frame at one height bucket; its time is rounded to a bucket that grows
// as you zoom out, so zooming re-uses tiles instead of drawing new ones.
const tileCache = new Map(); let tilePx = 0; const TILE_BUDGET = 90e6;
const lastTileOf = new Map(); // clip -> a recent tile, shown while the exact one is drawn
let tileRendersLeft = 0;
const TILE_RENDERS_PER_FRAME = 40;
function tileHeightPx() { return Math.min(400, Math.round(Math.max(32, Math.round(V.SH / 16) * 16) * DPR)); }
function timeBucket(secPerTile) { const q = Math.pow(2, Math.round(Math.log2(Math.max(1 / 32, secPerTile / 3)))); return clamp(q, 1 / 32, 8); }
function getTile(clip, src, q) {
  const hpx = tileHeightPx(), tq = Math.round(src / q) * q;
  const key = `${clip}|${tq.toFixed(4)}|${hpx}`;
  let t = tileCache.get(key);
  if (t) { tileCache.delete(key); tileCache.set(key, t); return t; }
  if (tileRendersLeft <= 0) return null;
  tileRendersLeft--;
  t = document.createElement('canvas'); t.height = hpx; t.width = Math.round(hpx * clipAR(clip));
  const c = CLIPS[clip];
  drawLeafFrame(t.getContext('2d'), t.width, t.height, { k: 'clip', clip, in: 0, out: c.dur }, clamp(tq, 0, c.dur - 0.01), false);
  tileCache.set(key, t); tilePx += t.width * t.height; lastTileOf.set(clip + '|' + hpx, t);
  while (tilePx > TILE_BUDGET && tileCache.size > 1) { const k = tileCache.keys().next().value; const o = tileCache.get(k); tilePx -= o.width * o.height; tileCache.delete(k); }
  return t;
}
const photoCache = new Map();
function photoImage(v) {
  const hpx = tileHeightPx(), key = v + '|' + hpx;
  let p = photoCache.get(key);
  if (!p) { p = document.createElement('canvas'); p.height = hpx; p.width = Math.round(hpx * 16 / 9); drawPhoto(p.getContext('2d'), p.width, p.height, v); photoCache.set(key, p); }
  return p;
}
// Paint the visible part [offX, offX+w) of a fragment. Returns false if some tiles were stand-ins.
function paintFrag(cv, fr, offX, w) {
  const SH = V.SH, ctx = cv.getContext('2d'), leaf = fr.leaf, len = lenOf(leaf), base = fr.f0 * fr.wFull + offX;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, SH);
  let complete = true;
  if (leaf.k === 'photo') {
    const img = photoImage(leaf.v), cw = Math.max(fr.wFull, tileW(SH)), ch = cw * 9 / 16;
    ctx.drawImage(img, (fr.wFull - cw) / 2 - base, (SH - ch) / 2, cw, ch);
    return true;
  }
  const TWc = SH * clipAR(leaf.clip), q = timeBucket((TWc / fr.wFull) * len);
  for (let k = Math.floor(base / TWc); k * TWc < base + w; k++) {
    const center = Math.min(fr.wFull - 0.5, k * TWc + TWc / 2), t = clamp((center / fr.wFull) * len, 0, len - 0.01);
    let tile = getTile(leaf.clip, leaf.in + t, q);
    if (!tile) { tile = lastTileOf.get(leaf.clip + '|' + tileHeightPx()); complete = false; }
    if (tile) ctx.drawImage(tile, k * TWc - base, 0, TWc, SH);
    if (k * TWc > 0) { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(k * TWc - base, 0, 1, SH); }
  }
  return complete;
}

/* ---------- applying a layout to the DOM: keyed, only what is near the view ---------- */
const els = new Map();
let needsRepaint = false;
function flipPrep(flip) {
  if (!flip || REDUCED) return null;
  const sr = surface.getBoundingClientRect(), old = new Map();
  els.forEach((e, k) => { const r = e.getBoundingClientRect(); old.set(k, { x: r.left - sr.left, y: r.top - sr.top }); });
  return old;
}
let flipStyle = { dur: FLIP_MS, stagger: 0, marksDelay: 0 };
function flipRun(e, key, old, left, top, order) {
  if (!old) return;
  const o = old.get(key);
  if (!o) {
    // Aura: an Autojoin run's rainbow draws in along the run instead of fading in
    if (isAura() && e.matches('.rail.auto, .gout.auto')) { e.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 420, delay: flipStyle.marksDelay, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'backwards' }); return; }
    e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: e.classList.contains('mark') ? flipStyle.marksDelay : 0, easing: 'ease-out', fill: 'backwards' }); return;
  }
  const dx = o.x - left, dy = o.y - top;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
  e.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: flipStyle.dur, delay: (order || 0) * flipStyle.stagger, easing: 'cubic-bezier(.2,.75,.2,1)', fill: 'backwards' });
}
function mk(key, cls, tag) {
  let e = els.get(key);
  if (!e) { e = document.createElement(tag || 'div'); e.className = cls; surface.appendChild(e); els.set(key, e); e._new = true; } else e._new = false;
  return e;
}
function viewWindow() {
  const m = 600;
  return { x0: table.scrollLeft - m, x1: table.scrollLeft + table.clientWidth + m, y0: table.scrollTop - m, y1: table.scrollTop + table.clientHeight + m };
}
function applyLayout(L, flip) {
  const old = flipPrep(flip), seen = new Set(), vw = viewWindow(), SH = V.SH, F = findings(S.items), joins = joinsOf(S.items);
  V.top0 = V.layout === 'ribbon' ? Math.max(PADT, Math.round((table.clientHeight - TAB - SH - TAIL) / 2)) : PADT;
  surface.style.setProperty('--sh', SH + 'px');
  surface.style.setProperty('--lbh', Math.round(clamp(SH * 0.035, 4, 7)) + 'px');   // loop bar height
  surface.style.setProperty('--bdg', Math.round(clamp(SH * 0.075, 16, 26)) + 'px');  // "doesn't match" badge height
  surface.style.height = V.layout === 'ribbon' ? '' : (PADT * 2 + L.lines * lineHFor(SH) - lgapFor(SH) + TAIL) + 'px';
  surface.style.width = V.layout === 'ribbon' ? (PADX * 2 + L.width) + 'px' : '';
  const keep = (key) => seen.add(key);
  const near = (x, y, w, h) => x + w > vw.x0 && x < vw.x1 && y + h > vw.y0 && y < vw.y1;
  // line ends, for continuity
  const lineEnds = new Map();
  L.frags.forEach((fr) => { const b = lineEnds.get(fr.line) || { first: fr, last: fr }; if (fr.x < b.first.x) b.first = fr; if (fr.x + fr.w >= b.last.x + b.last.w) b.last = fr; lineEnds.set(fr.line, b); });
  const lastLine = L.lines - 1, wraps = V.layout === 'rows' && L.lines > 1;
  let order = 0;
  for (const fr of L.frags) {
    const left = PADX + fr.x, top = lineTop(fr.line) + TAB;
    if (fr.kind === 'ph') {
      const e = mk('ph', 'ph'); keep('ph');
      Object.assign(e.style, { left: left + 'px', top: top + 'px', width: fr.w + 'px' });
      flipRun(e, 'ph', old, left, top); continue;
    }
    if (!near(left, top, fr.w, SH)) continue;
    const key = 'f:' + fr.key, e = mk(key, 'frag');
    if (e._new) { e.appendChild(document.createElement('canvas')); e.setAttribute('role', 'option'); e.tabIndex = -1; }
    keep(key);
    e._fr = fr; e.dataset.top = fr.top; e.dataset.leaf = fr.leaf.uid; e.dataset.first = fr.first ? '1' : '';
    const le = wraps && fr.line < lastLine && lineEnds.get(fr.line).last === fr;
    const ls = wraps && fr.line > 0 && lineEnds.get(fr.line).first === fr;
    e.className = 'frag' + (fr.jl ? ' jl' : '') + (fr.jr ? ' jr' : '') + (fr.cl ? ' cl' : '') + (fr.cr ? ' cr' : '') + (le ? ' le' : '') + (ls ? ' ls' : '') + (repeats(fr.leaf) ? ' rep' : '');
    e.style.left = left + 'px'; e.style.top = top + 'px'; e.style.width = fr.w + 'px';
    e.setAttribute('aria-selected', S.sel.has(fr.top));
    // canvas covers only the visible part of the fragment
    const cx0 = Math.max(left, vw.x0), cx1 = Math.min(left + fr.w, vw.x1), offX = cx0 - left, w = Math.max(1, cx1 - cx0);
    const sig = `${fr.leaf.uid}|${leafKey(fr.leaf)}|${fr.f0.toFixed(5)}|${fr.wFull.toFixed(2)}|${SH}|${offX.toFixed(1)}|${w.toFixed(1)}`;
    const cv = e.firstChild;
    if (e._sig !== sig || e._incomplete) {
      const cw = Math.ceil(w * DPR), ch = Math.round(SH * DPR);
      if (cv.width !== cw) cv.width = cw;
      if (cv.height !== ch) cv.height = ch;
      cv.style.left = offX + 'px'; cv.style.width = w + 'px';
      e._incomplete = !paintFrag(cv, fr, offX, w);
      if (e._incomplete) needsRepaint = true;
      e._sig = sig;
    }
    const mr = mismatchReason(fr.leaf, F.maj);
    const lsig = `${fr.leafFirst}|${fr.w > 56}|${fr.w > 96}|${leafName(fr.leaf)}|${lenOf(fr.leaf).toFixed(2)}|${mr ? mr.short : ''}`;
    if (e._lsig !== lsig) {
      e._lsig = lsig;
      [...e.querySelectorAll('.lbl, .mis')].forEach((n) => n.remove());
      if (fr.leafFirst && fr.w > 56) {
        const l = document.createElement('span'); l.className = 'lbl';
        l.innerHTML = `${esc(leafName(fr.leaf).replace(/\.(mp4|MOV|jpg)$/, ''))}<span class="d">${fmtDur(lenOf(fr.leaf))}</span>`;
        e.appendChild(l);
      }
      if (fr.leafFirst && mr) {
        const b = document.createElement('span'); b.className = 'mis'; b.title = mr.long;
        b.innerHTML = shapeGlyph(clipAR(fr.leaf.clip)) + (fr.w > 96 ? mr.short : '');
        e.appendChild(b);
      }
    }
    // a repeated loop: one bar segment per pass along the top, the first pass (kept) a hairline
    const bsig = repeats(fr.leaf) ? `${leafKey(fr.leaf)}|${fr.f0.toFixed(5)}|${fr.wFull.toFixed(2)}|${fr.w.toFixed(2)}` : '';
    if (e._bsig !== bsig) {
      e._bsig = bsig;
      e.querySelectorAll('.lb').forEach((n) => n.remove());
      if (bsig) {
        const c = CLIPS[fr.leaf.clip], len = lenOf(fr.leaf), x0 = fr.f0 * fr.wFull, n = Math.ceil(len / c.pass - 1e-6);
        for (let k = 0; k < n; k++) {
          const a = (k * c.pass) / len * fr.wFull - x0, b = Math.min(len, (k + 1) * c.pass) / len * fr.wFull - x0;
          const l = Math.max(0, a + (k ? 1 : 0)), r = Math.min(fr.w, b - (k < n - 1 ? 1 : 0));
          if (r - l < 0.5) continue;
          const d = document.createElement('i'); d.className = k ? 'lb' : 'lb orig';
          d.style.left = l + 'px'; d.style.width = (r - l) + 'px'; d.style.setProperty('--lc', `var(--loop-${LOOP_IDX[c.id]})`);
          e.appendChild(d);
        }
      }
    }
    const grp = S.items.find((it) => it.uid === fr.top);
    let tip = `${leafName(fr.leaf)}, ${fmtDur(lenOf(fr.leaf))}`;
    if (grp && grp.k === 'group') tip += `. In a group of ${allLeaves(grp).length} (${grp.by === 'auto' ? 'joined by Autojoin' : 'joined by hand'}), ${fmtDur(lenOf(grp))}`;
    if (repeats(fr.leaf)) { const c = CLIPS[fr.leaf.clip]; tip += `. Has a repeated loop: the same ${c.pass.toFixed(1)} s plays ${Math.round(lenOf(fr.leaf) / c.pass * 10) / 10} times. The bar along the top marks the repeats; Autojoin or Remove loops cuts them out.`; }
    if (mr) tip += '. ' + mr.long;
    e.title = tip; e.setAttribute('aria-label', tip);
    if (!e._new || old) flipRun(e, key, old, left, top, order++);
  }
  drawJoins(L, joins, keep, old, near);
  drawContinuity(L, lineEnds, keep, old);
  els.forEach((e, k) => { if (!seen.has(k)) { e.remove(); els.delete(k); } });
  // selection outline: one box per line the object sits on, open where it continues
  surface.querySelectorAll('.selrect').forEach((n) => n.remove());
  if (!drag) for (const o of L.objs) {
    if (!S.sel.has(o.uid)) continue;
    const byLine = new Map();
    o.frags.forEach((fr) => { const b = byLine.get(fr.line) || { x0: Infinity, x1: -Infinity }; b.x0 = Math.min(b.x0, fr.x); b.x1 = Math.max(b.x1, fr.x + fr.w); byLine.set(fr.line, b); });
    const lines = [...byLine.keys()], fl = Math.min(...lines), ll = Math.max(...lines);
    byLine.forEach((b, line) => {
      const r = document.createElement('div'); r.className = 'selrect' + (line > fl ? ' cl' : '') + (line < ll ? ' cr' : '');
      Object.assign(r.style, { left: (PADX + b.x0 - 4) + 'px', top: (lineTop(line) + TAB - 4) + 'px', width: (b.x1 - b.x0 + 8) + 'px', height: (SH + 8) + 'px' });
      surface.appendChild(r);
    });
  }
  const firsts = L.objs.map((o) => els.get('f:' + o.first.key)).filter(Boolean);
  const pick = firsts.find((n) => S.sel.has(n.dataset.top)) || firsts[0];
  firsts.forEach((n) => { n.tabIndex = n === pick ? 0 : -1; });
  lastL = L;
  annotate(L);
  placeLine($('#playhead'), S.items.length ? S.t : null, 6);
  if (S.skim != null) placeLine($('#skim'), S.skim, 0);
}

/* ---------- joins: three kinds, three treatments (switchable) ---------- */
// rail:    a line under each group: grey = joined by hand, cyan = Autojoin;
//          a guess is the cyan line continuing dashed across the gap
// outline: a shared outline around each group, same colours; a guess is a
//          dashed cyan link across the gap
// marks:   small edge marks at each seam, as if two edges were held
//          together; a guess has marks on both facing edges and a dotted link
function drawJoins(L, joins, keep, old, near) {
  const SH = V.SH, byLeaf = new Map();
  L.frags.forEach((fr) => { if (fr.kind === 'leaf') { const a = byLeaf.get(fr.leaf.uid) || []; a.push(fr); byLeaf.set(fr.leaf.uid, a); } });
  const firstFr = (uid) => byLeaf.get(uid)[0], lastFr = (uid) => { const a = byLeaf.get(uid); return a[a.length - 1]; };
  // group segments per line, at every depth
  const segs = [];
  const walkG = (g, depth) => {
    const ids = new Set(allLeaves(g).map((l) => l.uid)), byLine = new Map();
    L.frags.forEach((fr) => { if (fr.kind === 'leaf' && ids.has(fr.leaf.uid)) { const b = byLine.get(fr.line) || { x0: Infinity, x1: -Infinity }; b.x0 = Math.min(b.x0, fr.x); b.x1 = Math.max(b.x1, fr.x + fr.w); byLine.set(fr.line, b); } });
    byLine.forEach((b, line) => segs.push({ key: `${g.uid}@${line}`, by: g.by, depth, line, ...b }));
    g.items.forEach((c) => { if (c.k === 'group') walkG(c, depth + 1); });
  };
  L.objs.forEach((o) => { if (o.it.k === 'group') walkG(o.it, 0); });
  if (V.joins === 'rail') {
    segs.forEach((s) => {
      const e = mk('r:' + s.key, 'mark rail'); keep('r:' + s.key);
      const left = PADX + s.x0, top = lineTop(s.line) + TAB + SH + 5 + s.depth * 5;
      e.className = 'mark rail ' + s.by; Object.assign(e.style, { left: left + 'px', top: top + 'px', width: (s.x1 - s.x0) + 'px' });
      if (!e._new || old) flipRun(e, 'r:' + s.key, old, left, top);
    });
  } else if (V.joins === 'outline') {
    segs.forEach((s) => {
      const e = mk('o:' + s.key, 'mark gout'); keep('o:' + s.key);
      const pad = 4 + s.depth * 4, left = PADX + s.x0 - pad, top = lineTop(s.line) + TAB - pad;
      e.className = 'mark gout ' + s.by; Object.assign(e.style, { left: left + 'px', top: top + 'px', width: (s.x1 - s.x0 + pad * 2) + 'px', height: (SH + pad * 2) + 'px' });
      if (!e._new || old) flipRun(e, 'o:' + s.key, old, left, top);
    });
  }
  joins.forEach((kind, k) => {
    const [lu, ru] = k.split('|');
    if (!byLeaf.has(lu) || !byLeaf.has(ru)) return;
    const a = lastFr(lu), b = firstFr(ru);
    if (V.joins === 'marks' && (kind === 'hand' || kind === 'auto') && a.line === b.line) {
      const x = PADX + (a.x + a.w + b.x) / 2, top = lineTop(b.line) + TAB;
      if (!near(x - 10, top, 20, SH)) return;
      const e = mk('m:' + k, 'mark seam'); keep('m:' + k);
      e.className = 'mark seam ' + kind; Object.assign(e.style, { left: x + 'px', top: top + 'px' });
      if (!e._new || old) flipRun(e, 'm:' + k, old, x, top);
    }
    if (kind === 'guess') {
      const top = lineTop(b.line) + TAB;
      if (a.line === b.line) {
        const x0 = PADX + a.x + a.w, x1 = PADX + b.x;
        const e = mk('g:' + k, 'mark guess'); keep('g:' + k);
        e.className = 'mark guess';
        Object.assign(e.style, { left: x0 + 'px', top: top + 'px', width: (x1 - x0) + 'px' });
        if (!e._new || old) flipRun(e, 'g:' + k, old, x0, top);
      } else {
        // the guess falls on a line break: mark both sides of the break
        [[a, 'end'], [b, 'start']].forEach(([fr, side]) => {
          const kk = 'g:' + k + side, e = mk(kk, 'mark guess half ' + side); keep(kk);
          const x = PADX + (side === 'end' ? fr.x + fr.w : fr.x - 22), t = lineTop(fr.line) + TAB;
          Object.assign(e.style, { left: x + 'px', top: t + 'px', width: '22px' });
        });
      }
    }
  });
}

/* ---------- continuity: wrapped lines read as one ribbon (switchable) ---------- */
// line:  one thin line runs under every line and turns down through the
//        margin into the next, so the folds are visible
// marks: a chevron leaves each line end and arrives at the next line start,
//        with the running time at the start of each line
// edges: the last strip of a line ends in a point and the next line's first
//        strip starts with the matching notch; running time at line starts
function drawContinuity(L, lineEnds, keep, old) {
  const SH = V.SH, n = L.lines;
  const svg = mk('c:svg', 'cont-svg', 'div'); keep('c:svg');
  if (V.layout !== 'rows' || n < 2 || !S.items.length) { svg.innerHTML = ''; return; }
  const W = surface.clientWidth;
  if (V.cont === 'line') {
    // a thin line through the middle of every line (seen in the gaps), turning down after the
    // last strip of a line, back along the gutter, and down into the start of the next line
    const r = Math.min(10, lgapFor(SH) * 0.3), xs = PADX - 22;
    const mid = (i) => lineTop(i) + TAB + SH / 2, gut = (i) => lineTop(i) + TAB + SH + lgapFor(SH) * 0.62;
    let d = `M ${PADX} ${mid(0)} `;
    for (let i = 0; i < n - 1; i++) {
      const e = lineEnds.get(i), xr = PADX + e.last.x + e.last.w + 14, y = mid(i), g = gut(i), yn = mid(i + 1);
      d += `L ${xr - r} ${y} Q ${xr} ${y} ${xr} ${y + r} L ${xr} ${g - r} Q ${xr} ${g} ${xr - r} ${g} L ${xs + r} ${g} Q ${xs} ${g} ${xs} ${g + r} L ${xs} ${yn - r} Q ${xs} ${yn} ${xs + r} ${yn} `;
    }
    const b = lineEnds.get(n - 1);
    d += `L ${PADX + b.last.x + b.last.w} ${mid(n - 1)}`;
    svg.innerHTML = `<svg width="${W}" height="${surface.clientHeight}" aria-hidden="true"><path d="${d}" fill="none" stroke="var(--cont)" stroke-width="1.25" stroke-linejoin="round"/></svg>`;
    return;
  }
  let html = '';
  for (let i = 0; i < n; i++) {
    const b = lineEnds.get(i); if (!b) continue;
    const mid = lineTop(i) + TAB + SH / 2;
    if (i > 0) html += `<span class="lt" style="top:${mid - 8}px;right:${W - PADX + 10}px">${fmtShort(b.first.t0 || 0)}</span>`;
    if (V.cont === 'marks') {
      if (i < n - 1) html += `<svg class="chev" style="left:${PADX + b.last.x + b.last.w + 8}px;top:${mid - 7}px" width="10" height="14" viewBox="0 0 10 14" aria-hidden="true"><path d="M2 1l6 6-6 6" fill="none" stroke="var(--cont)" stroke-width="1.6"/></svg>`;
      if (i > 0) html += `<svg class="chev" style="left:${PADX - 18}px;top:${mid - 7}px" width="10" height="14" viewBox="0 0 10 14" aria-hidden="true"><path d="M2 1l6 6-6 6" fill="none" stroke="var(--cont)" stroke-width="1.6"/></svg>`;
    }
  }
  svg.innerHTML = html;
}

function posOfTime(t) {
  if (!lastL) return null;
  const fs = lastL.frags.filter((f) => f.kind === 'leaf');
  if (!fs.length) return null;
  let f = fs.find((x) => t >= x.t0 - 1e-9 && t < x.t1 - 1e-9);
  if (!f) { f = fs.reduce((a, b) => (b.t1 > a.t1 ? b : a)); if (t < f.t1 - 1e-6) return null; }
  const x = f.x + clamp((t - f.t0) / Math.max(1e-9, f.t1 - f.t0), 0, 1) * f.w;
  return { x: PADX + x, y: lineTop(f.line) + TAB, f };
}
// The time under a point on the table, or the nearest one on that line.
function timeAtPoint(cx, cy) {
  if (!lastL) return null;
  const r = surface.getBoundingClientRect(), px = cx - r.left - PADX, py = cy - r.top;
  const line = clamp(Math.floor((py - V.top0) / lineHFor(V.SH)), 0, lastL.lines - 1);
  const fs = lastL.frags.filter((f) => f.kind === 'leaf' && f.line === line);
  if (!fs.length) return null;
  let best = fs[0], bd = Infinity;
  fs.forEach((f) => { const d = px < f.x ? f.x - px : px > f.x + f.w ? px - f.x - f.w : 0; if (d < bd) { bd = d; best = f; } });
  return best.t0 + clamp((px - best.x) / best.w, 0, 1) * (best.t1 - best.t0);
}
function placeLine(n, t, ext) {
  const p = t == null ? null : posOfTime(t);
  if (!p) { n.style.display = 'none'; return; }
  n.style.display = 'block'; n.style.left = p.x + 'px'; n.style.top = (p.y - ext) + 'px';
}

let layoutPh = null;
function relayout(flip) {
  const items = drag && drag.kind === 'rows' ? S.items.filter((it) => !drag.set.has(it.uid)) : S.items;
  applyLayout(layoutNow(items, layoutPh), flip);
}

/* ---------- zoom ---------- */
function anchorFor(cx, cy) { const t = timeAtPoint(cx, cy); return t == null ? null : { t, cx, cy }; }
function keepAnchor(a) {
  if (!a) return;
  const p = posOfTime(a.t); if (!p) return;
  const tr = table.getBoundingClientRect();
  if (V.layout === 'ribbon') table.scrollLeft = p.x - (a.cx - tr.left);
  else table.scrollTop = p.y + V.SH / 2 - (a.cy - tr.top);
}
// pps can be 'fit': then the target follows the fit, and the view stays in fit when it lands.
function zoomTo(pps, anchor, animate) {
  if (V.anim) V.anim = null;
  const toFit = pps === 'fit', target = toFit ? V.fitPps : clamp(pps, V.fitPps, Math.max(V.fitPps, maxPps()));
  if (!animate || REDUCED) { setPps(target); if (toFit) V.fit = true; relayout(false); keepAnchor(anchor); renderZoomUI(); return; }
  V.anim = { from: Math.log(V.pps), to: Math.log(target), t0: performance.now(), anchor, toFit };
}
function stepZoom(now) {
  const a = V.anim; if (!a) return;
  const s = clamp((now - a.t0) / ZOOM_MS, 0, 1);
  setPps(s >= 1 && a.toFit ? V.fitPps : Math.exp(a.from + (a.to - a.from) * ease(s)));
  if (s >= 1 && a.toFit) V.fit = true;
  relayout(false); keepAnchor(a.anchor); renderZoomUI();
  if (s >= 1) V.anim = null;
}
function zoomBy(f, anchor) { V.ret = null; zoomTo(V.pps * f, anchor, false); }
function zoomFit(animate) { V.ret = null; zoomTo('fit', null, animate); }
function viewAnchor() {
  // keyboard zoom keeps the playhead where it is if it is on screen, else the middle of the view
  const tr = table.getBoundingClientRect(), p = posOfTime(S.t);
  if (p) { const sx = p.x - table.scrollLeft + tr.left, sy = p.y - table.scrollTop + tr.top; if (sx >= tr.left && sx <= tr.right && sy >= tr.top && sy <= tr.bottom) return { t: S.t, cx: sx, cy: sy + V.SH / 2 }; }
  return anchorFor(tr.left + tr.width / 2, tr.top + tr.height / 2);
}
// Click-to-zoom: make the object comfortable to cut in, unless it already is.
function zoomToObject(uid, anchor) {
  const it = S.items.find((x) => x.uid === uid); if (!it) return;
  const viewW = V.layout === 'ribbon' ? table.clientWidth - PADX * 2 : V.LW;
  const target = clamp(Math.max(realPps(), (viewW * 0.8) / lenOf(it)), V.fitPps, maxPps());
  if (target <= V.pps * 1.05) return;
  if (V.ret == null) V.ret = V.fit ? 'fit' : V.pps;
  zoomTo(target, anchor, true);
}
function zoomBack(anchor) { if (V.ret == null) return false; const r = V.ret; V.ret = null; zoomTo(r, anchor, true); return true; }
const zs = $('#zoomSlider');
function renderZoomUI() {
  const lo = V.fitPps, hi = Math.max(lo * 1.0001, maxPps());
  zs.value = String(Math.round(Math.log(V.pps / lo) / Math.log(hi / lo) * 1000));
  zs.setAttribute('aria-valuetext', V.fit ? 'Fit' : `${(V.pps / lo).toFixed(1)} times fit`);
  $('#zoomFit').setAttribute('aria-pressed', V.fit);
  $('#zoomOut').disabled = V.fit; $('#zoomIn').disabled = V.pps >= hi * 0.999;
}
zs.addEventListener('input', () => { const lo = V.fitPps, hi = Math.max(lo * 1.0001, maxPps()); V.ret = null; zoomTo(lo * Math.pow(hi / lo, zs.value / 1000), viewAnchor(), false); });
$('#zoomIn').addEventListener('click', () => zoomBy(1.6, viewAnchor()));
$('#zoomOut').addEventListener('click', () => zoomBy(1 / 1.6, viewAnchor()));
$('#zoomFit').addEventListener('click', () => zoomFit(true));
table.addEventListener('wheel', (e) => {
  if (e.ctrlKey || e.metaKey) { // pinch on a trackpad arrives as ctrl+wheel; Cmd-scroll as meta+wheel
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY, now = performance.now();
    // one gesture keeps the moment it started on, so it stays under the pointer the whole way
    if (!wheelAnchor || now - wheelAnchor.at > 300 || Math.hypot(e.clientX - wheelAnchor.a.cx, e.clientY - wheelAnchor.a.cy) > 4) { const a = anchorFor(e.clientX, e.clientY); wheelAnchor = a ? { a, at: now } : null; }
    if (wheelAnchor) wheelAnchor.at = now;
    zoomBy(Math.exp(-dy * 0.0035), wheelAnchor && wheelAnchor.a);
    return;
  }
  if (V.layout === 'ribbon' && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); table.scrollLeft += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; }
}, { passive: false });
let wheelAnchor = null;
let gestureStart = null; // Safari pinch
table.addEventListener('gesturestart', (e) => { e.preventDefault(); gestureStart = { pps: V.pps, a: anchorFor(e.clientX, e.clientY) }; });
table.addEventListener('gesturechange', (e) => { e.preventDefault(); if (gestureStart) { V.ret = null; zoomTo(gestureStart.pps * e.scale, gestureStart.a, false); } });
table.addEventListener('gestureend', (e) => { e.preventDefault(); gestureStart = null; });

/* ---------- layout and design options ---------- */
function setLayout(mode) {
  if (mode === V.layout) return;
  V.layout = mode; store.set('lcm-layout', mode);
  table.classList.toggle('ribbon', mode === 'ribbon');
  $('#layRows').setAttribute('aria-checked', mode === 'rows'); $('#layRibbon').setAttribute('aria-checked', mode === 'ribbon');
  V.ret = null; V.fit = true; table.scrollTop = 0; table.scrollLeft = 0;
  render({ flip: false });
}
$('#layRows').addEventListener('click', () => setLayout('rows'));
$('#layRibbon').addEventListener('click', () => setLayout('ribbon'));
function setDesign(kind, value) {
  V[kind] = value; store.set('lcm-' + kind, value);
  app.dataset[kind] = value;
  document.querySelectorAll(`#designPanel input[name="${kind}"]`).forEach((i) => { i.checked = i.value === value; });
  if (kind === 'look') { applyLook(); els.forEach((e) => e.remove()); els.clear(); render({ flip: false }); return; }
  els.forEach((e, k) => { if (/^[rogm]:/.test(k)) { e.remove(); els.delete(k); } });
  relayout(false);
}
// The look is styling only: tokens on <html>, the colours script draws with, and one tooltip that names a colour.
function applyLook() {
  document.documentElement.dataset.look = V.look;
  $('#bCut').title = `Cut the strip where you point, or at the ${isAura() ? 'yellow' : 'white'} playhead (B)`;
}
document.querySelectorAll('#designPanel input').forEach((i) => i.addEventListener('change', () => setDesign(i.name, i.value)));
function toggleDesignPanel() { const p = $('#designPanel'); p.hidden = !p.hidden; $('#designBtn').setAttribute('aria-expanded', !p.hidden); }
$('#designBtn').addEventListener('click', toggleDesignPanel);
$('#designClose').addEventListener('click', toggleDesignPanel);

/* ---------- findings, toolbar, output bar ---------- */
function selectionActions() {
  const sel = S.items.filter((it) => S.sel.has(it.uid));
  const clipLeaves = sel.flatMap(allLeaves).filter((l) => l.k === 'clip').length;
  return { n: sel.length, canGroup: sel.length >= 2, canAuto: clipLeaves >= 2, canUngroup: sel.some((it) => it.k === 'group'), canRemove: sel.length > 0 };
}
function renderFindings() {
  const F = findings(S.items), el2 = $('#findText');
  if (!F.flat.length) { el2.innerHTML = '<span>The table is the edit: the strips, read in order, are the video you export.</span>'; return; }
  const parts = [], n = F.clips.length;
  if (F.loops.length) parts.push(`<span>${ICON.loop.replace('<svg', '<svg class="mk" style="color:var(--find-loop)"')}<b>${F.loops.length} of ${n}</b> clips ${F.loops.length === 1 ? 'has' : 'have'} a repeated loop</span>`);
  if (F.mis.length) parts.push(`<span>${ICON.warn.replace('<svg', '<svg class="mk" style="color:var(--find-mis)"')}<b>${F.mis.length}</b> ${F.mis.length === 1 ? "doesn't" : "don't"} match the rest</span>`);
  if (F.jumps) parts.push(`<span>the picture jumps at <b>${F.jumps} of ${F.joins}</b> joins</span>`);
  const acts = [];
  if (F.loops.length) acts.push('<button class="btn" type="button" data-act="removeLoops" title="Cut out the repeats: each clip plays once">Remove loops</button>');
  if (F.jumps && n >= 2 && autojoinWouldChange(S.items)) acts.push('<button class="btn" type="button" data-act="autojoinAll" title="Order every clip by matching pictures, cut out loops, join what follows on">Autojoin all</button>');
  el2.innerHTML = (parts.length ? parts.join('<span class="sep">·</span>') : `<span class="ok">${plural(n, 'clip')}: no repeated loops, everything matches${F.joins ? ', every join follows on' : ''}.</span>`) + (acts.length ? `<span class="acts">${acts.join('')}</span>` : '');
}
function renderToolbar() {
  const a = selectionActions();
  $('#selCount').textContent = a.n ? `${a.n} selected` : '';
  const set = (act, on) => { document.querySelector(`.toolbar [data-act="${act}"]`).disabled = !on; };
  set('group', a.canGroup); set('autojoin', a.canAuto); set('ungroup', a.canUngroup); set('remove', a.canRemove);
  $('#undoBtn').disabled = hpos === 0; $('#redoBtn').disabled = hpos >= hist.length - 1;
  $('#undoBtn').title = hpos ? `Undo: ${hist[hpos].label} (${MOD}Z)` : `Undo (${MOD}Z)`;
  $('#redoBtn').title = hpos < hist.length - 1 ? `Redo: ${hist[hpos + 1].label}` : 'Redo';
  $('#bCut').disabled = !S.items.length; $('#bPreview').disabled = !S.items.length;
  $('#bExport').disabled = !S.items.length || exporting;
  $('#empty').style.display = S.items.length ? 'none' : '';
}
function renderOut() {
  const o = outputSummary(S.items), w = $('#what');
  if (!S.items.length) { w.innerHTML = 'What you will get: nothing yet.'; $('#pop').style.display = 'none'; return; }
  const d = '<span class="dot">·</span>';
  let h = `What you will get: <b>one video, <span class="tc">${fmtShort(o.total)}</span></b>, ${o.maj}${d}<b>${o.copied}</b> copied untouched`;
  h += o.reenc.length ? `${d}<button class="why" type="button" id="whyBtn" aria-expanded="false"><b>${o.reenc.length}</b> re-encoded</button>` : `${d}nothing re-encoded`;
  if (o.removed) h += `${d}<b>${o.removed}</b> ${o.removed === 1 ? 'loop' : 'loops'} left out`;
  if (o.still) h += `${d}<b>${o.still}</b> still ${o.still === 1 ? 'repeats' : 'repeat'} a loop`;
  w.innerHTML = h;
  $('#pop').innerHTML = `<h4>Re-encoded, and why</h4><ul>${o.reenc.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`;
  if (!o.reenc.length) $('#pop').style.display = 'none';
}
function render(opts = {}) {
  computeFit();
  if (V.fit || V.anim == null) setPps(V.fit ? V.fitPps : V.pps);
  relayout(opts.flip !== false);
  renderFindings(); renderToolbar(); renderOut(); renderZoomUI(); renderHiw();
  qlDirty = true;
}

/* ---------- toast ---------- */
let toastTimer = 0;
function toast(msg, withUndo, warn) {
  const t = $('#toast');
  $('#toastMsg').textContent = msg;
  $('#toastUndo').style.display = withUndo ? '' : 'none';
  t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), warn ? 2600 : 4200);
}
$('#toastUndo').addEventListener('click', (e) => { e.stopPropagation(); undo(); });

/* ---------- the one path every change takes: operation -> history -> view ---------- */
function run(op, ...args) { return runResult(Ops[op](S.items, ...args), op); }
function runResult(r, op) {
  if ('error' in r) { if (r.error) toast(r.error, false, true); render(); return null; }
  const joining = (op === 'autojoin' || (op === 'dropFiles' && r.staged)) && !REDUCED;
  if (r.staged) {
    // show the files as a plain drop would, then let them slide into order
    const keep = S.items; S.items = r.staged; computeFit(); setPps(V.fit ? V.fitPps : V.pps); relayout(false); S.items = keep;
  }
  commit(r);
  logOp(r.log);
  // The one choreographed moment: Autojoin. Strips slide into order one after another, then the joins appear.
  if (joining) flipStyle = { dur: 520, stagger: 22, marksDelay: 560 };
  render();
  flipStyle = { dur: FLIP_MS, stagger: 0, marksDelay: 0 };
  if (r.msg) toast(r.msg, true);
  return r;
}
function undo() { if (hpos > 0) { const lbl = hist[hpos].label; restore(hpos - 1); logOp(`undo: ${lbl}`); render(); toast('Undid: ' + lbl, false); } }
function redo() { if (hpos < hist.length - 1) { restore(hpos + 1); logOp(`redo: ${hist[hpos].label}`); render(); toast('Redid: ' + hist[hpos].label, false); } }
const selected = () => S.items.filter((it) => S.sel.has(it.uid)).map((it) => it.uid);

/* =========================================================================
   7. INPUT: pointer events with our own hit-testing (no HTML5 drag and
   drop, which behaves differently across engines). A press becomes a drag
   after 5 px; otherwise it is a click.
   ========================================================================= */
const ghost = $('#ghost'), boxEl = $('#box'), loupe = $('#loupe'), lctx = loupe.querySelector('canvas').getContext('2d');
let press = null, drag = null, boxSel = null, suppressClick = false;
function surfacePt(e) { const r = surface.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function fragAt(e) {
  const n = e.target.closest && e.target.closest('.frag');
  if (!n || !n._fr) return null;
  const fr = n._fr, r = n.getBoundingClientRect(), u = clamp((e.clientX - r.left) / r.width, 0, 1);
  return { fr, t: fr.t0 + u * (fr.t1 - fr.t0), node: n };
}
function insertionIndex(e) {
  const p = surfacePt(e);
  const line = Math.max(0, Math.floor((p.y - V.top0) / lineHFor(V.SH)));
  // over the insertion gap itself: stay put, so a reflow under the pointer can't make it jump back and forth
  const ph = lastL.frags.find((f) => f.kind === 'ph'), g = gapFor(V.SH);
  if (ph && drag && drag.idx != null && (V.layout === 'ribbon' || ph.line === line) && p.x - PADX >= ph.x - g && p.x - PADX <= ph.x + ph.w + g) return drag.idx;
  const P = (V.layout === 'ribbon' ? 0 : line) * 1e9 + (p.x - PADX);
  let idx = 0;
  for (const o of lastL.objs) { const f = o.first; const mid = f.line * 1e9 + f.x + Math.min(f.w, 400) / 2; if (mid < P) idx++; }
  return idx;
}
function overTable(e) { const r = table.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; }
function overApp(e) { const r = app.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; }

function showGhost(srcCanvas, text, sub) {
  const cv = ghost.querySelector('canvas'), c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height);
  if (srcCanvas) { const sw = Math.min(srcCanvas.width, srcCanvas.height * 16 / 9); c.drawImage(srcCanvas, 0, 0, sw, srcCanvas.height, 0, 0, cv.width, cv.height); }
  cv.style.display = srcCanvas ? '' : 'none';
  ghost.querySelector('.gt').textContent = text; ghost.querySelector('.gs').textContent = sub || '';
  ghost.style.display = 'flex';
}
function moveGhost(e) { ghost.style.left = (e.clientX + 14) + 'px'; ghost.style.top = (e.clientY + 12) + 'px'; }

function startRowDrag(e) {
  hideSkim();
  const top = press.top;
  if (!S.sel.has(top)) { S.sel = new Set([top]); S.anchor = top; }
  const uids = S.items.filter((it) => S.sel.has(it.uid)).map((it) => it.uid);
  const o0 = lastL.objs.find((o) => o.uid === uids[0]), first = o0 && els.get('f:' + o0.first.key);
  let w = 0; lastL.objs.filter((o) => uids.includes(o.uid)).forEach((o) => o.frags.forEach((f) => { w += f.w; }));
  drag = { kind: 'rows', uids, set: new Set(uids), idx: null, w: clamp(w + (uids.length - 1) * gapFor(V.SH), 48, Math.max(220, V.SH * 2.4)) };
  const it0 = S.items.find((it) => it.uid === uids[0]);
  showGhost(first && first.firstChild, uids.length === 1 ? rowName(it0) : `${uids.length} pieces`, '');
  moveGhost(e);
  const idx = S.items.findIndex((it) => it.uid === uids[0]);
  drag.idx = S.items.slice(0, idx).filter((it) => !drag.set.has(it.uid)).length;
  layoutPh = { idx: drag.idx, w: drag.w };
  relayout(true);
  dragMove(e);
}
function dragMove(e) {
  drag.x = e.clientX; drag.y = e.clientY; moveGhost(e);
  if (drag.kind === 'ext' && drag.type === 'drop') { drag.shift = e.shiftKey; ghost.querySelector('.gs').textContent = drag.shift ? 'Shift: in picture order, joined' : 'separate strips'; }
  if (overTable(e)) {
    const idx = insertionIndex(e);
    if (idx !== drag.idx || !layoutPh) { drag.idx = idx; layoutPh = { idx, w: drag.w }; relayout(true); }
  } else if (layoutPh && drag.kind === 'ext') { drag.idx = null; layoutPh = null; relayout(true); }
}
function autoScroll() {
  if (!drag || drag.y == null) return;
  const r = table.getBoundingClientRect(), edge = 36;
  if (V.layout === 'ribbon') {
    if (drag.y < r.top - 40 || drag.y > r.bottom + 40) return;
    let d = 0; if (drag.x < r.left + edge && drag.x > r.left - 60) d = -12; else if (drag.x > r.right - edge && drag.x < r.right + 60) d = 12;
    if (d) { table.scrollLeft += d; dragMove({ clientX: drag.x, clientY: drag.y, shiftKey: drag.shift }); }
    return;
  }
  if (drag.x < r.left || drag.x > r.right) return;
  let d = 0; if (drag.y < r.top + edge && drag.y > r.top - 40) d = -10; else if (drag.y > r.bottom - edge && drag.y < r.bottom + 40) d = 10;
  if (d) { table.scrollTop += d; dragMove({ clientX: drag.x, clientY: drag.y, shiftKey: drag.shift }); }
}
function endDrag(e, cancel) {
  ghost.style.display = 'none';
  const d = drag; drag = null; layoutPh = null;
  if (cancel || !d) { render(); return; }
  if (d.kind === 'rows') {
    if (d.idx == null) { render(); return; }
    const rest = S.items.filter((it) => !d.set.has(it.uid));
    const full = d.idx < rest.length ? S.items.indexOf(rest[d.idx]) : S.items.length;
    if (!run('move', d.uids, full)) render();
  } else {
    if (!overApp(e)) { render(); return; }
    const idx = d.idx == null ? S.items.length : d.idx;
    if (d.type === 'photo') run('addPhoto', idx); else run('dropFiles', idx, d.type === 'shiftdrop' || d.shift);
  }
}

table.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  hideMenu(); hidePop();
  const f = e.target.closest('.frag');
  table.setPointerCapture(e.pointerId);
  if (f) {
    const hit = fragAt(e);
    press = { x: e.clientX, y: e.clientY, top: f.dataset.top, t: hit ? hit.t : startOfTop(f.dataset.top), mods: { shift: e.shiftKey, meta: e.metaKey || e.ctrlKey } };
  } else {
    const p = surfacePt(e);
    boxSel = { x0: p.x, y0: p.y, cx: e.clientX, cy: e.clientY, base: (e.shiftKey || e.metaKey || e.ctrlKey) ? new Set(S.sel) : new Set(), moved: false };
  }
  e.preventDefault();
});
table.addEventListener('pointermove', (e) => {
  if (drag) { dragMove(e); return; }
  if (press) { if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) startRowDrag(e); return; }
  if (boxSel) {
    const p = surfacePt(e);
    if (!boxSel.moved && Math.hypot(p.x - boxSel.x0, p.y - boxSel.y0) < 4) return;
    boxSel.moved = true; hideSkim();
    const x0 = Math.min(p.x, boxSel.x0), x1 = Math.max(p.x, boxSel.x0), y0 = Math.min(p.y, boxSel.y0), y1 = Math.max(p.y, boxSel.y0);
    Object.assign(boxEl.style, { display: 'block', left: x0 + 'px', top: y0 + 'px', width: (x1 - x0) + 'px', height: (y1 - y0) + 'px' });
    const next = new Set(boxSel.base);
    lastL.objs.forEach((o) => { if (o.frags.some((f) => { const fx = PADX + f.x, fy = lineTop(f.line) + TAB; return fx < x1 && fx + f.w > x0 && fy < y1 && fy + V.SH > y0; })) next.add(o.uid); });
    if (next.size !== S.sel.size || [...next].some((u) => !S.sel.has(u))) { S.sel = next; relayout(false); renderToolbar(); }
    return;
  }
  skimAt(e);
});
table.addEventListener('pointerup', (e) => {
  if (drag) { endDrag(e, false); press = null; return; }
  if (press) {
    const p = press; press = null;
    if (p.mods.shift || p.mods.meta) { selectTop(p.top, p.mods); render({ flip: false }); }
    else {
      S.sel = new Set([p.top]); S.anchor = p.top; S.t = p.t;
      render({ flip: false });
      zoomToObject(p.top, { t: p.t, cx: e.clientX, cy: e.clientY });
      skimAt(e);
    }
    return;
  }
  if (boxSel) {
    const b = boxSel; boxSel = null; boxEl.style.display = 'none';
    if (!b.moved) { S.sel = new Set(); zoomBack(anchorFor(b.cx, b.cy)); render({ flip: false }); }
    else { const first = S.items.find((it) => S.sel.has(it.uid)); S.anchor = first ? first.uid : null; render({ flip: false }); }
  }
});
table.addEventListener('pointercancel', (e) => { if (drag) endDrag(e, true); press = null; if (boxSel) { boxSel = null; boxEl.style.display = 'none'; } });
table.addEventListener('pointerleave', () => { if (!drag && !press) hideSkim(); });
table.addEventListener('scroll', () => { if (S.skim != null) hideSkim(); if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(() => { scrollQueued = false; if (lastL && !V.anim) applyLayout(lastL, false); }); } });
let scrollQueued = false;
table.addEventListener('dragstart', (e) => e.preventDefault());

function startOfTop(uid) { const st = topStarts(S.items); const i = S.items.findIndex((it) => it.uid === uid); return i >= 0 ? st[i] : 0; }
function selectTop(uid, mods) {
  const order = S.items.map((it) => it.uid);
  if (mods.shift && S.anchor && order.includes(S.anchor)) {
    const a = order.indexOf(S.anchor), b = order.indexOf(uid);
    const range = order.slice(Math.min(a, b), Math.max(a, b) + 1);
    S.sel = new Set(mods.meta ? [...S.sel, ...range] : range);
  } else if (mods.meta) { if (S.sel.has(uid)) S.sel.delete(uid); else S.sel.add(uid); S.anchor = uid; }
  else { S.sel = new Set([uid]); S.anchor = uid; }
}

/* skimming: the moment under the pointer, enlarged above the strip */
let skimRaf = 0, skimEv = null;
function skimAt(e) {
  if (qlOpen) return;
  skimEv = { target: e.target, clientX: e.clientX, clientY: e.clientY };
  if (!skimRaf) skimRaf = requestAnimationFrame(() => { skimRaf = 0; doSkim(skimEv); });
}
function doSkim(e) {
  const hit = e && fragAt(e);
  if (!hit) { hideSkim(); return; }
  S.skim = hit.t;
  placeLine($('#skim'), hit.t, 0);
  const r = hit.node.getBoundingClientRect();
  /* the enlarged frame is only for strips smaller than it: once the strip itself is at least as tall, the strip is the picture */
  if (r.height >= 126) { loupe.style.display = 'none'; return; }
  const flat = flatten(S.items), f = leafAt(flat, hit.t);
  // the enlarged frame takes the clip's own shape (no bars): 224 x 126 for the output's shape, 126 px on the short side otherwise
  const ar = f.leaf.k === 'clip' ? clipAR(f.leaf.clip) : 16 / 9;
  const LW = ar >= 16 / 9 - 0.01 ? 224 : ar >= 1 ? Math.round(126 * ar) : 126, LH = ar >= 1 ? 126 : Math.round(126 / ar);
  const lcv = lctx.canvas;
  if (lcv.width !== LW * 2 || lcv.height !== LH * 2) { lcv.width = LW * 2; lcv.height = LH * 2; lcv.style.width = LW + 'px'; lcv.style.height = LH + 'px'; }
  lctx.save(); lctx.scale(2, 2);
  drawLeafFrame(lctx, LW, LH, f.leaf, Math.max(0, hit.t - f.start), false);
  lctx.restore();
  $('#loupeName').textContent = leafName(f.leaf);
  $('#loupeTime').textContent = `${fmtTC(hit.t - f.start)} of ${fmtTC(f.end - f.start)}`;
  const st = $('#stage').getBoundingClientRect();
  let lx = e.clientX - st.left - LW / 2; lx = clamp(lx, 8, st.width - LW - 8);
  let ly = r.top - st.top - LH - 12; if (ly < 4) ly = r.bottom - st.top + 12;
  if (ly + LH > st.height) ly = Math.max(4, r.top - st.top + 8);
  loupe.style.left = lx + 'px'; loupe.style.top = ly + 'px'; loupe.style.display = 'block';
}
function hideSkim() { S.skim = null; $('#skim').style.display = 'none'; loupe.style.display = 'none'; }

/* demo controls outside the frame: click adds at the end, drag places it */
document.querySelectorAll('[data-demo]').forEach((btn) => {
  let p = null;
  btn.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; p = { x: e.clientX, y: e.clientY }; btn.setPointerCapture(e.pointerId); e.preventDefault(); });
  btn.addEventListener('pointermove', (e) => {
    if (!p) return;
    if (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) {
      const type = btn.dataset.demo;
      drag = { kind: 'ext', type, idx: null, shift: type === 'shiftdrop', w: type === 'photo' ? Math.round(V.SH * 0.72) : Math.round(V.SH * 2.2) };
      if (type === 'photo') showGhost(photoImage(photoN % 3), `photo_${photoN + 1}.jpg`, 'held 3 s');
      else showGhost(null, '12 clips', type === 'shiftdrop' ? 'Shift: in picture order, joined' : 'separate strips');
    }
    if (drag) dragMove(e);
  });
  btn.addEventListener('pointerup', (e) => { if (drag && drag.kind === 'ext') { suppressClick = true; endDrag(e, false); } p = null; });
  btn.addEventListener('pointercancel', (e) => { if (drag) endDrag(e, true); p = null; });
  btn.addEventListener('click', (e) => {
    if (suppressClick) { suppressClick = false; return; }
    const type = btn.dataset.demo;
    if (type === 'photo') run('addPhoto'); else run('dropFiles', undefined, type === 'shiftdrop' || e.shiftKey);
  });
});
$('#startOver').addEventListener('click', () => run('clear'));

/* ---------- context menu + action buttons ---------- */
const menu = $('#menu');
let menuCutT = null;
function showMenu(x, y) {
  const a = selectionActions();
  const item = (act, label, key, en, sub) => `<button type="button" role="menuitem" data-act="${act}" ${en ? '' : 'disabled'}><span>${label}${sub ? `<span class="sub">${sub}</span>` : ''}</span><span class="k">${key}</span></button>`;
  menu.innerHTML = [
    item('group', 'Group', 'G', a.canGroup, 'Join them as they are'),
    item('autojoin', 'Autojoin', 'J', a.canAuto, 'Order by picture, cut out loops, join'),
    item('ungroup', 'Ungroup', 'U', a.canUngroup, 'Separate them again'),
    '<hr>',
    item('cutHere', 'Cut here', 'B', menuCutT != null),
    item('remove', 'Remove', IS_MAC ? '⌫' : 'Del', a.canRemove),
  ].join('');
  menu.style.display = 'block';
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.min(x, innerWidth - mw - 8) + 'px';
  menu.style.top = Math.min(y, innerHeight - mh - 8) + 'px';
  const first = menu.querySelector('button:not(:disabled)'); if (first) first.focus();
}
function hideMenu() { menu.style.display = 'none'; }
table.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const f = e.target.closest('.frag');
  menuCutT = null;
  if (f) {
    const top = f.dataset.top;
    if (!S.sel.has(top)) { S.sel = new Set([top]); S.anchor = top; render({ flip: false }); }
    const hit = fragAt(e); if (hit) menuCutT = hit.t;
  }
  hideSkim();
  showMenu(e.clientX, e.clientY);
});
function doCut(t) {
  const r = run('cut', t);
  if (r) { S.t = t; placeLine($('#playhead'), S.t, 6); if (isAura()) swipe(t); }
  return r;
}
// Aura: a cut shows for a moment as three claw cuts through the strip where it was made.
function swipe(t) {
  const p = posOfTime(t); if (!p || REDUCED) return;
  const h = Math.round(V.SH * 0.9), w = Math.round(h * 0.42), s = document.createElement('div');
  s.className = 'swipe'; Object.assign(s.style, { left: (p.x - w / 2) + 'px', top: (p.y + (V.SH - h) / 2) + 'px', width: w + 'px', height: h + 'px' });
  s.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 42 100" preserveAspectRatio="none" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path pathLength="1" d="M14 2 4 98M26 2 16 98M38 2 28 98" stroke-dasharray="1" stroke-dashoffset="1" vector-effect="non-scaling-stroke"/></svg>`;
  surface.appendChild(s);
  s.querySelector('path').animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
  s.animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { duration: 520, easing: 'ease-in' }).onfinish = () => s.remove();
}
function runAct(act) {
  hideMenu();
  if (act === 'cutHere') { if (menuCutT != null) doCut(menuCutT); }
  else if (act === 'removeLoops') run('removeLoops');
  else if (act === 'autojoinAll') run('autojoin', S.items.map((it) => it.uid));
  else run(act, selected());
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && !b.disabled) { runAct(b.dataset.act); return; }
  if (!e.target.closest('.menu')) hideMenu();
  if (e.target.closest('#whyBtn')) { const p = $('#pop'); const on = p.style.display !== 'block'; p.style.display = on ? 'block' : 'none'; e.target.closest('#whyBtn').setAttribute('aria-expanded', on); return; }
  if (!e.target.closest('.pop')) hidePop();
});
function hidePop() { $('#pop').style.display = 'none'; const w = $('#whyBtn'); if (w) w.setAttribute('aria-expanded', 'false'); }
menu.addEventListener('keydown', (e) => {
  const bs = [...menu.querySelectorAll('button:not(:disabled)')], i = bs.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); (bs[(i + 1) % bs.length] || bs[0]).focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); (bs[(i - 1 + bs.length) % bs.length] || bs[0]).focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); hideMenu(); }
  e.stopPropagation();
});
$('#undoBtn').addEventListener('click', undo);
$('#redoBtn').addEventListener('click', redo);
$('#bCut').addEventListener('click', () => doCut(S.t));
$('#bPreview').addEventListener('click', () => togglePreview());

/* ---------- preview on demand (Quick Look style) ---------- */
let qlOpen = false, qlR0 = 0, qlR1 = 0, qlDirty = true, qlBack = null;
const ql = $('#ql'), qctx = $('#qlCanvas').getContext('2d');
function togglePreview(sel) { if (qlOpen) closePreview(); else openPreview(sel); }
// Space: play the whole edit from the marker (to watch a join, click just before it and press Space).
// Shift-Space: play the selected objects, from the start of the first to the end of the last.
function openPreview(sel) {
  if (!S.items.length) return;
  hideSkim(); hideMenu();
  const total = totalOf(S.items), st = topStarts(S.items);
  const selIdx = S.items.map((it, i) => S.sel.has(it.uid) ? i : -1).filter((i) => i >= 0);
  if (sel === true && selIdx.length) { qlR0 = st[selIdx[0]]; const l = selIdx[selIdx.length - 1]; qlR1 = st[l] + lenOf(S.items[l]); S.t = qlR0; }
  else { qlR0 = 0; qlR1 = total; if (S.t >= total - 1e-3) S.t = 0; }
  qlOpen = true; S.playing = true; qlDirty = true;
  ql.classList.add('on'); ql.setAttribute('aria-hidden', 'false');
  qlBack = document.activeElement;
  $('#qlPlay').focus();
}
function closePreview() {
  qlOpen = false; S.playing = false;
  ql.classList.remove('on'); ql.setAttribute('aria-hidden', 'true');
  // give keyboard focus back: left on the hidden play button it would swallow the next Space
  if (ql.contains(document.activeElement)) { document.activeElement.blur(); if (qlBack && qlBack.isConnected && qlBack !== document.body) qlBack.focus({ preventScroll: true }); }
}
function drawPreview() {
  const cv = $('#qlCanvas'), W = cv.width, H = cv.height;
  const flat = flatten(S.items), f = leafAt(flat, Math.min(S.t, qlR1 - 1e-4));
  if (f) drawLeafFrame(qctx, W, H, f.leaf, Math.max(0, S.t - f.start), true);
  const i = f ? f.path.map((x) => x + 1).join('.') : '';
  $('#qlName').textContent = f ? `${leafName(f.leaf)} · piece ${i} of ${S.items.length}` : '';
  const span = Math.max(1e-6, qlR1 - qlR0), p = clamp((S.t - qlR0) / span, 0, 1);
  $('#qlFill').style.width = (p * 100) + '%'; $('#qlKnob').style.left = (p * 100) + '%';
  $('#qlTime').textContent = `${fmtTC(S.t - qlR0)} / ${fmtTC(span)}`;
  $('#qlPlay').innerHTML = S.playing ? ICON.pause : ICON.play;
  $('#qlPlay').setAttribute('aria-label', S.playing ? 'Pause' : 'Play');
}
$('#qlPlay').addEventListener('click', () => { if (!S.playing && S.t >= qlR1 - 1e-3) S.t = qlR0; S.playing = !S.playing; qlDirty = true; });
$('#qlClose').addEventListener('click', closePreview);
ql.addEventListener('pointerdown', (e) => { if (e.target === ql) closePreview(); });
(() => {
  const sc = $('#qlScrub');
  sc.addEventListener('pointerdown', (e) => {
    sc.setPointerCapture(e.pointerId);
    const go = (ev) => { const r = sc.getBoundingClientRect(); S.t = qlR0 + clamp((ev.clientX - r.left) / r.width, 0, 1) * (qlR1 - qlR0); qlDirty = true; };
    go(e);
    const mv = (ev) => go(ev), up = () => { sc.removeEventListener('pointermove', mv); sc.removeEventListener('pointerup', up); };
    sc.addEventListener('pointermove', mv); sc.addEventListener('pointerup', up);
  });
})();

/* ---------- clock ---------- */
let lastTs = 0;
function tick(ts) {
  const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 0; lastTs = ts;
  tileRendersLeft = TILE_RENDERS_PER_FRAME;
  if (V.anim) stepZoom(ts);
  else if (needsRepaint && lastL) { needsRepaint = false; applyLayout(lastL, false); }
  if (qlOpen && S.playing) {
    S.t += dt;
    if (S.t >= qlR1) { S.t = qlR1; S.playing = false; }
    qlDirty = true;
    placeLine($('#playhead'), S.t, 6);
    const p = posOfTime(S.t);
    if (p) {
      if (V.layout === 'ribbon') { const x = p.x - table.scrollLeft; if (x < 0 || x > table.clientWidth) table.scrollLeft = Math.max(0, p.x - 60); }
      else { const y = p.y - table.scrollTop; if (y < 0 || y + V.SH > table.clientHeight) table.scrollTop = Math.max(0, p.y - 30); }
    }
  }
  if (qlOpen && qlDirty) { qlDirty = false; drawPreview(); }
  if (drag) autoScroll();
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
let lastSize = '';
new ResizeObserver(() => { const s = table.clientWidth + 'x' + table.clientHeight; if (s === lastSize) return; lastSize = s; render({ flip: false }); }).observe(table);

/* ---------- export ---------- */
let exporting = false;
$('#bExport').addEventListener('click', () => {
  if (!S.items.length || exporting) return;
  const o = outputSummary(S.items);
  exporting = true; renderToolbar();
  const prog = $('#prog'), t0 = performance.now(), D = REDUCED ? 0 : 1100;
  const step = (now) => {
    const p = D ? Math.min(1, (now - t0) / D) : 1;
    prog.style.width = (p * 100) + '%';
    if (p < 1) requestAnimationFrame(step);
    else { exporting = false; prog.style.width = '0'; renderToolbar(); toast(`Exported ${o.name}: ${fmtShort(o.total)}, ${o.copied} copied, ${o.reenc.length} re-encoded. Mockup: no file was written.${isAura() ? " Bob's your uncle." : ''}`, false); }
  };
  requestAnimationFrame(step);
});

/* ---------- keyboard ---------- */
document.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input:not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea')) return; // a focused switch must not swallow shortcuts
  const meta = e.metaKey || e.ctrlKey;
  if (e.key === 'Escape') {
    if (drag) { endDrag(e, true); return; }
    if (qlOpen) { closePreview(); return; }
    if (menu.style.display === 'block') { hideMenu(); return; }
    if (!$('#designPanel').hidden) { toggleDesignPanel(); return; }
    hidePop();
    const back = zoomBack(viewAnchor());
    if (S.sel.size || back) { S.sel = new Set(); render({ flip: false }); }
    return;
  }
  if (meta && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomBy(1.6, viewAnchor()); return; }
  if (meta && (e.key === '-' || e.key === '_')) { e.preventDefault(); zoomBy(1 / 1.6, viewAnchor()); return; }
  if (meta && e.key === '0') { e.preventDefault(); zoomFit(true); return; }
  if (meta && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (meta && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); return; }
  if (meta && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); S.sel = new Set(S.items.map((it) => it.uid)); render({ flip: false }); return; }
  if (meta || e.altKey) return;
  if (e.target.type === 'range' && e.key.startsWith('Arrow')) return;
  const onBtn = e.target.closest && e.target.closest('button');
  if (e.key === ' ') { if (onBtn && !e.target.closest('#qlPlay')) return; e.preventDefault(); if (qlOpen) closePreview(); else openPreview(e.shiftKey); return; }
  if (qlOpen) { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); S.t = clamp(S.t + (e.key === 'ArrowLeft' ? -1 : 1), qlR0, qlR1); qlDirty = true; } return; }
  const obj = e.target.closest && e.target.closest('.frag');
  switch (e.key) {
    case 'b': case 'B': e.preventDefault(); doCut(S.skim != null ? S.skim : S.t); break;
    case 'g': case 'G': e.preventDefault(); run('group', selected()); break;
    case 'u': case 'U': e.preventDefault(); run('ungroup', selected()); break;
    case 'j': case 'J': e.preventDefault(); run('autojoin', selected()); break;
    case 'l': case 'L': e.preventDefault(); setLayout(V.layout === 'rows' ? 'ribbon' : 'rows'); break;
    case 'd': case 'D': e.preventDefault(); toggleDesignPanel(); break;
    case 'Delete': case 'Backspace': if (S.sel.size) { e.preventDefault(); run('remove', selected()); } break;
    case ',': S.t = Math.max(0, S.t - 1 / FPS); placeLine($('#playhead'), S.t, 6); break;
    case '.': S.t = Math.min(totalOf(S.items), S.t + 1 / FPS); placeLine($('#playhead'), S.t, 6); break;
    case 'ArrowLeft': case 'ArrowRight': {
      e.preventDefault();
      if (obj) {
        const i = S.items.findIndex((it) => it.uid === obj.dataset.top), n = S.items[i + (e.key === 'ArrowLeft' ? -1 : 1)];
        if (!n) break;
        S.sel = new Set([n.uid]); S.anchor = n.uid; S.t = startOfTop(n.uid);
        render({ flip: false });
        const o = lastL.objs.find((ob) => ob.uid === n.uid);
        if (o && !els.get('f:' + o.first.key)) { // beyond the drawn margin: scroll to its first piece, then draw it
          if (V.layout === 'ribbon') table.scrollLeft = Math.max(0, PADX + o.first.x - 60);
          else table.scrollTop = Math.max(0, lineTop(o.first.line) - 30);
          applyLayout(lastL, false);
        }
        const ne = o && els.get('f:' + o.first.key);
        if (ne) { ne.focus(); ne.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      } else { S.t = clamp(S.t + (e.key === 'ArrowLeft' ? -1 : 1), 0, totalOf(S.items)); placeLine($('#playhead'), S.t, 6); }
      break;
    }
    case 'Enter':
      if (obj) {
        e.preventDefault(); const u = obj.dataset.top; S.sel = new Set([u]); S.anchor = u;
        const r = obj.getBoundingClientRect();
        if (!zoomBack(viewAnchor())) { S.t = startOfTop(u); zoomToObject(u, { t: S.t, cx: r.left + 4, cy: r.top + r.height / 2 }); }
        render({ flip: false });
      }
      break;
    case 'ContextMenu': case 'F10':
      if (e.key === 'F10' && !e.shiftKey) return;
      if (obj) { e.preventDefault(); const r = obj.getBoundingClientRect(); const u = obj.dataset.top; if (!S.sel.has(u)) { S.sel = new Set([u]); render({ flip: false }); } menuCutT = null; showMenu(r.left + 20, r.bottom + 4); }
      break;
    default:
  }
});
