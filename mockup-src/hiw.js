/* =========================================================================
   8. HOW IT WORKS: an optional layer for builders, off by default. Names
   the things on screen, shows the list as data, logs every operation.
   ========================================================================= */
const opLog = [];
let opN = 0;
function logOp(text) { if (!text) return; opLog.unshift(`#${++opN} ${text}`); if (opLog.length > 200) opLog.pop(); }
function annotate(L) {
  surface.querySelectorAll('.ann').forEach((n) => n.remove());
  if (!S.hiw) return;
  const add = (cls, text, left, top, title) => { const a = document.createElement('div'); a.className = 'ann ' + cls; a.textContent = text; a.style.left = left + 'px'; a.style.top = top + 'px'; if (title) a.title = title; surface.appendChild(a); };
  const lf = L.frags.filter((f) => f.kind === 'leaf');
  lf.forEach((fr) => { if (fr.leafFirst && fr.w >= 30) add('kind', fr.w >= 78 ? `${kindOf(fr.leaf)} ${fr.leaf.uid}` : fr.leaf.uid, PADX + fr.x + 2, lineTop(fr.line) - 1, `${kindOf(fr.leaf)} ${fr.leaf.uid}`); });
  for (let i = 1; i < lf.length; i++) {
    const p = lf[i - 1], n = lf[i];
    if (n.leaf.uid === p.leaf.uid || n.line !== p.line) continue;
    const chosen = p.leaf.k === 'photo' || n.leaf.k === 'photo', yes = !chosen && follows(p.leaf, n.leaf);
    add('join ' + (chosen ? 'chosen' : yes ? 'yes' : 'no'), '', PADX + (p.x + p.w + n.x) / 2, lineTop(n.line) + TAB + V.SH / 2,
      chosen ? 'Join to or from a photo: placed by you, not found' : yes ? 'Join confidence: the picture continues across this join' : 'Join confidence: the picture does not continue here');
  }
}
function treeLines(items, depth, out) {
  items.forEach((it) => {
    const pad = '  '.repeat(depth);
    if (it.k === 'group') { out.push(`${pad}group ${it.uid}  ${fmt3(lenOf(it))} s`); treeLines(it.items, depth + 1, out); }
    else if (it.k === 'photo') out.push(`${pad}photo ${it.uid} ${leafName(it)}  ${fmt3(it.dur)} s`);
    else out.push(`${pad}${kindOf(it)} ${it.uid} ${it.clip}  [${fmt3(it.in)}, ${fmt3(it.out)}]`);
  });
  return out;
}
function renderHiw() {
  if (!S.hiw) return;
  const F = findings(S.items);
  const head = [`list: ${S.items.length} objects, ${F.flat.length} leaves, ${fmt3(totalOf(S.items))} s`,
    `findings: ${F.loops.length} repeat, ${F.mis.length} don't match, ${F.jumps}/${F.joins} joins jump`,
    `view: ${V.layout}, ${V.fit ? 'fit' : `zoom ${(V.pps / V.fitPps).toFixed(2)}x fit`}, ${V.pps.toFixed(1)} px/s, strips ${V.SH} px; selected ${selected().join(', ') || 'none'}`, ''];
  $('#hiwData').textContent = head.concat(treeLines(S.items, 0, [])).join('\n');
  $('#hiwLog').textContent = opLog.join('\n') || 'Nothing yet.';
}
$('#hiwToggle').addEventListener('change', (e) => {
  S.hiw = e.target.checked;
  $('#app').classList.toggle('hiw', S.hiw);
  $('#steps').hidden = S.hiw; $('#hiwPanel').hidden = !S.hiw;
  render({ flip: false });
});
// Scale checks for builders: one strip, and three hundred.
$('#load1').addEventListener('click', () => {
  const l = { k: 'clip', uid: newUid(), clip: 'shot_04.mp4', in: 0, out: CLIPS['shot_04.mp4'].dur };
  runResult({ items: [l], sel: [], label: 'Load 1 strip', msg: 'One strip on the table', log: `load(${l.uid})` }, 'load');
});
$('#load300').addEventListener('click', () => {
  const items = Array.from({ length: 25 }, makeFileLeaves).flat();
  const t0 = performance.now();
  runResult({ items, sel: [], label: 'Load 300 strips', msg: null, log: 'load(300 clips)' }, 'load');
  toast(`300 strips laid out and drawn in ${Math.round(performance.now() - t0)} ms`, true);
});

/* ---------- start ---------- */
$('#undoKey').textContent = IS_MAC ? '⌘Z' : 'Ctrl+Z';
app.dataset.joins = V.joins; app.dataset.cont = V.cont; app.dataset.space = V.space;
app.dataset.look = V.look; applyLook();
document.querySelectorAll('#designPanel input').forEach((i) => { i.checked = V[i.name] === i.value; });
table.classList.toggle('ribbon', V.layout === 'ribbon');
$('#layRows').setAttribute('aria-checked', V.layout === 'rows'); $('#layRibbon').setAttribute('aria-checked', V.layout === 'ribbon');
render({ flip: false });

/* test hooks (used by the automated checks; harmless for visitors) */
window.__mock = {
  get items() { return S.items; }, get sel() { return [...S.sel]; }, get t() { return S.t; }, get playing() { return S.playing; },
  get hist() { return { pos: hpos, len: hist.length }; }, get preview() { return qlOpen; },
  run, undo, redo, seek(t) { S.t = Math.max(0, Math.min(totalOf(S.items), t)); placeLine($('#playhead'), S.t, 6); },
  setSel(u) { S.sel = new Set(u); render({ flip: false }); },
  pure: { lenOf, totalOf, flatten, leafAt, findings, outputSummary, allLeaves, follows, sceneRange, autojoinLeaves, Ops },
};
window.__view = {
  objs() { const r = surface.getBoundingClientRect(); return lastL.objs.map((o) => { const f = o.first, w = o.frags.reduce((a, x) => a + x.w, 0); return { uid: o.uid, x: r.left + PADX + f.x, y: r.top + lineTop(f.line) + TAB, w: f.w, h: V.SH, total: w, lines: new Set(o.frags.map((x) => x.line)).size }; }); },
  get zoom() { return { pps: V.pps, fitPps: V.fitPps, SH: V.SH, fitSH: V.fitSH, fit: V.fit, layout: V.layout, ret: V.ret, maxPps: maxPps() }; },
  timeAt: timeAtPoint, setLayout, setDesign, clipInfo: (n) => ({ pass: CLIPS[n].pass, ar: clipAR(n), w: CLIPS[n].w, h: CLIPS[n].h }), get dropIndex() { return drag ? drag.idx : null; },
  screenPos(t) { const p = posOfTime(t); if (!p) return null; const r = surface.getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y, h: V.SH }; },
};
</script>
</body>
</html>
