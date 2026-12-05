// Chromium <video> element check (Electron, offscreen rendering, window never shown). Run under quiet-space.
// usage: Electron main.cjs JOBS.json OUT.json
// JOBS.json: [{id, cut, src, tN, times:[...]}]  For each job, in both files: load, wait loadeddata, draw the
// frame at currentTime 0 (cut) / tN (src) to a canvas; seek to each t (cut) / tN+t (src) and draw; play() from
// the start and record the first presented frame (requestVideoFrameCallback mediaTime + pixels). Pixels are
// hashed (md5 of RGBA) plus a 16x16 luma thumbnail so near-misses can be identified.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const [jobsPath, outPath] = process.argv.slice(-2);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, width: 400, height: 300,
    webPreferences: { offscreen: true, backgroundThrottling: false, nodeIntegration: true, contextIsolation: false, webSecurity: false } });
  ipcMain.on('done', (_e, r) => { fs.writeFileSync(outPath, JSON.stringify(r, null, 1)); app.exit(0); });
  w.webContents.on('render-process-gone', (_e, d) => { fs.writeFileSync(outPath, JSON.stringify({ error: 'renderer gone ' + d.reason })); app.exit(3); });
  w.loadFile(__dirname + '/playstart.html', { query: { jobs: jobsPath } });
  setTimeout(() => { fs.writeFileSync(outPath, '{"error":"timeout"}'); app.exit(1); }, 600000);
});
