// Dev screenshot harness: electron scripts/shot.js <out.png> [js-to-run] [waitMs]
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const [out, code = '', wait = '3000'] = process.argv.slice(2).filter(a => !a.startsWith('--'));
app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: +(process.env.W || 1400), height: +(process.env.H || 900), show: false, webPreferences: { partition: 'persist:shot' } });
    const logs = [];
    win.webContents.on('console-message', (e, level, msg, line, src) => logs.push(`[${level}] ${msg} (${path.basename(src || '')}:${line})`));
    if (process.env.URL) await win.loadURL(process.env.URL); else await win.loadFile(path.join(__dirname, '..', 'index.html'), { search: 'dev' });
    await new Promise(r => setTimeout(r, 800));
    if (code) { try { await win.webContents.executeJavaScript(code); } catch (e) { logs.push('EXEC ERROR ' + e.message); } }
    await new Promise(r => setTimeout(r, +wait));
    const img = await win.webContents.capturePage();
    fs.writeFileSync(out, img.toPNG());
    console.log(logs.join('\n'));
    app.quit();
});
