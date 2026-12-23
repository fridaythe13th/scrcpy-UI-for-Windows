import { BrowserWindow, Menu, app, clipboard, ipcMain, protocol, screen, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Adb, DeviceTracker } from './adb.js';
import { MirrorSession } from './session.js';

const ORIGIN = 'app://bundle';
const RENDERER_DIR = path.join(__dirname, 'renderer');
const VENDOR_DIR = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'vendor');
// Always our own adb, whatever is installed on the PC. The variable is for tests only.
const ADB_FILE = process.env.ANDROID_MIRROR_ADB ?? path.join(VENDOR_DIR, 'adb', 'adb.exe');
const SERVER_JAR = path.join(VENDOR_DIR, 'scrcpy-server');
const DETAILS_INTERVAL = 60_000;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);

let win = null;
let adb = null;
let tracker = null;
let devices = [];
let adbError = null;
const details = new Map(); // serial -> { brand, android, battery }
const sessions = new Map(); // id (made by the renderer) -> MirrorSession

/* ---------- devices ---------- */

const state = () => ({
  adb: adb?.file ?? null,
  error: adbError,
  devices: devices.map((d) => ({ ...d, ...details.get(d.serial) })),
});
const publish = () => win?.webContents.send('devices', state());

async function loadDetails(serials) {
  await Promise.all(serials.map(async (serial) => {
    try {
      details.set(serial, await adb.details(serial));
    } catch { /* the device may just have left */ }
  }));
  publish();
}

const online = () => devices.filter((d) => d.state === 'device').map((d) => d.serial);

function startTracking() {
  tracker?.stop();
  tracker = null;
  devices = [];
  if (!fs.existsSync(ADB_FILE)) {
    adb = null;
    adbError = `Thiếu file ${ADB_FILE}. Hãy giải nén lại toàn bộ app`;
    publish();
    return;
  }
  adb = new Adb(ADB_FILE);
  adbError = null;
  tracker = new DeviceTracker(adb);
  tracker.on('devices', (list) => {
    adbError = null;
    const before = new Set(online());
    devices = list;
    publish();
    const fresh = online().filter((s) => !before.has(s));
    if (fresh.length) loadDetails(fresh);
  });
  tracker.on('lost', (why) => {
    adbError = why || 'Mất kết nối với adb, đang thử lại…';
    devices = [];
    publish();
  });
  tracker.start();
}

/* ---------- IPC ---------- */

// Not Pictures: Windows' Controlled Folder Access blocks unknown apps there.
const shotsDir = () => path.join(app.getPath('downloads'), 'Android Mirror');

/** Only our own pages (main window and popped-out windows) may talk to us. */
const trusted = (event) => event.senderFrame?.url.startsWith(`${ORIGIN}/`);
const handle = (channel, fn) =>
  ipcMain.handle(channel, (event, ...args) => {
    if (!trusted(event)) throw new Error('Untrusted sender');
    return fn(...args);
  });
const listen = (channel, fn) =>
  ipcMain.on(channel, (event, ...args) => {
    if (trusted(event)) fn(...args);
  });

const need = (id) => {
  const session = sessions.get(id);
  if (!session) throw new Error('Phiên đã kết thúc');
  return session;
};

/** Results instead of exceptions, so that the UI shows a clean message. */
const attempt = (fn) => async (...args) => {
  try {
    return { ok: true, value: await fn(...args) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
};

function registerIpc() {
  handle('state', state);
  handle('refresh', () => (adb ? loadDetails(online()) : startTracking()));

  handle('connect-wifi', attempt(async (address) => {
    if (!adb) throw new Error('Chưa có adb');
    if (!/^[\w[][\w.\-:\]]*$/.test(address)) throw new Error('Địa chỉ không hợp lệ');
    const target = /:\d+$/.test(address) ? address : `${address}:5555`;
    // adb exits with 0 even when it could not connect.
    const out = (await adb.run(['connect', target])).trim();
    if (!/^(already )?connected to/.test(out)) throw new Error(out);
    return target;
  }));
  handle('disconnect-wifi', attempt((serial) => adb.run(['disconnect', serial])));

  // Where a dragged tab was let go, and whether that is over one of our windows.
  handle('drop-point', () => {
    const { x, y } = screen.getCursorScreenPoint();
    const inside = BrowserWindow.getAllWindows().some((w) => {
      const b = w.getBounds();
      return w.isVisible() && !w.isMinimized() && x >= b.x && y >= b.y && x < b.x + b.width && y < b.y + b.height;
    });
    return { x, y, inside };
  });

  handle('session-start', (id, serial, options) => {
    const emit = (event, data) => win?.webContents.send('session', id, event, data);
    if (!adb) return emit('end', adbError);
    const session = new MirrorSession(adb, SERVER_JAR, serial, options);
    sessions.set(id, session);
    session.on('size', (s) => emit('size', s));
    session.on('packet', (p) => emit('packet', p));
    session.on('clipboard', (text) => clipboard.writeText(text));
    session.on('end', (reason) => {
      sessions.delete(id);
      emit('end', reason);
    });
    session.start();
  });
  handle('session-stop', (id) => sessions.get(id)?.stop());
  listen('session-control', (id, message) => sessions.get(id)?.send(message));
  listen('session-paste', async (id) => {
    const text = await clipboard.readText();
    if (text) sessions.get(id)?.send({ type: 'setClipboard', text, paste: true });
  });

  handle('screenshot', attempt(async (id) => {
    const { serial } = need(id);
    const png = await new Promise((resolve, reject) => {
      const child = adb.spawn(['-s', serial, 'exec-out', 'screencap', '-p']);
      const chunks = [];
      child.stdout.on('data', (d) => chunks.push(d));
      child.on('error', reject);
      child.on('close', () => resolve(Buffer.concat(chunks)));
    });
    // Some devices print a warning before the image.
    const start = png.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    if (start < 0) throw new Error('Thiết bị không trả về ảnh');
    const dir = shotsDir();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23);
    const file = path.join(dir, `${serial.replace(/[^\w.-]/g, '_')}_${stamp}.png`);
    fs.writeFileSync(file, png.subarray(start));
    return file;
  }));
  handle('show-file', (file) => {
    if (path.dirname(path.resolve(file)) === shotsDir()) shell.showItemInFolder(file);
  });

  handle('send-files', attempt(async (id, files) => {
    const session = need(id);
    const done = [];
    for (const file of files) {
      const name = path.basename(file);
      if (/\.apk$/i.test(file)) {
        await adb.device(session.serial, ['install', '-r', file], { timeout: 300_000 });
        done.push(`đã cài ${name}`);
      } else {
        const remote = `/sdcard/Download/${name}`;
        await adb.device(session.serial, ['push', file, remote], { timeout: 600_000 });
        session.send({ type: 'scanFile', path: remote });
        done.push(`đã chép ${name} vào Download`);
      }
    }
    return done.join(', ');
  }));
}

/* ---------- windows ---------- */

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
function serve(request) {
  const file = path.join(RENDERER_DIR, path.normalize(decodeURIComponent(new URL(request.url).pathname)));
  if (!file.startsWith(RENDERER_DIR + path.sep) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
  return new Response(fs.readFileSync(file), {
    headers: { 'content-type': `${MIME[path.extname(file)] ?? 'application/octet-stream'}; charset=utf-8` },
  });
}

const stopSessions = () => [...sessions.values()].forEach((s) => s.stop());

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 640,
    minHeight: 420,
    title: 'Android Mirror',
    backgroundColor: '#17191e',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      // The main page decodes video for the popped-out windows too, even when minimized.
      backgroundThrottling: false,
    },
  });
  // Any (re)load of the page forgets its sessions, so end them here as well.
  win.webContents.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument) stopSessions();
  });
  win.on('closed', () => {
    win = null;
    app.quit();
  });
  win.loadURL(`${ORIGIN}/index.html`);
}

app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (e) => {
    // Also fired for the first load of a popped-out window.
    if (!e.url.startsWith(`${ORIGIN}/popout.html`)) e.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) =>
    url.startsWith(`${ORIGIN}/popout.html`)
      ? { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: '#17191e', minWidth: 220, minHeight: 260 } }
      : { action: 'deny' });
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null); // its accelerators would steal Ctrl+W, Ctrl+R… from the device
    protocol.handle('app', serve);
    registerIpc();
    createWindow();
    startTracking();
    setInterval(() => adb && online().length && loadDetails(online()), DETAILS_INTERVAL);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    tracker?.stop();
    stopSessions();
  });
}
