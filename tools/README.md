# LosslessCut end-to-end rig

End-to-end checks of a LosslessCut build in the real app, on macOS, run from a shell: it builds a checkout, launches the app with a throwaway profile, drives it through a scenario and checks what it exported. It lives outside the LosslessCut repository so feature branches stay clean for upstream pull requests. Paths below are relative to the root of this repository; a LosslessCut checkout is expected at `lossless-cut/` there, and other worktrees beside it.

| File | What it does |
|---|---|
| `make-fixtures.ts` | Generates the shared fixture set at `../fixtures/` with the bundled ffmpeg, plus `MANIFEST.json` |
| `run-scenario.ts` | Builds a worktree, launches its app with a throwaway profile, runs a scenario, saves screenshots/logs, exits non-zero on failure |
| `verify-merge.ts` | Checks a merged file against its ordered inputs (also used by scenarios as `ctx.verify`) |
| `scenarios/*.ts` | One scenario per file (files starting with `_` are helpers) |
| `lib/` | `ff.ts` (ffmpeg/ffprobe), `code.ts` (burned-in clip ID), `verify.ts`, `scenario.ts` (the scenario API types) |
| `series/` | Series ordering (merge-loop-cut branch): `make-series-fixtures.py` builds `../fixtures-series/<folder>/pNNN.mp4` (clips cut from mandelbrot zoom/pan, gradients and life sources; name order = answer key), `series-score.ts <folder> [--src <worktree>] [--seed N]` runs loop detection + `orderSeries` and prints only numbers and 1-based indices (safe for private folders) |

Type-check after editing: `lossless-cut/node_modules/.bin/tsc -p tools` (Node runs the `.ts` files by stripping types, without checking them).

Needs: Node 26 (runs `.ts` directly), `npm install` in `tools/` (`playwright-core` only, no browser download), ImageMagick `magick` (labels, fixtures only), the bundled ffmpeg at `lossless-cut/ffmpeg/darwin-arm64` (override with `LLC_FF_DIR`).

The scripts in `minimal-reencode-spike/` (`spike2.ts`, `chromium-scenario.ts`, `app-runs.sh`, `runall.sh`) default to `/tmp/bobcut-scratch` for their inputs and outputs. `runall.sh` calls a `driver.mjs` in `/tmp/bobcut-scratch/spike/` that is not in the package; it corresponds to `reencode-spike/driver.ts`, which takes the same arguments and prints the `convert wall` line that `runall.sh` filters for.

## Run a scenario against a branch

```bash
node tools/run-scenario.ts \
  --app-dir merge-reencode \
  --scenario merge-mixed \
  --out /tmp/run-merge-mixed
```

- **Keeping the window out of the way (optional).** The app's window shows for about a second before the rig hides it. The runs behind the findings wrapped the command in a small macOS helper, `quiet-space -- node tools/run-scenario.ts ...`, which puts test windows on a throwaway desktop. It is not included and not needed: without it, run the command directly (the scripts in `series/` and `minimal-reencode-spike/` use it only when it is on your PATH). Stop a run with plain `kill`, never `kill -9`.
- Exit code `0` passed, `1` scenario failed, `2` the rig couldn't run (build failed, app didn't start, another run holds the lock).
- Read `<out>/result.json` first: `ok`, `error`, `notes` (what the scenario recorded), `steps` (timed log), `shots`, `pageErrors`, `processesLeft` (must be `[]`), `git` (branch/HEAD/dirty of the worktree).
- `<out>/shots/NN-name.png` screenshots (CSS px, default 1280x800), `<out>/<name>.verify.json` + `<out>/<name>-contact.png` (one frame per second of the merged output, 10 per row: you can see which clip plays where), `<out>/ffmpeg-commands.txt` (every ffmpeg command the app ran), `<out>/app.log` (main + renderer log), `<out>/console.log` (renderer console), `<out>/exports/` (what the app wrote).
- Options: `--no-build` (reuse the worktree's `out/`; by default it runs `electron-vite build`, ~5 s), `--visible` (don't hide the window), `--viewport 1600x1000`, `--timeout 600` (s), `--electron <binary>`.
- One app at a time: a lock file (`tools/.runner.lock`) makes a second run exit 2 while one is active. To wait for it and retry: `for i in $(seq 100); do [ -f tools/.runner.lock ] || break; sleep 3; done`.
- After every run the rig quits the app, then kills anything left whose command line carries the run's profile path, and records what it found in `processesLeft`. Check yourself with `pgrep -fl '[l]lc-e2e-profile'`.

Scenarios that exist (baselines run on master, see below): `merge-matching`, `merge-mixed`, `merge-big`, `batch-list` (`FIXTURE_SET=mixed` etc. to open another set).

### How the app is launched (and why)

- **Built, not dev.** `electron-vite build` then `Electron <worktree>`: same code path as `yarn start`, no Vite dev server, reliable headless. Electron comes from the worktree's `node_modules/electron/dist` if present, else the main checkout's (the worktrees don't have the Electron binary; version is checked and recorded).
- **cwd = the worktree**, because the app finds `ffmpeg/darwin-arm64/ffmpeg` and `locales/` relative to it. The app also appends to `<worktree>/app.log` (gitignored); the rig's own copy of the log is `<out>/app.log`.
- **Isolated profile**: fresh `--config-dir` and `--user-data-dir` under `<out>/llc-e2e-profile/`, with `allowMultipleInstances` (never hands over to or from the user's own LosslessCut), `autoSaveProjectFile: false` (no `.llc` next to fixtures), custom output dir = `<out>/exports` (nothing is ever written into `fixtures/`), OS notifications off, update check off, `--disable-networking`. A scenario's `config` is merged on top.
- **Driven over Chrome DevTools Protocol** (`--remote-debugging-port`, Playwright `connectOverCDP`) plus the app's HTTP API (`--http-api`, docs/api.md) for keyboard actions. Playwright's `_electron.launch` was tried first: it puts its own flags before the app path, so the app treated the worktree folder as a file to open and the renderer crashed.
- **Off screen**: the window opens (it takes focus for about a second), then the rig hides the app (`app.hide()`) and turns off background throttling. Screenshots, clicks and typing go through CDP, so they work while hidden and never touch the real mouse/keyboard. No screen-recording or accessibility permission is needed. `--visible` keeps it on screen.

## Fixtures (`fixtures/`)

`node tools/make-fixtures.ts` (about 20 s, keeps existing files; `--force` regenerates, `--only loops,images` limits). 18 MB total. Byte-identical on re-run except the HEVC (VideoToolbox) clips in `mixed/` (params identical, bytes not).

| Set | Files | What |
|---|---|---|
| `matching/` | `m01..m40.mp4` | 320x180 H.264 High 30 fps, AAC 48 kHz stereo, 2.0-3.0 s each (lengths vary so neighbours differ), 1 s GOP. Lossless merge must work. |
| `mixed/` | `x01..x40.mp4` | x01 = the matching params (it's the merge reference). Others: H.264 (libx264) and HEVC (`hevc_videotoolbox`, every 3rd), 320x180/256x144/426x240 landscape and 180x320/360x640 portrait, 24/25/30 fps, no audio (x07, x14, x21, x28, x35), mono 44.1 kHz (x03, x08, x13, x18, x23, x33, x38), **x10** stored 320x180 with a 90° display-rotation flag, **x20** variable frame rate (30 fps for 1 s, then 10 fps). |
| `loops/` | `l1..l8-*.mp4` | 180x320 30 fps, built with [loopcut](https://github.com/speckofthecosmos/loopcut)'s recipes: 3 s loop x2, 2 s x3, 4 s x2, 3 s x3, saved mid-loop, saved at start (+1 black frame), no loop, trailing 1 s black. `MANIFEST.json` has each clip's `expectedRanges` (loopcut's convention: frame ranges to keep, in play order) and loopcut's own answer (`loopcut`); all 8 agree. |
| `images/` | `i1..i5` | JPEG and PNG stills: 640x360, 360x640, 480x270, 270x480, 400x400. |
| `big/` | `b001..b300.mp4` | 300 clips, 160x90 H.264 30 fps, 2 s, AAC mono. |

Every frame shows a **label** top-left (`M07`, `X10`, `L5`, `I2`, `B123`) and a **code** in the centre: a 4x4 black/white grid in a grey frame holding the clip's ID (10 bits + check bits; IDs: matching 1-40, mixed 101-140, loops 201-208, big 301-600, images 901-905). `lib/code.ts` reads it back from any frame, surviving re-encoding, scaling, letterbox/pillarbox padding, crop-to-fill and rotation (it tries all 4). Clips in matching/mixed/big also carry a **sync marker**: one all-white frame at 0.5 s (frame `round(0.5*fps)`) and a 60 ms 1 kHz beep starting at the same instant, over a quiet tone unique to the clip. Loops have neither (plain 440 Hz tone), so they don't disturb loop detection.

`MANIFEST.json`: per file the intended params (`expected`), what ffprobe actually reports (`probed`), the sync marker times, loop ground truth, and `codeReadBack` (the code read from the generated file; the generator fails if any doesn't match).

## Verify a merged file

```bash
node tools/verify-merge.ts --output merged.mp4 --set matching [--json report.json] [--contact-sheet sheet.png]
node tools/verify-merge.ts --output merged.mp4 --inputs a.mp4 b.mp4 c.jpg --image-duration 3
```

Checks (each pass/fail with numbers in the detail):

| Check | How |
|---|---|
| `decode` | `ffmpeg -v error -i out -f null -` prints nothing |
| `duration` | output vs sum of input durations (images count `--image-duration`; `--expect-duration` overrides, e.g. after dropping loops); tolerance 0.1 s + 0.05 s per input |
| `streams` | one video stream, one audio stream if any input had audio, video and audio durations within 0.25 s; the detail lists every output stream's params |
| `order` | decodes the output at 4 fps, reads the code in every sampled frame, collapses runs, compares the sequence with the inputs' IDs (from MANIFEST or read from each input) |
| `timestamps` | per-frame pts from `showinfo`: none going backwards, no gap over 3.5 frame durations |
| `av-sync` | finds every white flash (video) and beep (audio) in the output, pairs them (by order when every clip has audio, else by a time window), reports each offset; fails over 45 ms (`--sync-tolerance`) or when fewer pairs than inputs with audio. Audio is placed by its packet timestamps (`aresample=async`), i.e. what the file's timing says |
| `av-sync-samples` | the same, but with every decoded audio sample laid end to end, i.e. what a player that plays all samples back-to-back outputs. Differs from `av-sync` only when audio packets overlap or leave gaps |
| `audio-pts` | counts audio packets that start less than 1 ms after the previous one (packets crammed in at a join); the cause when `av-sync-samples` drifts but `av-sync` doesn't |

`--allow-fail name,...` reports a check as `xfail` instead of failing. Library use: `import { verifyMerge } from './lib/verify.ts'`.

## Known baseline results (master 8f95118f, 2026-11-22)

- **merge-matching passes** (decode, duration, streams, order, timestamps, and `av-sync` by timestamps: worst 9 ms). But each of the 39 joins carries one extra audio packet whose timestamp is within 1 ms of the previous packet (consistent with each later clip's AAC priming packet not being trimmed). Placed by timestamps the audio stays in sync; played back-to-back every sample, it ends up **about 30 ms later per join: 56 ms at clip 3, 1192 ms at clip 40** (`av-sync-samples`, `audio-pts` fail; the scenario records them in `notes` instead of failing). A plain `ffmpeg -f concat -c copy` of the same files measures the same; a concat-filter re-encode measures 0 ms both ways, so it comes from the stream-copy merge, not the fixtures or the meter. Whether a given player (QuickTime, Photos, a phone) plays those extra samples, and so whether the drift is audible, the rig can't tell: worth one listen on the 40-clip output by a person.
- **merge-big** (300 clips, 600 s) passes the same checks in about 20 s; `av-sync-samples` reaches 7973 ms by the last clip.
- **merge-mixed**: the dialog flags 36 of the 39 non-reference files and shows the mismatch alert. Not flagged: x40 (really identical params), and **x10 (90° rotation flag) and x20 (variable frame rate)**: the check compares neither rotation nor frame-rate variability. Lossless merge then reports "Files merged with a warning" (output size differs from inputs by more than 5%) and writes a broken file: decode errors, 20 of 40 clips identifiable (HEVC clips missing, resized clips garbled, portrait clips squeezed into 320x180, rotation lost; see the contact sheet), a 5.5 s video timestamp gap, beeps from only a few clips and up to 1.5 s out of sync. That is the bar the re-encode branch must beat: every check passing on `mixed/`.
- **Bug seen on master**: in the "Mismatches detected" details table the Expected and Actual columns are swapped (x02 shows Expected 256 / Actual 320, but the reference x01 is 320 wide). In `ConcatDialog.tsx` the problem is stored as `values: [val, referenceVal]` and rendered as Expected = `values[0]`. Relevant to `merge-reencode`, which extracts this check.

## Add a scenario for a new feature

Copy a scenario, e.g. `scenarios/merge-mixed.ts`, to `scenarios/<feature>.ts` and run it with `--scenario <feature>` (or pass a path to a `.ts` anywhere). The API (`lib/scenario.ts` has the full list with comments):

- **Actions**: `action(name, args?)` runs any keyboard action through the HTTP API and waits for it (names: Keyboard shortcuts dialog, or `mainActions` in `src/renderer/src/App.tsx`; e.g. `concatBatch`, `batchOpenSelectedFile`, `export`, `goToTimecodeDirect` with `{ time: '00:00:03' }`, `detectBlackScenes`). Actions that open a dialog may only resolve when it closes: use `actionNoWait`.
- **Files**: `open(...paths)`, `openSet('mixed')` (returns the sorted paths), `setFiles(set)`.
- **Clicking and reading the UI** (preferred over coordinates): `clickButton('Merge files')` (accessible name), `clickText('Options')`, `waitText(text|regex, ms)`, `waitTextGone`, `hasText`, `dialogText()` (innerText of the topmost dialog). For anything else use `page` directly, it's a Playwright Page: `page.getByRole('button', { name: 'Mismatches detected' }).count()`, `page.getByRole('checkbox', { name: 'Check compatibility' }).click()`, `page.locator('...')`, `page.evaluate(() => ...)` (the renderer has Node integration and `@electron/remote`).
- **Coordinates** when there's no text or role to target: `click(x, y)` in CSS px of the viewport. Find them by taking a `shot` and reading the pixel position off the PNG (1 screenshot px = 1 CSS px). The rig never needed them for the merge dialog.
- **Keys/text**: `key('Escape')`, `key('Meta+a')`, `type('hello')` (go to the page's focused element; no OS focus needed).
- **Evidence**: `shot(name)`, `note(key, value)` (into `result.json`), `log(...)`, `assert(cond, msg)` (fails the run).
- **Outputs**: `waitForOutput({ ext: '.mp4' })` returns the next new file in the exports dir (the app copies the source's mtime onto outputs, so it looks for new names, not times). `verify(name, { output, inputs, allowFail?, imageDuration?, expectDuration? })` runs the verifier and saves the report and contact sheet.
- `config: { simpleMode: false, ... }` on the scenario sets app settings (keys in `src/main/configStore.ts`); `viewport: { width, height }` changes the window size.

How things were found: element names come from the source (`t('Merge files')` etc. in `src/renderer/src/components/*.tsx`) and from `dialogText()`/screenshots of a first run; most buttons have accessible names (icon-only buttons often have a `title`, which Playwright uses as the name).

## What the rig can and can't check

Can:
- Drive the real built app headlessly-ish (hidden window), click inside Radix dialogs and nested dialogs reliably by role/text, press keys, read dialog and page text, count elements, run any keyboard action, take screenshots that don't depend on the display.
- Check merged media objectively: clean decode, duration, stream params, clip order (from the burned-in codes, so it works after re-encode, scaling, padding, rotation), timestamp gaps, A/V sync at every join (two ways), crammed audio packets, and a contact sheet to look over.
- Capture every ffmpeg command the app ran and the renderer's console and page errors.

Can't / limits:
- **Native OS dialogs** (file pickers, `dialog.showMessageBox`, "Show in Finder") are outside the page; CDP can't see or click them. Open files through `open`/`openSet` instead of the file picker. The app's in-page dialogs (Radix, SweetAlert) are fine.
- **Video playback** is not verified: screenshots of the player show whatever frame Chromium painted; there's no check that playback is smooth or audible. Media checks are on output files only.
- **Native menus** (the macOS menu bar) can't be clicked; use the equivalent keyboard action.
- The window takes focus for about a second at launch before it's hidden. Drag-and-drop from Finder isn't simulated.
- Only macOS arm64 with the bundled ffmpeg; one app at a time.
- `order` reads codes at 4 fps, so a clip shorter than ~0.5 s in the output may be missed; the code doesn't survive non-uniform stretching or a crop that cuts into the centre of the frame.
- Which A/V measure matches what people hear depends on the player; the rig reports both and can't play the file through a real player.
- `av-sync` needs the clip's flash frame and beep to survive; a feature that trims the first 0.5 s of a clip removes its marker (the check then reports fewer pairs).
- The ffmpeg command log shows arguments but not stdin (the concat list LosslessCut pipes in).
- `dialogText()` returns the last open dialog in DOM order; with stacked dialogs that is normally the top one.
