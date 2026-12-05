// Chromium A/V sync probe (validator, v5 pass, 2026-11-22). Electron, offscreen window (never shown). Run under quiet-space.
// usage: Electron main.cjs JOBS.json OUT.json   JOBS: [{id, path, t0, rate, seconds}]
// Per job: a <video> element plays PATH from t0 for SECONDS; its audio goes through a MediaElementAudioSourceNode into an
// AudioWorklet that records channel 0 with each block's AudioContext frame, then into a gain of 0 (nothing is audible).
// Video: requestVideoFrameCallback (mediaTime, expectedDisplayTime). Clock map: AudioContext.getOutputTimestamp() pairs
// (contextTime -> performanceTime) sampled every 20 ms. Analysis is offline (chromium-av/analyse.py).
// Independent of the author's marker probe (v4-work/av/chromium): content matching of the recorded audio, any signal.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const [jobsPath, outPath] = process.argv.slice(-2);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, width: 400, height: 300,
    webPreferences: { offscreen: true, backgroundThrottling: false, nodeIntegration: true, contextIsolation: false, webSecurity: false } });
  ipcMain.on('done', (_e, r) => { fs.writeFileSync(outPath, JSON.stringify(r)); app.exit(0); });
  w.webContents.on('render-process-gone', (_e, d) => { fs.writeFileSync(outPath, JSON.stringify({ error: 'renderer gone ' + d.reason })); app.exit(3); });
  w.loadFile(__dirname + '/page.html', { query: { jobs: jobsPath } });
  setTimeout(() => { fs.writeFileSync(outPath, '{"error":"timeout"}'); app.exit(1); }, 900000);
});
