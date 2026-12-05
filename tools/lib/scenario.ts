// Types shared by run-scenario.ts and the scenarios in tools/scenarios/.
import type { Page } from 'playwright-core';
import type { verifyMerge, VerifyOptions } from './verify.ts';

export interface ScenarioContext {
  /** The app's renderer (Playwright Page over CDP). Use it for anything the helpers don't cover: page.getByRole(...), page.locator(...), page.evaluate(...) */
  page: Page,
  /** Runs a keyboard action through the HTTP API (docs/api.md) and waits for it; names are in the app's Keyboard shortcuts dialog / src/renderer/src/App.tsx mainActions */
  action: (name: string, args?: unknown) => Promise<void>,
  /** Starts an action without waiting (for actions that open a dialog and only finish when it closes) */
  actionNoWait: (name: string, args?: unknown) => Promise<void>,
  /** Opens files (absolute paths) through the API; several files go to the batch list */
  open: (...paths: string[]) => Promise<void>,
  /** Opens every file of a fixture set (matching, mixed, loops, images, big) in name order and returns the paths */
  openSet: (set: string) => Promise<string[]>,
  /** Lists a fixture set's files in name order without opening them */
  setFiles: (set: string) => Promise<string[]>,
  /** Saves a screenshot of the viewport (CSS px, default 1280x800) as <out>/shots/NN-<name>.png and returns the path */
  shot: (name: string) => Promise<string>,
  /** Clicks at CSS pixel coordinates in the viewport (read them off a screenshot: 1 screenshot px = 1 CSS px) */
  click: (x: number, y: number) => Promise<void>,
  /** Clicks the first visible button whose accessible name matches */
  clickButton: (name: string | RegExp) => Promise<void>,
  /** Clicks the first visible element containing the text */
  clickText: (text: string | RegExp) => Promise<void>,
  /** Presses a key or chord in the page, e.g. 'Escape', 'Enter', 'Meta+a' */
  key: (key: string) => Promise<void>,
  /** Types text into the focused element */
  type: (text: string) => Promise<void>,
  /** Waits until the text is visible (default 30 s) */
  waitText: (text: string | RegExp, timeoutMs?: number) => Promise<void>,
  /** Waits until no element with the text is visible (default 30 s) */
  waitTextGone: (text: string | RegExp, timeoutMs?: number) => Promise<void>,
  /** Whether the text is visible right now */
  hasText: (text: string | RegExp) => Promise<boolean>,
  /** innerText of the topmost open dialog (Radix role=dialog/alertdialog or SweetAlert popup), or '' */
  dialogText: () => Promise<string>,
  /** Waits for a file in the exports dir (merges/exports are written there) that no earlier call returned, size-stable; returns its path */
  waitForOutput: (opts?: { ext?: string, timeoutMs?: number }) => Promise<string>,
  /** Runs the merge verifier (lib/verify.ts); saves <out>/<name>.verify.json and a contact sheet <out>/<name>-contact.png (1 frame/s, labels readable) */
  verify: (name: string, opts: VerifyOptions) => ReturnType<typeof verifyMerge>,
  wait: (ms: number) => Promise<void>,
  /** Records a value in result.json under notes */
  note: (key: string, value: unknown) => void,
  log: (...msg: unknown[]) => void,
  /** Throws (fails the scenario) when cond is false */
  assert: (cond: unknown, msg: string) => void,
  fixturesDir: string,
  outDir: string,
  exportsDir: string,
  appDir: string,
}

export interface Scenario {
  description: string,
  /** Settings merged into the fresh config.json (see src/main/configStore.ts), e.g. { simpleMode: false } */
  config?: Record<string, unknown>,
  /** Renderer viewport in CSS px (default 1280x800; --viewport overrides). Screenshots and click() coordinates use it */
  viewport?: { width: number, height: number },
  run: (ctx: ScenarioContext) => Promise<void>,
}
