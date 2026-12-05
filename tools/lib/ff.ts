// Thin wrappers around the bundled ffmpeg/ffprobe (the only FFmpeg LosslessCut supports).
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';

const execFileP = promisify(execFile);

export const ffDir = process.env['LLC_FF_DIR'] ?? 'lossless-cut/ffmpeg/darwin-arm64';
export const ffmpegPath = join(ffDir, 'ffmpeg');
export const ffprobePath = join(ffDir, 'ffprobe');

export async function run(cmd: string, args: string[], opts: { cwd?: string } = {}) {
  try {
    return await execFileP(cmd, args, { maxBuffer: 1024 * 1024 * 512, encoding: 'utf8', ...opts });
  } catch (err) {
    const e = err as { stderr?: string, message: string };
    throw new Error(`${cmd.split('/').pop()} ${args.join(' ')}\nfailed: ${e.stderr?.slice(-2000) ?? e.message}`);
  }
}

export const ffmpeg = async (args: string[]) => run(ffmpegPath, ['-hide_banner', '-nostdin', ...args]);

/** Runs ffmpeg and returns stdout as a Buffer (for raw frames / pcm) */
export async function ffmpegBuffer(args: string[]): Promise<{ stdout: Buffer, stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-nostdin', ...args]);
    const chunks: Buffer[] = [];
    let stderr = '';
    p.stdout.on('data', (c: Buffer) => chunks.push(c));
    p.stderr.on('data', (c: Buffer) => { stderr += c.toString(); });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) reject(Object.assign(new Error(`ffmpeg ${args.join(' ')} exited ${code}: ${stderr.slice(-2000)}`), { stdout: Buffer.concat(chunks) }));
      else resolve({ stdout: Buffer.concat(chunks), stderr });
    });
  });
}

export interface ProbeStream {
  index: number, codec_type: string, codec_name?: string, profile?: string, width?: number, height?: number,
  pix_fmt?: string, r_frame_rate?: string, avg_frame_rate?: string, time_base?: string, duration?: string, start_time?: string,
  nb_frames?: string, sample_rate?: string, channels?: number, channel_layout?: string, sample_fmt?: string, level?: number,
  side_data_list?: { side_data_type?: string, rotation?: number }[],
}
export interface Probe { streams: ProbeStream[], format: { duration?: string, format_name?: string, size?: string, bit_rate?: string } }

export async function probe(file: string): Promise<Probe> {
  const { stdout } = await run(ffprobePath, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  return JSON.parse(stdout) as Probe;
}

export const fps = (rate?: string) => {
  if (!rate) return NaN;
  const [n, d] = rate.split('/').map(Number);
  return d ? n! / d : n!;
};

export const rotationOf = (s?: ProbeStream) => s?.side_data_list?.find((d) => d.rotation != null)?.rotation ?? 0;

/** Simple concurrency-limited map */
export async function pMap<T, R>(items: T[], fn: (item: T, i: number) => Promise<R>, concurrency = 4): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!, i);
    }
  }));
  return results;
}
