// Runs one e2e scenario against a LosslessCut worktree's real app (built renderer, real Electron window, macOS).
//   node tools/run-scenario.ts --app-dir <worktree> --scenario <name|path.ts> --out <dir>
//        [--no-build] [--electron <Electron binary>] [--visible] [--timeout 600] [--viewport 1280x800]
// Exit code: 0 scenario passed, 1 scenario failed, 2 the rig could not run (build/launch/connect problem, another run active).
// See README.md next to this file.
import { spawn, execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { access, mkdir, readFile, readdir, rm, stat, writeFile, appendFile, open as fsOpen } from 'node:fs/promises';
import { createServer } from 'node:net';
import { basename, join, resolve, extname } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';
import { fixturesDir, verifyMerge } from './lib/verify.ts';
import type { Scenario, ScenarioContext } from './lib/scenario.ts';

const execFileP = promisify(execFile);
const toolsDir = import.meta.dirname;
const { values: a } = parseArgs({
  options: {
    'app-dir': { type: 'string' }, scenario: { type: 'string' }, out: { type: 'string' }, 'no-build': { type: 'boolean' },
    electron: { type: 'string' }, visible: { type: 'boolean' }, timeout: { type: 'string' }, viewport: { type: 'string' },
  },
});
if (!a['app-dir'] || !a.scenario || !a.out) {
  const names = (await readdir(join(toolsDir, 'scenarios'))).filter((f) => f.endsWith('.ts') && !f.startsWith('_')).map((f) => f.replace(/\.ts$/, ''));
  console.error(`usage: run-scenario.ts --app-dir <worktree> --scenario <name|path.ts> --out <dir> [--no-build] [--electron path] [--visible] [--timeout s] [--viewport 1280x800]\nscenarios: ${names.join(', ')}`);
  process.exit(2);
}
const appDir = resolve(a['app-dir']);
const outDir = resolve(a.out);
const timeoutSec = Number(a.timeout ?? 600);
const exists = async (p: string) => access(p).then(() => true, () => false);
const sleep = async (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

// ---------- one run at a time ----------
const lockFile = join(toolsDir, '.runner.lock');
async function takeLock() {
  for (let i = 0; i < 2; i += 1) {
    // exclusive create: of two runners started together, only one gets the lock
    try { await writeFile(lockFile, String(process.pid), { flag: 'wx' }); return undefined; } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err; }
    const pid = Number(await readFile(lockFile, 'utf8').catch(() => 'gone'));
    try { process.kill(pid, 0); return `another run is active (pid ${pid}); wait for it, or delete ${lockFile} if that process is gone`; } catch { /* stale */ }
    if (i === 0) await rm(lockFile, { force: true }); // stale: clear it once, then claim it like any other run
  }
  return `another run took ${lockFile} at the same moment; try again`;
}

const scenarioPath = a.scenario.endsWith('.ts') ? resolve(a.scenario) : join(toolsDir, 'scenarios', `${a.scenario}.ts`);
const scenarioName = basename(scenarioPath, '.ts');
const shotsDir = join(outDir, 'shots');
const exportsDir = join(outDir, 'exports');
const profileDir = join(outDir, 'llc-e2e-profile'); // unique marker for pgrep
const appLog = join(outDir, 'app.log');
const result: Record<string, unknown> = { scenario: scenarioName, appDir, outDir, startedAt: new Date().toISOString() };
const notes: Record<string, unknown> = {};
const steps: string[] = [];
const pageErrors: string[] = [];
const shots: string[] = [];
const t0 = Date.now();
const log = (...m: unknown[]) => {
  const line = `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${m.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}`;
  steps.push(line);
  console.log(line);
};

let app: ChildProcess | undefined;
let browser: Browser | undefined;
let exitCode = 0;

async function freePort() {
  return new Promise<number>((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => res(port)); });
  });
}

async function stillRunning() {
  try {
    const { stdout } = await execFileP('pgrep', ['-f', profileDir]);
    return stdout.trim().split('\n').filter(Boolean).map(Number).filter((pid) => pid !== process.pid);
  } catch { return []; }
}

async function shutdown(apiPort: number | undefined) {
  if (browser) await browser.close().catch(() => undefined); // over CDP this only disconnects
  if (app && app.exitCode == null && app.signalCode == null) {
    if (apiPort) await fetch(`http://127.0.0.1:${apiPort}/api/action/quit`, { method: 'POST', signal: AbortSignal.timeout(3000) }).catch(() => undefined);
    const exited = new Promise((r) => { app!.once('exit', r); });
    await Promise.race([exited, sleep(8000)]);
    if (app.exitCode == null && app.signalCode == null) { app.kill('SIGTERM'); await Promise.race([exited, sleep(4000)]); }
    if (app.exitCode == null && app.signalCode == null) app.kill('SIGKILL');
  }
  // helpers (GPU, renderer) carry the profile path in their args too
  let left = await stillRunning();
  for (let i = 0; left.length && i < 10; i += 1) { await sleep(500); left = await stillRunning(); }
  if (left.length) {
    for (const pid of left) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
    await sleep(500);
    left = await stillRunning();
  }
  result['processesLeft'] = left;
  if (left.length) log('WARNING: app processes still running:', left);
}

async function extractFfmpegCommands() {
  const text = await readFile(appLog, 'utf8').catch(() => '');
  const cmds: string[] = [];
  let cur: string | undefined;
  for (const line of text.split('\n')) {
    const m = /^\S+Z (?:info|warn|error): (ffmpeg .*)$/.exec(line);
    if (m) { if (cur) cmds.push(cur); cur = m[1]; continue; }
    if (/^\S+Z \w+: /.test(line) || line.startsWith('[')) { if (cur) { cmds.push(cur); cur = undefined; } continue; }
    if (cur && line.trim()) cur += `\n${line}`;
  }
  if (cur) cmds.push(cur);
  await writeFile(join(outDir, 'ffmpeg-commands.txt'), cmds.join('\n\n') + (cmds.length ? '\n' : ''));
  return cmds.length;
}

let apiPort: number | undefined;
const lockProblem = await takeLock();
if (lockProblem) { console.error(lockProblem); process.exit(2); }
const onSignal = () => { void shutdown(apiPort).finally(() => rm(lockFile, { force: true })).finally(() => process.exit(130)); };
process.once('SIGINT', onSignal);
process.once('SIGTERM', onSignal);
const watchdog = setTimeout(() => { log(`TIMEOUT after ${timeoutSec} s`); result['error'] = `timeout after ${timeoutSec} s`; exitCode = 1; void finish(); }, timeoutSec * 1000);

let finished = false;
let outClaimed = false; // set once --out carries this rig's marker; reports are written only then
async function finish() {
  if (finished) return;
  finished = true;
  clearTimeout(watchdog);
  try {
    await shutdown(apiPort);
    if (outClaimed) {
      result['ffmpegCommands'] = await extractFfmpegCommands();
      Object.assign(result, { ok: exitCode === 0, exitCode, durationSec: Math.round((Date.now() - t0) / 100) / 10, shots, notes, pageErrors, steps });
      await writeFile(join(outDir, 'result.json'), `${JSON.stringify(result, null, 1)}\n`);
    }
  } finally {
    await rm(lockFile, { force: true });
  }
  console.log(`${exitCode === 0 ? 'PASS' : 'FAIL'} ${scenarioName}${outClaimed ? ` -> ${outDir}/result.json` : ' (no report written)'}`);
  process.exit(exitCode);
}

try {
  // ---------- preflight ----------
  if (!await exists(scenarioPath)) throw Object.assign(new Error(`no scenario at ${scenarioPath}`), { infra: true });
  if (!await exists(join(appDir, 'package.json'))) throw Object.assign(new Error(`${appDir} is not a LosslessCut checkout`), { infra: true });
  if (!await exists(join(appDir, 'ffmpeg/darwin-arm64/ffmpeg'))) throw Object.assign(new Error(`${appDir}/ffmpeg/darwin-arm64/ffmpeg is missing (the app runs ffmpeg relative to its folder)`), { infra: true });
  const stale = await stillRunning();
  if (stale.length) throw Object.assign(new Error(`app processes from an earlier run with this --out are still running: ${stale.join(' ')}`), { infra: true });
  // only ever wipe an --out dir this rig made (or an empty one)
  if (await exists(outDir)) {
    const entries = await readdir(outDir);
    if (entries.length > 0 && !entries.includes('.llc-e2e-out')) throw Object.assign(new Error(`--out ${outDir} exists and is not an earlier run's output dir; pick a new or empty dir`), { infra: true });
    await rm(outDir, { recursive: true, force: true });
  }
  await mkdir(shotsDir, { recursive: true });
  await writeFile(join(outDir, '.llc-e2e-out'), '');
  outClaimed = true;
  await mkdir(exportsDir, { recursive: true });
  await mkdir(join(profileDir, 'config'), { recursive: true });
  try {
    const { stdout } = await execFileP('git', ['-C', appDir, 'log', '-1', '--format=%h %s']);
    const { stdout: br } = await execFileP('git', ['-C', appDir, 'rev-parse', '--abbrev-ref', 'HEAD']);
    const { stdout: st } = await execFileP('git', ['-C', appDir, 'status', '--porcelain']);
    result['git'] = { branch: br.trim(), head: stdout.trim(), dirty: st.trim().length > 0 };
  } catch { /* not a git checkout */ }

  const scenario = (await import(pathToFileURL(scenarioPath).href) as { default: Scenario }).default;
  result['description'] = scenario.description;
  log('scenario', scenarioName, '-', scenario.description);

  // ---------- build ----------
  if (!a['no-build']) {
    const vite = join(appDir, 'node_modules/.bin/electron-vite');
    if (!await exists(vite)) throw Object.assign(new Error(`${vite} missing: run yarn install in the worktree`), { infra: true });
    log('building renderer/main (electron-vite build)');
    try {
      const { stdout, stderr } = await execFileP(vite, ['build'], { cwd: appDir, maxBuffer: 1 << 26 });
      await writeFile(join(outDir, 'build.log'), stdout + stderr);
    } catch (err) {
      const e = err as { stdout?: string, stderr?: string };
      await writeFile(join(outDir, 'build.log'), `${e.stdout ?? ''}${e.stderr ?? ''}`);
      throw Object.assign(new Error(`build failed, see ${join(outDir, 'build.log')}`), { infra: true });
    }
  } else if (!await exists(join(appDir, 'out/renderer/index.html'))) {
    throw Object.assign(new Error('--no-build given but out/renderer/index.html is missing'), { infra: true });
  }

  // ---------- launch ----------
  const electronCandidates = [a.electron, join(appDir, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), 'lossless-cut/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'].filter(Boolean) as string[];
  let electron: string | undefined;
  for (const c of electronCandidates) if (await exists(c)) { electron = resolve(c); break; } // absolute: the app is spawned with cwd = worktree
  if (!electron) throw Object.assign(new Error(`no Electron binary found (tried ${electronCandidates.join(', ')})`), { infra: true });
  const wantVersion = JSON.parse(await readFile(join(appDir, 'node_modules/electron/package.json'), 'utf8').catch(() => '{}')) as { version?: string };
  const haveVersion = (await readFile(join(electron, '../../../../version'), 'utf8').catch(() => '?')).trim();
  result['electron'] = { path: electron, version: haveVersion, worktreeWants: wantVersion.version };
  if (wantVersion.version && haveVersion !== '?' && wantVersion.version !== haveVersion) log(`WARNING: Electron ${haveVersion} but the worktree's package wants ${wantVersion.version}`);

  apiPort = await freePort();
  const cdpPort = await freePort();
  const config = {
    allowMultipleInstances: true, // never hand over to (or take over) the user's own LosslessCut
    autoSaveProjectFile: false, // no .llc files next to the fixtures
    enableCustomOutDir: true, recentCustomOutDirs: [exportsDir], // outputs go to <out>/exports, never next to the fixtures
    hideOsNotifications: 'all', enableUpdateCheck: false, storeWindowBounds: false,
    ...scenario.config,
  };
  await writeFile(join(profileDir, 'config/config.json'), JSON.stringify(config, null, 1));
  const logFh = await fsOpen(appLog, 'a');
  // the app path must come first (process.defaultApp skips 2 args); cwd = worktree because the app finds ffmpeg/ and locales/ relative to it
  const args = [appDir, `--remote-debugging-port=${cdpPort}`, '--config-dir', join(profileDir, 'config'), `--user-data-dir=${join(profileDir, 'user-data')}`, '--disable-networking', '--http-api', String(apiPort)];
  log('launching', electron, args.join(' '));
  app = spawn(electron, args, { cwd: appDir, stdio: ['ignore', logFh.fd, logFh.fd], env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' } });
  app.once('exit', (code, sig) => { log(`app exited (code ${code}, signal ${sig})`); void logFh.close(); });

  let page: Page | undefined;
  for (let i = 0; i < 60 && !page; i += 1) {
    if (app.exitCode != null) throw Object.assign(new Error(`app exited during startup, see ${appLog}`), { infra: true });
    try {
      browser ??= await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`, { timeout: 2000 });
      page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('index.html') || p.url().startsWith('http://localhost:3001'));
    } catch { /* not up yet */ }
    if (!page) await sleep(500);
  }
  if (!page) throw Object.assign(new Error(`could not connect to the app over CDP (port ${cdpPort}), see ${appLog}`), { infra: true });
  await page.waitForLoadState('load');
  for (let i = 0; ; i += 1) {
    if (await fetch(`http://127.0.0.1:${apiPort}/`, { signal: AbortSignal.timeout(1000) }).then(() => true, () => false)) break;
    if (i > 40) throw Object.assign(new Error(`HTTP API did not come up on ${apiPort}`), { infra: true });
    await sleep(500);
  }
  // Fixed viewport, so screenshots and click coordinates don't depend on the display; hide the window so it doesn't sit on the user's screen
  const [vw, vh] = (a.viewport ?? (scenario.viewport ? `${scenario.viewport.width}x${scenario.viewport.height}` : '1280x800')).split('x').map(Number);
  await page.setViewportSize({ width: vw!, height: vh! });
  result['viewport'] = { width: vw, height: vh };
  await page.evaluate((visible) => {
    const remote = (window as unknown as { require: (m: string) => { getCurrentWebContents: () => { setBackgroundThrottling: (b: boolean) => void }, app: { hide: () => void } } }).require('@electron/remote');
    remote.getCurrentWebContents().setBackgroundThrottling(false);
    if (!visible) remote.app.hide();
  }, Boolean(a.visible)).catch((err: Error) => log('could not hide the window / disable throttling:', err.message));
  page.on('console', (m) => { void appendFile(join(outDir, 'console.log'), `${m.type()}: ${m.text()}\n`); });
  page.on('pageerror', (e) => { pageErrors.push(e.message); log('PAGE ERROR', e.message); });
  page.on('crash', () => { log('RENDERER CRASHED'); pageErrors.push('renderer crashed'); });
  await sleep(1500); // first render settles
  log('app ready', { apiPort, cdpPort });

  // ---------- scenario context ----------
  const p = page;
  const post = async (path: string, body?: unknown, timeoutMs = 180_000) => {
    const r = await fetch(`http://127.0.0.1:${apiPort}/api/${path}`, {
      method: 'POST',
      ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) throw new Error(`${path} failed: ${r.status} ${await r.text()}`);
  };
  const setFiles = async (set: string) => (await readdir(join(fixturesDir, set))).filter((f) => !f.startsWith('.')).sort().map((f) => join(fixturesDir, set, f));
  let shotN = 0;
  const seenOutputs = new Set<string>();
  const visibleText = (text: string | RegExp) => p.getByText(text).filter({ visible: true }).first();
  const ctx: ScenarioContext = {
    page: p,
    action: async (name, args) => { log('action', name, args ?? ''); await post(`action/${name}`, args); },
    actionNoWait: async (name, args) => {
      log('action (no wait)', name, args ?? '');
      const done = post(`action/${name}`, args, 3_600_000);
      done.catch(() => undefined);
      return done;
    },
    open: async (...paths) => { log('open', paths.length, 'file(s)'); await post('action/openFiles', paths); },
    openSet: async (set) => { const files = await setFiles(set); log('open set', set, files.length, 'files'); await post('action/openFiles', files); return files; },
    setFiles,
    shot: async (name) => {
      shotN += 1;
      const path = join(shotsDir, `${String(shotN).padStart(2, '0')}-${name}.png`);
      await p.screenshot({ path, scale: 'css', timeout: 30_000 });
      shots.push(path);
      log('shot', path);
      return path;
    },
    click: async (x, y) => { log('click', x, y); await p.mouse.click(x, y); },
    clickButton: async (name) => { log('click button', String(name)); await p.getByRole('button', { name }).filter({ visible: true }).first().click({ timeout: 15_000 }); },
    clickText: async (text) => { log('click text', String(text)); await visibleText(text).click({ timeout: 15_000 }); },
    key: async (k) => { log('key', k); await p.keyboard.press(k); },
    type: async (t) => { log('type', t); await p.keyboard.type(t); },
    waitText: async (text, timeoutMs = 30_000) => { log('wait for text', String(text)); await visibleText(text).waitFor({ state: 'visible', timeout: timeoutMs }); },
    waitTextGone: async (text, timeoutMs = 30_000) => {
      log('wait for text to go', String(text));
      const until = Date.now() + timeoutMs;
      while (await p.getByText(text).filter({ visible: true }).count() > 0) {
        if (Date.now() > until) throw new Error(`text still visible after ${timeoutMs} ms: ${String(text)}`);
        await sleep(250);
      }
    },
    hasText: async (text) => (await p.getByText(text).filter({ visible: true }).count()) > 0,
    dialogText: async () => p.evaluate(() => {
      const els = [...document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"], .swal2-popup')].filter((e) => e.offsetParent != null || getComputedStyle(e).position === 'fixed');
      return els.length ? els[els.length - 1]!.innerText : '';
    }),
    waitForOutput: async ({ ext, timeoutMs = 300_000 } = {}) => {
      // LosslessCut sets the output's mtime to the source's (treatOutputFileModifiedTimeAsStart), so look for new names, not new mtimes
      log('wait for output in', exportsDir);
      const until = Date.now() + timeoutMs;
      for (;;) {
        const fresh = (await readdir(exportsDir)).filter((f) => !seenOutputs.has(f) && !f.startsWith('.') && (!ext || extname(f) === ext));
        if (fresh.length) {
          const path = join(exportsDir, fresh.sort()[0]!);
          const size1 = (await stat(path)).size;
          await sleep(1000);
          const size2 = (await stat(path)).size;
          if (size1 === size2 && size2 > 0) { seenOutputs.add(basename(path)); log('output', path); return path; }
        }
        if (Date.now() > until) throw new Error(`no new output file in ${exportsDir} after ${timeoutMs} ms`);
        await sleep(500);
      }
    },
    verify: async (name, opts) => {
      log('verify', name);
      const rep = await verifyMerge({ contactSheet: join(outDir, `${name}-contact.png`), ...opts });
      await writeFile(join(outDir, `${name}.verify.json`), `${JSON.stringify(rep, null, 1)}\n`);
      for (const c of rep.checks) log(`  ${c.ok ? 'ok   ' : c.allowedToFail ? 'xfail' : 'FAIL '} ${c.name}: ${c.detail}`);
      return rep;
    },
    wait: async (ms) => sleep(ms),
    note: (k, v) => { notes[k] = v; },
    log,
    assert: (cond, msg) => { if (!cond) throw new Error(`assertion failed: ${msg}`); log('assert ok:', msg); },
    fixturesDir, outDir, exportsDir, appDir,
  };

  try {
    await scenario.run(ctx);
  } catch (err) {
    exitCode = 1;
    result['error'] = (err as Error).message;
    log('SCENARIO FAILED:', (err as Error).message);
    await ctx.shot('failure').catch(() => undefined);
    notes['dialogTextAtFailure'] = await ctx.dialogText().catch(() => '');
  }
} catch (err) {
  const e = err as Error & { infra?: boolean };
  exitCode = e.infra ? 2 : 1;
  result['error'] = e.message;
  log(e.infra ? 'RIG ERROR:' : 'ERROR:', e.message);
}
await finish();
