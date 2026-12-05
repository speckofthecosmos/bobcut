// Runs page.html in Electron and writes what it reports to results-<player>-<list>.json, then quits.
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
dialog.showErrorBox = (t, c) => console.error('ERRORBOX', t, c);
process.on('uncaughtException', (e) => { console.error(e); app.exit(3); });
const [player, list] = process.argv.slice(-2);
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 640, height: 480, show: true, webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } });
  win.webContents.on('console-message', (_e, _level, message) => {
    if (message.startsWith('RESULT ')) {
      fs.writeFileSync(path.join(__dirname, `results-${player}-${list}.json`), message.slice(7));
      app.quit();
    } else console.log(message);
  });
  win.loadFile(path.join(__dirname, 'page.html'), { query: { player, list } });
  setTimeout(() => { console.error('timeout'); app.exit(2); }, 240000);
});
