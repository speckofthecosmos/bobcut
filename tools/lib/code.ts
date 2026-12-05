// A tiny machine-readable frame ID ("code") burned into every fixture frame, plus its reader.
//
// The bundled ffmpeg has no drawtext, so the human-readable label is an ImageMagick PNG overlay
// (see make-fixtures.ts) and the machine-readable ID is this 4x4 grid of black/white cells drawn
// with drawbox, centred in the frame, side = half the frame's shorter side, inside a grey border.
//
//   W x x B      W/B = orientation guards (only the top-left corner is white)
//   x x x x      x   = 10 data bits (value 0..1023, MSB first, row-major)
//   x x x x            then 2 check bits (popcount(value) % 4)
//   B x x B
//
// The reader finds the picture area (ignoring black letterbox/pillarbox bars), tries the 4 rotations
// and a range of sizes around the nominal one, and accepts a reading only when the guards and the
// check bits agree. It survives lossy re-encoding, scaling, padding and rotation (display-matrix or
// baked-in). It does not survive cropping into the code or non-uniform stretching.
import { ffmpegBuffer } from './ff.ts';

const N = 4;
const dataCells: [number, number][] = [[0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [1, 3], [2, 0], [2, 1], [2, 2], [2, 3], [3, 1], [3, 2]];
export const maxCodeValue = 1023;

const popcount = (v: number) => v.toString(2).split('').filter((b) => b === '1').length;

function cellBits(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > maxCodeValue) throw new Error(`code value out of range: ${value}`);
  const bits: boolean[] = [];
  for (let i = 9; i >= 0; i -= 1) bits.push(((value >> i) & 1) === 1);
  const check = popcount(value) % 4;
  bits.push((check & 2) !== 0, (check & 1) !== 0);
  return bits;
}

export function codeGeometry(w: number, h: number) {
  const side = Math.max(8, 4 * Math.floor((Math.min(w, h) * 0.5) / 4));
  const cell = side / N;
  return { side, cell, x0: Math.floor((w - side) / 2), y0: Math.floor((h - side) / 2) };
}

/** drawbox filters (comma-joined) that burn the code for `value` into a w x h frame */
export function codeFilter(value: number, w: number, h: number) {
  const { side, cell, x0, y0 } = codeGeometry(w, h);
  const b = Math.max(2, Math.round(cell / 2));
  const box = (x: number, y: number, bw: number, bh: number, color: string) => `drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}:color=${color}:t=fill`;
  const filters = [
    box(x0 - b, y0 - b, side + 2 * b, side + 2 * b, '0x808080'),
    box(x0, y0, side, side, 'black'),
    box(x0, y0, cell, cell, 'white'),
  ];
  cellBits(value).forEach((on, i) => {
    if (!on) return;
    const [r, c] = dataCells[i]!;
    filters.push(box(x0 + c * cell, y0 + r * cell, cell, cell, 'white'));
  });
  return filters.join(',');
}

export interface Gray { w: number, h: number, data: Uint8Array }

export function parsePgm(buf: Buffer): Gray {
  // P5\n<w> <h>\n<max>\n<data>
  let pos = 0;
  const tokens: string[] = [];
  while (tokens.length < 4) {
    while (/\s/.test(String.fromCharCode(buf[pos]!))) pos += 1;
    let tok = '';
    while (!/\s/.test(String.fromCharCode(buf[pos]!))) { tok += String.fromCharCode(buf[pos]!); pos += 1; }
    tokens.push(tok);
  }
  pos += 1;
  const [magic, w, h] = tokens;
  if (magic !== 'P5') throw new Error('not a binary PGM');
  return { w: Number(w), h: Number(h), data: buf.subarray(pos, pos + Number(w) * Number(h)) };
}

/** Bounding box of the non-black picture area (letterbox bars are near-black) */
export function contentRect(g: Gray, threshold = 40) {
  let top = -1; let bottom = -1; let left = g.w; let right = -1;
  for (let y = 0; y < g.h; y += 1) {
    let rowHit = false;
    for (let x = 0; x < g.w; x += 1) {
      if (g.data[y * g.w + x]! > threshold) {
        rowHit = true;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
    if (rowHit) { if (top < 0) top = y; bottom = y; }
  }
  if (top < 0) return undefined;
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

const rotations: ((r: number, c: number) => [number, number])[] = [
  (r, c) => [r, c],
  (r, c) => [c, N - 1 - r],
  (r, c) => [N - 1 - r, N - 1 - c],
  (r, c) => [N - 1 - c, r],
];

export interface CodeReading { value: number, rotation: number, scale: number, margin: number }

function tryRead(g: Gray, cx: number, cy: number, side: number, rot: number): CodeReading | undefined {
  const cell = side / N;
  const x0 = cx - side / 2;
  const y0 = cy - side / 2;
  const rad = Math.max(0, Math.floor(cell / 4));
  const sample = (r0: number, c0: number) => {
    const [r, c] = rotations[rot]!(r0, c0);
    const sx = Math.round(x0 + (c + 0.5) * cell);
    const sy = Math.round(y0 + (r + 0.5) * cell);
    let sum = 0; let n = 0;
    for (let y = sy - rad; y <= sy + rad; y += 1) {
      for (let x = sx - rad; x <= sx + rad; x += 1) {
        if (x < 0 || y < 0 || x >= g.w || y >= g.h) return undefined;
        sum += g.data[y * g.w + x]!; n += 1;
      }
    }
    return sum / n;
  };
  const white = sample(0, 0);
  const blacks = [sample(0, N - 1), sample(N - 1, 0), sample(N - 1, N - 1)];
  if (white == null || blacks.some((v) => v == null)) return undefined;
  const maxBlack = Math.max(...blacks as number[]);
  const meanBlack = (blacks as number[]).reduce((a, b) => a + b, 0) / 3;
  const range = white - meanBlack;
  if (white - maxBlack < 50) return undefined;
  const thr = (white + meanBlack) / 2;
  let margin = Infinity;
  const bits: boolean[] = [];
  for (const [r, c] of dataCells) {
    const v = sample(r, c);
    if (v == null) return undefined;
    margin = Math.min(margin, Math.abs(v - thr) / range);
    bits.push(v > thr);
  }
  if (margin < 0.2) return undefined;
  let value = 0;
  for (let i = 0; i < 10; i += 1) value = (value << 1) | (bits[i] ? 1 : 0);
  const check = (bits[10] ? 2 : 0) + (bits[11] ? 1 : 0);
  if (check !== popcount(value) % 4) return undefined;
  return { value, rotation: rot * 90, scale: 0, margin };
}

/** Reads the code from a greyscale frame, or undefined when there's no valid code */
export function readCode(g: Gray): CodeReading | undefined {
  const rect = contentRect(g);
  if (!rect) return undefined;
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const base = Math.min(rect.w, rect.h);
  // nominal size first, then fan out (covers crop-to-fill and pad-to-fit of the code's frame)
  const scales = [0.5];
  for (let d = 0.02; d <= 0.5; d += 0.02) scales.push(0.5 + d, 0.5 - d);
  let best: CodeReading | undefined;
  for (const k of scales) {
    if (k < 0.2 || k > 1) continue;
    for (let rot = 0; rot < 4; rot += 1) {
      const r = tryRead(g, cx, cy, k * base, rot);
      if (r && (!best || r.margin > best.margin)) best = { ...r, scale: Math.round(k * 100) / 100 };
    }
    if (best && best.margin > 0.3) return best;
  }
  return best;
}

/** Decodes the frame at `time` seconds as greyscale (shorter side scaled to 180 px) */
export async function grabGray(file: string, time: number): Promise<Gray> {
  const scale = "scale=w='if(lt(iw,ih),180,-2)':h='if(lt(iw,ih),-2,180)':flags=area";
  const { stdout } = await ffmpegBuffer(['-v', 'error', ...(time > 0 ? ['-ss', time.toFixed(3)] : []), '-i', file, '-frames:v', '1', '-vf', `${scale},format=gray`, '-c:v', 'pgm', '-f', 'image2pipe', '-']);
  if (stdout.length === 0) throw new Error(`no frame at ${time}s in ${file}`);
  return parsePgm(stdout);
}

export async function readCodeAt(file: string, time: number) {
  return readCode(await grabGray(file, time));
}
