const { app, BrowserWindow, Menu, shell, ipcMain, dialog, protocol } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');

// Electron derives userData from the app name, and a non-ASCII name (「Aurora 极光图像」)
// gets mangled into mojibake by the Windows path conversion. Pin an ASCII folder instead;
// this also keeps window-state.json and logs/ in one predictable place.
const USER_DATA = path.join(app.getPath('appData'), 'AuroraImageStudio');
try { app.setPath('userData', USER_DATA); } catch (e) { /* keep default if it fails */ }

const STATE_FILE = () => path.join(app.getPath('userData'), 'window-state.json');
const LOG_DIR = () => path.join(app.getPath('userData'), 'logs');

function logLine(tag, msg) {
  try {
    const dir = LOG_DIR();
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date();
    const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    fs.appendFileSync(path.join(dir, 'aurora-' + day + '.log'),
      '[' + d.toISOString() + '] ' + tag + ' ' + msg + '\n');
  } catch (e) { /* never let logging crash the app */ }
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
  '.onnx': 'application/octet-stream', '.wasm': 'application/wasm', '.woff2': 'font/woff2'
};

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
}]);

app.setAppUserModelId('com.arcdream.aurora');
app.commandLine.appendSwitch('enable-features', 'CanvasOopRasterization');

let mainWin = null;
let splash = null;

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')); } catch (e) { return null; }
}
function saveState(win) {
  try {
    if (!win || win.isDestroyed() || win.isMinimized()) return;
    const b = win.getBounds();
    fs.writeFileSync(STATE_FILE(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch (e) { /* ignore */ }
}

function createSplash() {
  splash = new BrowserWindow({
    width: 460, height: 300, frame: false, transparent: true, resizable: false,
    show: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  splash.loadFile(path.join(__dirname, 'splash.html'));
  splash.once('ready-to-show', () => splash && splash.show());
}

function createWindow() {
  const st = readState() || {};
  const win = new BrowserWindow({
    width: st.width || 1520,
    height: st.height || 960,
    x: st.x, y: st.y,
    minWidth: 1120, minHeight: 720,
    show: false,
    backgroundColor: '#0d0f14',
    title: 'Aurora 极光图像',
    icon: path.join(ROOT, 'assets', 'icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0d0f14', symbolColor: '#cfd6e6', height: 38 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      additionalArguments: ['--aurora-version=' + app.getVersion()]
    }
  });

  win.loadURL('app://aurora/index.html');
  if (st.maximized) win.maximize();

  win.once('ready-to-show', () => {
    setTimeout(() => {
      if (splash && !splash.isDestroyed()) { splash.close(); splash = null; }
      win.show();
      win.focus();
    }, 520);
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  // ---- diagnostics: everything worth debugging lands in userData/logs ----
  win.webContents.on('console-message', (e, level, message, line, source) => {
    if (level >= 2) logLine('[console:' + level + ']', (source || '') + ':' + line + ' ' + message);
  });
  win.webContents.on('preload-error', (e, file, err) => logLine('[preload-error]', file + ' ' + (err && err.stack)));
  win.webContents.on('render-process-gone', (e, details) => logLine('[render-gone]', JSON.stringify(details)));
  win.webContents.on('unresponsive', () => logLine('[unresponsive]', 'renderer stopped responding'));
  win.webContents.on('responsive', () => logLine('[responsive]', 'renderer recovered'));
  win.webContents.on('did-fail-load', (e, code, desc, url) => logLine('[load-fail]', code + ' ' + desc + ' ' + url));

  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const k = String(input.key || '').toLowerCase();
    if (input.key === 'F5' || (input.control && !input.shift && k === 'r')) {
      win.webContents.reload();
      e.preventDefault();
    } else if (input.control && input.shift && k === 'i') {
      win.webContents.toggleDevTools();
      e.preventDefault();
    }
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!/^app:\/\//i.test(url)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });

  win.on('close', () => saveState(win));
  win.on('closed', () => { mainWin = null; });

  if (process.env.AURORA_DEV) win.webContents.openDevTools({ mode: 'detach' });
  mainWin = win;
  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    logLine('[boot]', 'version=' + app.getVersion() + ' electron=' + process.versions.electron + ' log=' + LOG_DIR());
    protocol.handle('app', async (req) => {
      try {
        const u = new URL(req.url);
        let p = decodeURIComponent(u.pathname || '/');
        if (p === '/' || p === '') p = '/index.html';
        const file = path.normalize(path.join(ROOT, p));
        if (!file.startsWith(ROOT)) return new Response('forbidden', { status: 403 });
        const data = await fs.promises.readFile(file);
        return new Response(data, {
          status: 200,
          headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' }
        });
      } catch (e) {
        return new Response('not found', { status: 404 });
      }
    });
    createSplash();
    createWindow();

    ipcMain.handle('aurora:save-file', async (e, { name, dataURL }) => {
      const { canceled, filePath } = await dialog.showSaveDialog(mainWin, {
        title: '导出图片',
        defaultPath: path.join(app.getPath('pictures'), name || 'aurora.png')
      });
      if (canceled || !filePath) return { ok: false };
      const base64 = String(dataURL).replace(/^data:[^;]+;base64,/, '');
      fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
      return { ok: true, filePath };
    });

    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('child-process-gone', (e, details) => logLine('[child-gone]', JSON.stringify(details)));
  process.on('uncaughtException', (err) => logLine('[uncaught]', err && err.stack));
  process.on('unhandledRejection', (err) => logLine('[rejection]', err && (err.stack || String(err))));
}
