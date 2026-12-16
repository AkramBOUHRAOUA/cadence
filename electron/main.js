// Cadence desktop app (Electron main process).
// The UI is served from a private app:// scheme: no network port is opened.

import { app, BrowserWindow, Tray, Menu, Notification, protocol, shell, nativeImage, ipcMain, dialog, screen } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const ASSETS = path.join(ROOT, 'electron', 'assets');
const MIN = 60000;

app.setName('Cadence');
// Windows only shows notifications (and groups the taskbar icon) for an app with an id.
if (process.platform === 'win32') app.setAppUserModelId('io.github.akrambouhraoua.cadence');
const DATA_DIR = path.join(app.getPath('userData'), 'data');
process.env.CADENCE_DATA ??= DATA_DIR;
migrateDevData();

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let core;
let win = null;
let tray = null;
let quitting = false;
const startHidden = process.argv.includes('--hidden');
const notified = new Set();

// ------------------------------------------------------------------ data

// Running from the repository with an older ./data folder: copy it once.
function migrateDevData() {
  const old = path.join(ROOT, 'data');
  if (process.env.CADENCE_DATA !== DATA_DIR) return;
  if (fs.existsSync(path.join(DATA_DIR, 'state.json')) || !fs.existsSync(path.join(old, 'state.json'))) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const f of fs.readdirSync(old)) {
    if (!f.endsWith('.tmp')) fs.copyFileSync(path.join(old, f), path.join(DATA_DIR, f));
  }
}

const settings = () => core.getState().settings;

// ------------------------------------------------------------------ app:// scheme

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

async function handleRequest(req) {
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) {
    let body = {};
    if (req.method !== 'GET') body = await req.json().catch(() => ({}));
    const { status, data } = await core.handle(req.method, url, body);
    return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  }
  const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.resolve(PUBLIC, `.${rel}`);
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
  return new Response(fs.readFileSync(file), { headers: { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' } });
}

// ------------------------------------------------------------------ window

const BOUNDS_FILE = path.join(app.getPath('userData'), 'window.json');

function savedBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(BOUNDS_FILE, 'utf8'));
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + b.height > a.y;
    });
    return visible ? b : { width: b.width, height: b.height, maximized: b.maximized };
  } catch {
    return { width: 1440, height: 900 };
  }
}

function createWindow() {
  const b = savedBounds();
  win = new BrowserWindow({
    ...b,
    minWidth: 980,
    minHeight: 640,
    title: 'Cadence',
    icon: path.join(ASSETS, 'icon.png'),
    backgroundColor: '#1b1c25',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(ROOT, 'electron', 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.removeMenu();
  if (b.maximized) win.maximize();
  win.loadURL('app://cadence/index.html');
  win.once('ready-to-show', () => win.show());

  // Links (Obsidian notes, websites) open in their own apps, never inside Cadence.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://cadence/')) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.control && input.key.toLowerCase() === 'r') { e.preventDefault(); win.reload(); }
    if (input.control && input.key.toLowerCase() === 'q') { e.preventDefault(); quit(); }
    if (input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
  });

  const remember = () => {
    if (!win || win.isMinimized()) return;
    const bounds = win.isMaximized() ? { ...(savedBounds()), maximized: true } : { ...win.getBounds(), maximized: false };
    try { fs.writeFileSync(BOUNDS_FILE, JSON.stringify(bounds)); } catch { /* ignore */ }
  };
  win.on('resize', remember);
  win.on('move', remember);
  win.on('close', (e) => {
    remember();
    if (!quitting && tray && settings().closeToTray) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => { win = null; });
}

function showWindow() {
  if (!win) createWindow();
  else {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
}

function openSession(id) {
  showWindow();
  const send = () => win.webContents.send('cadence:open-session', id);
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(send, 400));
  else send();
}

function quit() {
  quitting = true;
  app.quit();
}

// ------------------------------------------------------------------ tray

const KIND = { learn: 'Learn', review: 'Review', exam: 'Exam prep' };
const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);

function shortSubject(key) {
  const s = core.getState().subjects[key];
  if (s?.short) return s.short;
  return key.length <= 3 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1);
}

function shortTitle(t) {
  return String(t).replace(/^Exam prep · /, '').replace(/^\s*(?:(?:cours|chapitre|cm|td|tp)\s*\d*|[ivx]+|\d+)\s*(?:\([^)]*\))?\s*[–—:-]\s*/i, '');
}

function describe(s) {
  return `${KIND[s.kind]} · ${shortSubject(s.subject)} — ${shortTitle(s.title)}`;
}

function currentAndNext() {
  const now = Date.now();
  const planned = core.getState().sessions.filter((s) => s.status === 'planned').sort((a, b) => a.start - b.start);
  return {
    current: planned.find((s) => s.start <= now && s.end > now) || null,
    next: planned.find((s) => s.start > now) || null,
  };
}

function updateTray() {
  if (!tray) return;
  const { current, next } = currentAndNext();
  const day = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? '' : `${new Date(ms).toLocaleDateString('en-GB', { weekday: 'short' })} `);
  const items = [];
  if (current) items.push({ label: `Now: ${describe(current)}`, enabled: false });
  if (next) items.push({ label: `Next ${day(next.start)}${hhmm(next.start)}: ${describe(next)}`, enabled: false });
  if (!current && !next) items.push({ label: 'Nothing planned', enabled: false });
  items.push({ type: 'separator' });
  items.push({ label: 'Open Cadence', click: showWindow });
  if (current) {
    items.push({ label: 'Mark current session done', click: () => core.handle('POST', new URL(`app://cadence/api/sessions/${current.id}`), { status: 'done' }) });
  }
  items.push({ label: 'Done for today', click: () => core.handle('POST', new URL('app://cadence/api/pause'), {}) });
  items.push({ label: 'Replan now', click: () => core.handle('POST', new URL('app://cadence/api/replan'), {}) });
  items.push({ type: 'separator' });
  items.push({ label: 'Quit Cadence', click: quit });
  tray.setContextMenu(Menu.buildFromTemplate(items));
  tray.setToolTip(next ? `Cadence · next at ${hhmm(next.start)}` : 'Cadence');
}

function createTray() {
  const img = nativeImage.createFromPath(path.join(ASSETS, 'tray.png'));
  img.addRepresentation({ scaleFactor: 2, buffer: fs.readFileSync(path.join(ASSETS, 'tray@2x.png')) });
  tray = new Tray(img);
  tray.on('click', showWindow);
  updateTray();
}

// ------------------------------------------------------------------ notifications

function notify(title, body, sessionId) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: path.join(ASSETS, 'icon.png'), silent: false });
  n.on('click', () => openSession(sessionId));
  n.show();
}

function checkNotifications() {
  const lead = Number(settings().notifyMinutes) || 0;
  if (lead <= 0) return;
  const now = Date.now();
  for (const s of core.getState().sessions) {
    if (s.status !== 'planned') continue;
    const startKey = `start:${s.id}:${s.start}`;
    if (s.start > now && s.start - now <= lead * MIN && !notified.has(startKey)) {
      notified.add(startKey);
      const mins = Math.max(1, Math.round((s.start - now) / MIN));
      notify(`${KIND[s.kind]} in ${mins} min · ${shortSubject(s.subject)}`, `${shortTitle(s.title)}\n${hhmm(s.start)} – ${hhmm(s.end)}`, s.id);
    }
    const endKey = `end:${s.id}:${s.end}`;
    if (s.end <= now + MIN && s.end > now - 5 * MIN && !notified.has(endKey)) {
      notified.add(endKey);
      notify(`Finished? ${shortSubject(s.subject)}`, `Mark “${shortTitle(s.title)}” as done, or Cadence moves it to a later slot.`, s.id);
    }
  }
}

// ------------------------------------------------------------------ start at login

function syncAutostart() {
  if (!app.isPackaged) return;
  if (process.platform === 'win32' || process.platform === 'darwin') {
    const want = !!settings().launchAtLogin;
    if (app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin !== want) {
      app.setLoginItemSettings({ openAtLogin: want, args: ['--hidden'] });
    }
    return;
  }
  if (process.platform !== 'linux') return;
  const dir = path.join(os.homedir(), '.config', 'autostart');
  const file = path.join(dir, 'cadence.desktop');
  if (settings().launchAtLogin) {
    const exec = process.env.APPIMAGE || process.execPath;
    const content = `[Desktop Entry]\nType=Application\nName=Cadence\nComment=Study planner\nExec="${exec}" --hidden\nIcon=cadence\nX-GNOME-Autostart-enabled=true\nTerminal=false\n`;
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, content);
    }
  } else if (fs.existsSync(file)) {
    fs.unlinkSync(file);
  }
}

// ------------------------------------------------------------------ boot

app.on('second-instance', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => {
  if (!tray || !settings().closeToTray) quit();
});

ipcMain.handle('cadence:pick-folder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose your Obsidian vault', properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('cadence:version', () => app.getVersion());

app.whenReady().then(async () => {
  core = await import(pathToFileURL(path.join(ROOT, 'src', 'core.js')).href);
  protocol.handle('app', handleRequest);
  core.start();
  core.onChange(({ rev }) => {
    win?.webContents.send('cadence:changed', rev);
    updateTray();
    syncAutostart();
  });
  try { createTray(); } catch (err) { console.warn(`[tray] ${err.message}`); }
  if (!startHidden) createWindow();
  syncAutostart();
  checkNotifications();
  setInterval(() => { checkNotifications(); updateTray(); }, 20000);
});
