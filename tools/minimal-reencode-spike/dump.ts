import { readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { verifyMerge } from '../lib/verify.ts';
const [out, set] = process.argv.slice(2);
const dir = set === "vtonly" ? join(import.meta.dirname, "vtonly") : join(import.meta.dirname, "fix", set!);
const inputs = readdirSync(dir).filter((f) => f.endsWith('.mp4')).sort().map((f) => join(dir, f));
const r = await verifyMerge({ output: out!, inputs });
console.log(JSON.stringify({ order: r.order.runs, sync: r.sync, inputs: r.inputs }, null, 0));
