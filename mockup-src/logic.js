/* =========================================================================
   HOW THIS FILE IS ORGANISED (read top to bottom)
   1. SOURCES      the fake files (simulated: the real app reads real files)
   2. MODEL        the item list and its pure operations
   3. DERIVATIONS  everything the screen shows is computed from the list
   4. HISTORY      undo / redo over list snapshots
   5. PICTURES     drawn stand-ins for video frames (simulated)
   6. VIEW         strips on the table, preview, bars
   7. INPUT        pointer, keyboard, demo controls
   8. HOW IT WORKS the optional annotation / data / log layer
   ========================================================================= */

/* =========================================================================
   1. SOURCES (simulated)
   Each fake file is a window onto one of two drawn scenes. A real build
   gets these facts from the files: duration, size, frame rate, and the
   loop / follow-on findings that come from comparing frames.
   ========================================================================= */
const PALETTE = ['#ff5100', '#ffc569', '#ddffd1', '#00ccff', '#e9d1ff', '#ff0084', '#ff6975', '#ffe6d1', '#ffff69', '#69ff96', '#008cff', '#ae00ff', '#ff002b', '#ff8c00', '#8cff00', '#69ffff', '#0044ff', '#ff00d4', '#ffd1d9'];
const FPS = 30;          // cut points snap to whole frames of the output
const KF = 2;            // fake sources have a keyframe every 2 s
const EPS = 1e-6;
const JOIN_TOL = 0.12;   // two strips "follow on" if the picture continues within this many seconds
const MIN_PIECE = 0.1;   // no cut closer than this to a strip's edge: it would make a sliver nobody can grab
const PHOTO_SECONDS = 3;
const SCENES = { A: { name: 'harbor', len: 52.5 }, B: { name: 'park', len: 7 } };
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl+';
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

// [file name, scene, where it starts in the scene (s), one pass (s), passes, width, height, fps]
const CLIP_DEFS = [
  ['shot_04.mp4', 'A', 0.0, 5.0, 1],
  ['shot_11.mp4', 'A', 5.0, 3.5, 3],
  ['shot_01.mp4', 'A', 8.5, 6.0, 1],
  ['shot_09.mp4', 'A', 14.5, 4.0, 2],
  ['shot_06.mp4', 'A', 18.5, 5.5, 1, 1080, 1920],
  ['shot_02.mp4', 'A', 24.0, 3.0, 3],
  ['shot_12.mp4', 'A', 27.0, 6.5, 1],
  // 2.5 s of the scene is missing between shot_12 and shot_07: that join can only be a guess
  ['shot_07.mp4', 'A', 36.0, 4.5, 2],
  ['shot_03.mp4', 'A', 40.5, 5.0, 1],
  ['shot_10.mp4', 'A', 45.5, 3.5, 3],
  ['shot_05.mp4', 'A', 49.0, 3.5, 2],
  ['IMG_4410.MOV', 'B', 0.0, 7.0, 1, 1440, 1080, 29.97],
];
const CLIPS = {};
CLIP_DEFS.forEach((d, i) => {
  const [name, scene, s0, pass, reps, w = 1920, h = 1080, fps = 30] = d;
  CLIPS[name] = { id: name, name, scene, s0, pass, reps, dur: pass * reps, w, h, fps, color: PALETTE[(i * 7) % PALETTE.length] };
});
const PHOTO_COLORS = ['#e9d1ff', '#ffe6d1', '#69ff96'];

/* =========================================================================
   2. MODEL
   The list IS the edit: top to bottom (on screen: left to right, line by
   line) is the output video. Four kinds of item:
     leaf  {k:'clip',  uid, clip, in, out}   a window onto one file; a whole
                                             file is a "clip", any part of
                                             one is a "piece"
     leaf  {k:'photo', uid, n, v, dur}       a still held for dur seconds
     group {k:'group', uid, by, items:[...]} items joined, by hand
                                             (by:'hand') or by Autojoin
                                             (by:'auto'); groups can hold groups
   Operations below are pure: (items, args) -> { items, sel, label, msg, log }
   or { error }. Only new uids come from a counter.
   ========================================================================= */
let uidN = 1;
const newUid = () => 'u' + (uidN++);
let photoN = 0;
const clone = (x) => JSON.parse(JSON.stringify(x));
const lenOf = (it) => it.k === 'clip' ? it.out - it.in : it.k === 'photo' ? it.dur : it.items.reduce((a, c) => a + lenOf(c), 0);
const totalOf = (items) => items.reduce((a, c) => a + lenOf(c), 0);
const allLeaves = (it) => it.k === 'group' ? it.items.flatMap(allLeaves) : [it];
const leafName = (l) => l.k === 'clip' ? l.clip : `photo_${l.n}.jpg`;
const isWholeFile = (l) => l.k === 'clip' && Math.abs(l.in) < EPS && Math.abs(l.out - CLIPS[l.clip].dur) < EPS;
const kindOf = (it) => it.k === 'group' ? 'group' : it.k === 'photo' ? 'photo' : isWholeFile(it) ? 'clip' : 'piece';
const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
const fmod = (a, m) => { let r = a - Math.floor((a + 1e-9) / m) * m; if (r < 1e-9 || m - r < 1e-9) r = 0; return r; };
const fmt3 = (s) => s.toFixed(3);
function insertAt(items, idx, add) { const a = items.slice(); a.splice(idx == null ? a.length : Math.max(0, Math.min(idx, a.length)), 0, ...add); return a; }
function replaceLeaf(items, uid, repl) {
  return items.flatMap((it) => it.uid === uid ? repl : it.k === 'group' ? [{ ...it, items: replaceLeaf(it.items, uid, repl) }] : [it]);
}
function mapLeaves(items, fn) { return items.map((it) => it.k === 'group' ? { ...it, items: mapLeaves(it.items, fn) } : fn(it)); }
function topIndexes(items, uids) { const set = new Set(uids); return items.map((it, i) => set.has(it.uid) ? i : -1).filter((i) => i >= 0); }

// A clip "repeats" when it holds more than one pass of its loop.
function repeats(l) { if (l.k !== 'clip') return false; const c = CLIPS[l.clip]; return c.reps > 1 && (l.out - l.in) > c.pass + 0.05; }
// Keep one pass. The start stays where it is, so a whole clip keeps its first
// keyframe and is still copied untouched: only the tail is dropped.
function deloop(l) { return repeats(l) ? { ...l, out: l.in + CLIPS[l.clip].pass } : l; }

function makeFileLeaves() {
  return CLIP_DEFS.map(([name]) => ({ k: 'clip', uid: newUid(), clip: name, in: 0, out: CLIPS[name].dur }))
    .sort((a, b) => a.clip.localeCompare(b.clip, 'en-US', { numeric: true, sensitivity: 'base' }));
}

// Autojoin: work out the order by the pictures, cut out loops, and join the
// runs that follow on. Where two runs don't follow on, they stay as separate
// objects with a gap between them, so a guess is never hidden inside a group.
// A lone clip that follows nothing stays loose: a group of one would claim
// a join that doesn't exist. Photos can't be placed by picture, so they go
// after the runs, in the order they were in.
function autojoinLeaves(leaves) {
  const clips = leaves.filter((l) => l.k === 'clip').map((l) => deloop({ ...l }));
  const photos = leaves.filter((l) => l.k === 'photo');
  const loopsRemoved = leaves.filter(repeats).length;
  const byScene = new Map();
  clips.forEach((l) => { const s = CLIPS[l.clip].scene; if (!byScene.has(s)) byScene.set(s, []); byScene.get(s).push(l); });
  const scenes = [...byScene.values()].sort((a, b) => totalOf(b) - totalOf(a)); // the biggest run of matching pictures leads
  const chains = [];
  scenes.forEach((ls) => {
    ls.sort((a, b) => sceneRange(a).a - sceneRange(b).a || a.in - b.in);
    let ch = [];
    ls.forEach((l) => { if (ch.length && !follows(ch[ch.length - 1], l)) { chains.push(ch); ch = []; } ch.push(l); });
    if (ch.length) chains.push(ch);
  });
  const result = chains.map((ch) => ch.length > 1 ? { k: 'group', uid: newUid(), by: 'auto', items: ch } : ch[0]).concat(photos);
  const groups = chains.filter((c) => c.length > 1).length;
  return { result, loopsRemoved, groups, singles: chains.length - groups, photos: photos.length, clips: clips.length };
}
function autojoinMsg(r, verb) {
  const parts = [];
  if (r.groups) parts.push(plural(r.groups, 'joined run'));
  if (r.singles) parts.push(`${plural(r.singles, 'clip')} that ${r.singles === 1 ? "doesn't" : "don't"} follow on, left loose`);
  if (r.photos) parts.push(`${plural(r.photos, 'photo')} after them`);
  return `${verb} ${r.clips} clips in picture order: ${parts.join(', ')}.` + (r.loopsRemoved ? ` ${plural(r.loopsRemoved, 'loop')} cut out.` : '');
}
// Structure without group ids: two lists with the same shape show the same thing.
const shapeOf = (items) => JSON.stringify(items, (k, v) => (v && v.k === 'group') ? { k: 'group', items: v.items } : v);

const Ops = {
  dropFiles(items, idx, shift) {
    const files = makeFileLeaves();
    if (!shift) return { items: insertAt(items, idx, files), sel: [], label: 'Drop 12 files', msg: 'Added 12 strips, sorted by name', log: `insert(${files.length} clips sorted by name, at ${idx ?? items.length})` };
    const r = autojoinLeaves(clone(files));
    // staged: the same strips as a plain drop would leave them, so the view can show them sliding into order
    return { items: insertAt(items, idx, r.result), staged: insertAt(items, idx, files), sel: [], label: 'Shift-drop 12 files', msg: autojoinMsg(r, 'Shift-dropped'), log: `insert(12 clips) + autojoin -> ${r.groups} groups, ${r.singles} loose, ${r.loopsRemoved} loops cut` };
  },
  addPhoto(items, idx) {
    photoN++;
    const p = { k: 'photo', uid: newUid(), n: photoN, v: (photoN - 1) % 3, dur: PHOTO_SECONDS };
    return { items: insertAt(items, idx, [p]), sel: [p.uid], label: `Drop photo_${photoN}.jpg`, msg: `Added photo_${photoN}.jpg, held ${PHOTO_SECONDS} s`, log: `insert(photo ${p.uid}, ${PHOTO_SECONDS} s, at ${idx ?? items.length})` };
  },
  // Cut the leaf under ribbon time t into two. Inside a group the two pieces
  // stay joined (the group keeps its place); on its own a strip becomes two objects.
  cut(items, t) {
    const f = flatten(items).find((x) => t > x.start - EPS && t < x.end + EPS);
    if (!f) return { error: 'Nothing to cut here' };
    if (t < f.start + MIN_PIECE || t > f.end - MIN_PIECE) return { error: `Too close to the edge of the strip: a piece must be at least ${MIN_PIECE} s` };
    const l = f.leaf;
    let a, b;
    if (l.k === 'clip') {
      const at = Math.round((l.in + (t - f.start)) * FPS) / FPS;
      a = { ...l, out: at }; b = { ...l, uid: newUid(), in: at };
    } else {
      const d = Math.round((t - f.start) * FPS) / FPS;
      a = { ...l, dur: d }; b = { ...l, uid: newUid(), dur: Math.round((l.dur - d) * FPS) / FPS };
    }
    const sel = f.top === l.uid ? [a.uid, b.uid] : [f.top];
    return { items: replaceLeaf(items, l.uid, [a, b]), sel, label: `Cut ${leafName(l)}`, msg: `Cut ${leafName(l)} in two`, log: `cut(${l.uid} ${leafName(l)} at ${fmt3(t - f.start)} s) -> ${a.uid} + ${b.uid}`, cutTop: f.top, cutLeaf: l.uid, newPieces: [a.uid, b.uid] };
  },
  // Group: the selected objects become one, in list order, at the place of the first.
  // A selected group stays a group inside the new one, so Ungroup undoes exactly this step.
  group(items, uids) {
    const idxs = topIndexes(items, uids);
    if (idxs.length < 2) return { error: 'Select two or more strips to group' };
    const g = { k: 'group', uid: newUid(), by: 'hand', items: idxs.map((i) => items[i]) };
    const set = new Set(uids);
    return { items: insertAt(items.filter((it) => !set.has(it.uid)), idxs[0], [g]), sel: [g.uid], label: `Group ${idxs.length}`, msg: `Grouped ${idxs.length} together`, log: `group(${idxs.map((i) => items[i].uid).join(', ')}) -> ${g.uid}` };
  },
  // Ungroup: one layer only. Groups that were inside stay grouped.
  ungroup(items, uids) {
    const set = new Set(uids); const sel = []; let n = 0;
    const out = items.flatMap((it) => { if (set.has(it.uid) && it.k === 'group') { n++; sel.push(...it.items.map((c) => c.uid)); return it.items; } return [it]; });
    if (!n) return { error: 'Select a group to ungroup' };
    return { items: out, sel, label: n === 1 ? 'Ungroup' : `Ungroup ${n}`, msg: `Ungrouped: ${plural(sel.length, 'piece')} loose`, log: `ungroup(${[...set].filter((u) => items.some((it) => it.uid === u && it.k === 'group')).join(', ')})` };
  },
  autojoin(items, uids) {
    const idxs = topIndexes(items, uids);
    const leaves = idxs.flatMap((i) => allLeaves(items[i]));
    if (leaves.filter((l) => l.k === 'clip').length < 2) return { error: 'Autojoin needs two or more clips' };
    const r = autojoinLeaves(clone(leaves));
    const contiguous = idxs.every((i, j) => !j || i === idxs[j - 1] + 1);
    if (contiguous && shapeOf(r.result) === shapeOf(idxs.map((i) => items[i]))) return { error: 'Already in picture order: nothing to change' };
    const set = new Set(uids);
    return { items: insertAt(items.filter((it) => !set.has(it.uid)), idxs[0], r.result), sel: r.result.map((x) => x.uid), label: 'Autojoin', msg: autojoinMsg(r, 'Autojoined'), log: `autojoin(${leaves.length} leaves) -> ${r.groups} groups, ${r.singles} loose, ${r.photos} photos, ${r.loopsRemoved} loops cut` };
  },
  remove(items, uids) {
    const set = new Set(uids); const n = items.filter((it) => set.has(it.uid)).length;
    if (!n) return { error: 'Select something to remove' };
    return { items: items.filter((it) => !set.has(it.uid)), sel: [], label: `Remove ${n}`, msg: `Removed ${plural(n, 'object')}`, log: `remove(${[...set].join(', ')})` };
  },
  // Move objects so they land before the object now at index idx (idx counts the full list).
  move(items, uids, idx) {
    const set = new Set(uids);
    const moving = items.filter((it) => set.has(it.uid));
    if (!moving.length) return { error: 'Nothing to move' };
    const before = items.slice(0, idx).filter((it) => !set.has(it.uid)).length;
    const out = insertAt(items.filter((it) => !set.has(it.uid)), before, moving);
    if (out.every((it, i) => it === items[i])) return { error: null };
    return { items: out, sel: moving.map((m) => m.uid), label: moving.length === 1 ? 'Move' : `Move ${moving.length}`, msg: null, log: `move(${moving.map((m) => m.uid).join(', ')} to position ${before + 1})` };
  },
  removeLoops(items) {
    const n = findings(items).loops.length;
    if (!n) return { error: 'No repeated loops' };
    return { items: mapLeaves(items, deloop), sel: null, label: 'Remove loops', msg: `Cut the repeats out of ${plural(n, 'clip')}: each plays once`, log: `deloop(${n} leaves): keep the first pass, drop the tail` };
  },
  clear(items) {
    if (!items.length) return { error: null };
    return { items: [], sel: [], label: 'Clear the table', msg: 'Cleared the table', log: 'clear()' };
  },
};

/* =========================================================================
   3. DERIVATIONS: pure functions of the list
   ========================================================================= */
// Leaves in output order with their place on the output clock.
function flatten(items) {
  const out = []; let t = 0;
  const walk = (list, top, path) => list.forEach((it, i) => {
    const p = path.concat(i), tp = top || it.uid;
    if (it.k === 'group') walk(it.items, tp, p);
    else { const L = lenOf(it); out.push({ leaf: it, start: t, end: t + L, top: tp, path: p }); t += L; }
  });
  walk(items, null, []);
  return out;
}
function leafAt(flat, t) {
  if (!flat.length) return null;
  for (const f of flat) if (t >= f.start - EPS && t < f.end - EPS) return f;
  return flat[flat.length - 1];
}
function topStarts(items) { let t = 0; return items.map((it) => { const s = t; t += lenOf(it); return s; }); }

// Where a leaf's pictures sit in their scene (simulated: the real app gets
// this from frame matching, see the methods document).
function sceneRange(l) {
  const c = CLIPS[l.clip], L = l.out - l.in, off = fmod(l.in, c.pass), a = c.s0 + off;
  const broken = L > c.pass + 0.05 || off + L > c.pass + 0.05; // repeats, or wraps to the start of its loop
  return { scene: c.scene, a, b: a + Math.min(L, c.pass - off), broken };
}
// Join confidence: does the picture at the start of n continue the end of p?
function follows(p, n) {
  if (p.k !== 'clip' || n.k !== 'clip') return false;
  const rp = sceneRange(p), rn = sceneRange(n);
  return !rp.broken && !rn.broken && rp.scene === rn.scene && Math.abs(rn.a - rp.b) < JOIN_TOL;
}
const sigOf = (c) => `${c.w}x${c.h}@${c.fps}`;
function majoritySig(clipLeaves) {
  const counts = new Map(); let best = null, bn = 0;
  clipLeaves.forEach((l) => { const s = sigOf(CLIPS[l.clip]); counts.set(s, (counts.get(s) || 0) + 1); });
  counts.forEach((n, s) => { if (n > bn) { best = s; bn = n; } });
  return best;
}
// "Doesn't match the rest" = a different size or frame rate from the most common one.
function mismatchReason(l, maj) {
  if (l.k !== 'clip' || !maj) return null;
  const c = CLIPS[l.clip];
  if (sigOf(c) === maj) return null;
  const [mw, mrest] = maj.split('x'); const [mh, mf] = mrest.split('@');
  if (c.h > c.w) return { short: 'portrait', long: `Portrait (${c.w}x${c.h}). Most clips are ${mw}x${mh}. It will be re-encoded to fit.` };
  return { short: 'other camera', long: `Different camera: ${c.w}x${c.h} at ${c.fps} fps. Most clips are ${mw}x${mh} at ${mf} fps. It will be re-encoded to match.` };
}
const startsMidGop = (l) => l.k === 'clip' && fmod(l.in, KF) > 0.001;

function findings(items) {
  const flat = flatten(items);
  const clips = flat.map((f) => f.leaf).filter((l) => l.k === 'clip');
  const maj = majoritySig(clips);
  let joins = 0, jumps = 0;
  for (let i = 1; i < flat.length; i++) {
    const p = flat[i - 1].leaf, n = flat[i].leaf;
    if (p.k !== 'clip' || n.k !== 'clip') continue; // a join to or from a photo is chosen, not found
    joins++; if (!follows(p, n)) jumps++;
  }
  return { flat, clips, maj, loops: clips.filter(repeats), mis: clips.filter((l) => mismatchReason(l, maj)), joins, jumps };
}
// How each join reads. Inside a group a join is 'hand' or 'auto' after the
// group that made it. Between two loose objects a join is a 'guess' when an
// Autojoin run sits on one side and the pictures look like the same scene
// but don't follow on: Autojoin left a gap there on purpose. Otherwise 'gap'.
function joinsOf(items) {
  const out = new Map();
  const first = (it) => allLeaves(it)[0], last = (it) => { const ls = allLeaves(it); return ls[ls.length - 1]; };
  const walk = (g) => g.items.forEach((c, i) => { if (i) out.set(last(g.items[i - 1]).uid + '|' + first(c).uid, g.by === 'auto' ? 'auto' : 'hand'); if (c.k === 'group') walk(c); });
  items.forEach((it, i) => {
    if (it.k === 'group') walk(it);
    if (!i) return;
    const a = items[i - 1], l = last(a), r = first(it);
    const auto = (a.k === 'group' && a.by === 'auto') || (it.k === 'group' && it.by === 'auto');
    const sameScene = l.k === 'clip' && r.k === 'clip' && CLIPS[l.clip].scene === CLIPS[r.clip].scene;
    out.set(l.uid + '|' + r.uid, auto && sameScene && !follows(l, r) ? 'guess' : 'gap');
  });
  return out;
}
function autojoinWouldChange(items) {
  const leaves = items.flatMap(allLeaves);
  if (leaves.filter((l) => l.k === 'clip').length < 2) return false;
  const save = uidN; const r = autojoinLeaves(clone(leaves)); uidN = save; // a dry run must not use up ids
  return shapeOf(r.result) !== shapeOf(items);
}
// What the export will be, in plain words. Copy vs re-encode rules:
// a leaf is copied untouched unless it doesn't match the rest, starts between
// keyframes (a cut piece), or is a photo (a still has to become video).
function outputSummary(items) {
  const F = findings(items);
  const leaves = F.flat.map((f) => f.leaf);
  const reenc = []; let copied = 0;
  leaves.forEach((l) => {
    if (l.k === 'photo') { reenc.push(`${leafName(l)}: a still, made into ${l.dur.toFixed(1)} s of video`); return; }
    const mr = mismatchReason(l, F.maj);
    if (mr) reenc.push(`${l.clip}: ${mr.short}, made to match`);
    else if (startsMidGop(l)) reenc.push(`${l.clip} from ${fmtShort(l.in)}: starts between keyframes`);
    else copied++;
  });
  const loopClips = F.clips.filter((l) => CLIPS[l.clip].reps > 1);
  const maj = F.maj ? F.maj.replace('@', ' at ') + ' fps' : '1920x1080 at 30 fps';
  return {
    total: totalOf(items), count: items.length, leaves: leaves.length, copied, reenc,
    removed: loopClips.filter((l) => !repeats(l)).length, still: loopClips.filter(repeats).length, maj,
    name: leaves.length ? leafName(leaves[0]).replace(/\.\w+$/, '') + '-edit.mp4' : '',
  };
}
function fmtTC(s) { s = Math.max(0, s); const m = Math.floor(s / 60), sec = s - m * 60; return `${m}:${sec.toFixed(2).padStart(5, '0')}`; }
function fmtShort(s) { s = Math.max(0, s); const m = Math.floor(s / 60), sec = s - m * 60; return `${m}:${sec.toFixed(1).padStart(4, '0')}`; }
function fmtDur(s) { return s < 60 ? `${s.toFixed(1)} s` : fmtShort(s); }

/* =========================================================================
   4. HISTORY: every change to the list is one undo step. Selection is
   stored with it (so undo also puts your selection back); which strips
   are open is view state and is not.
   ========================================================================= */
const S = { items: [], sel: new Set(), anchor: null, t: 0, playing: false };
let hist = [{ items: [], sel: [], label: '' }], hpos = 0;
function commit(r) {
  hist[hpos].sel = [...S.sel]; // the selection this change was made from, so undo puts it back
  S.items = r.items;
  if (r.sel) S.sel = new Set(r.sel);
  hist = hist.slice(0, hpos + 1);
  hist.push({ items: clone(r.items), sel: [...S.sel], label: r.label });
  hpos = hist.length - 1;
  S.t = Math.min(S.t, totalOf(S.items));
}
function restore(i) {
  hpos = i;
  S.items = clone(hist[i].items);
  S.sel = new Set(hist[i].sel);
  S.t = Math.min(S.t, totalOf(S.items));
}
