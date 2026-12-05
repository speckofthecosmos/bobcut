// Chromium decoder check (Electron, hidden window): decode the original and the cut raw H.264 with WebCodecs
// VideoDecoder and compare per-frame MD5 of the decoder's own output planes (VideoFrame.copyTo default: visible
// rect, native pixel format, tightly packed; no RGB conversion).
// Run through quiet-space. Errors are printed and exit, never shown as dialogs.
// usage: Electron main.cjs ORIG.h264 CUT.h264 N HIDDEN prefer-software|prefer-hardware
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
dialog.showErrorBox = (t, c) => { process.stdout.write(JSON.stringify({ error: t + ' ' + c }) + '\n'); };
process.on('uncaughtException', e => { process.stdout.write(JSON.stringify({ error: String(e) }) + '\n'); app.exit(2); });
const [orig, cut, N, hidden, accel] = process.argv.slice(-5);
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false } });
  ipcMain.on('done', (_e, r) => { process.stdout.write(JSON.stringify(r) + '\n'); app.exit(0); });
  w.webContents.on('render-process-gone', (_e, d) => { process.stdout.write(JSON.stringify({ error: 'renderer gone ' + d.reason }) + '\n'); app.exit(3); });
  w.webContents.on('console-message', (_e, _l, m) => { if (/Error/.test(m)) process.stdout.write(JSON.stringify({ console: m }) + '\n'); });
  w.loadFile(__dirname + '/page.html', { query: { orig, cut, N, hidden, accel } });
  setTimeout(() => { process.stdout.write('{"error":"timeout"}\n'); app.exit(1); }, 120000);
});
