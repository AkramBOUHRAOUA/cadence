// Cadence desktop app (Electron main process).
// The UI is served from a private app:// scheme: no network port is opened.

import { app, BrowserWindow, Tray, Menu, Notification, protocol, shell, nativeImage, ipcMain, dialog, screen } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkForUpdate, getUpdate, installUpdate } from './updater.js';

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

const BACKGROUNDS = { dracula: '#1b1c25', light: '#f6f7f9', dark: '#0f1115' };
function themeBackground() {
  try { return BACKGROUNDS[settings().theme] || BACKGROUNDS.dracula; } catch { return BACKGROUNDS.dracula; }
}

function createWindow() {
  const b = savedBounds();
  win = new BrowserWindow({
    ...b,
    minWidth: 980,
    minHeight: 640,
    title: 'Cadence',
    icon: path.join(ASSETS, 'icon.png'),
    backgroundColor: themeBackground(),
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

// Tray and notification text, in the interface language.
const TEXT = {
  en: {
    kind: { learn: 'Learn', review: 'Review', exam: 'Exam prep', cards: 'Flashcards' },
    now: 'Now', next: 'Next', nothing: 'Nothing planned', open: 'Open Cadence', markDone: 'Mark current session done',
    doneToday: 'Done for today', replan: 'Replan now', quit: 'Quit Cadence', nextAt: 'next at', focus: 'Focus: {n} min left',
    inMin: '{kind} in {n} min', finished: 'Finished? {subject}', finishedBody: 'Mark “{title}” as done, or Cadence moves it to a later slot.',
    update: 'Cadence {v} is available', updateBody: 'Open Settings to install it.', cards: '{n} cards', pick: 'Choose your Obsidian vault',
  },
  fr: {
    kind: { learn: 'Apprendre', review: 'Révision', exam: 'Prépa examen', cards: 'Flashcards' },
    now: 'En cours', next: 'Ensuite', nothing: 'Rien de prévu', open: 'Ouvrir Cadence', markDone: 'Marquer la séance en cours comme faite',
    doneToday: "Fini pour aujourd'hui", replan: 'Replanifier', quit: 'Quitter Cadence', nextAt: 'prochaine à', focus: 'Minuteur : {n} min restantes',
    inMin: '{kind} dans {n} min', finished: 'Terminé ? {subject}', finishedBody: 'Marquez « {title} » comme fait, sinon Cadence la reporte.',
    update: 'Cadence {v} est disponible', updateBody: 'Ouvrez les Réglages pour l’installer.', cards: '{n} cartes', pick: 'Choisissez votre coffre Obsidian',
  },
};
const tx = (key, vars = {}) => {
  const lang = (() => { try { return settings().language === 'fr' ? 'fr' : 'en'; } catch { return 'en'; } })();
  return String(TEXT[lang][key]).replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
};
const kindLabel = (k) => { try { return TEXT[settings().language === 'fr' ? 'fr' : 'en'].kind[k] || k; } catch { return k; } };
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
  const what = s.kind === 'cards' ? tx('cards', { n: s.cards || 0 }) : shortTitle(s.title);
  return `${kindLabel(s.kind)} · ${shortSubject(s.subject)} — ${what}`;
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
  const locale = settings().language === 'fr' ? 'fr-FR' : 'en-GB';
  const day = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? '' : `${new Date(ms).toLocaleDateString(locale, { weekday: 'short' })} `);
  const focus = core.getState().focus;
  const items = [];
  if (focus) {
    const left = Math.max(0, Math.round((focus.minutes * MIN - focus.elapsed - (focus.runningSince ? Date.now() - focus.runningSince : 0)) / MIN));
    items.push({ label: tx('focus', { n: left }), enabled: false });
  }
  if (current) items.push({ label: `${tx('now')}: ${describe(current)}`, enabled: false });
  if (next) items.push({ label: `${tx('next')} ${day(next.start)}${hhmm(next.start)}: ${describe(next)}`, enabled: false });
  if (!current && !next) items.push({ label: tx('nothing'), enabled: false });
  items.push({ type: 'separator' });
  items.push({ label: tx('open'), click: showWindow });
  if (current) {
    items.push({ label: tx('markDone'), click: () => core.handle('POST', new URL(`app://cadence/api/sessions/${current.id}`), { status: 'done' }) });
  }
  items.push({ label: tx('doneToday'), click: () => core.handle('POST', new URL('app://cadence/api/pause'), {}) });
  items.push({ label: tx('replan'), click: () => core.handle('POST', new URL('app://cadence/api/replan'), {}) });
  items.push({ type: 'separator' });
  items.push({ label: tx('quit'), click: quit });
  tray.setContextMenu(Menu.buildFromTemplate(items));
  tray.setToolTip(next ? `Cadence · ${tx('nextAt')} ${hhmm(next.start)}` : 'Cadence');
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
  const focusId = core.getState().focus?.sessionId;
  for (const s of core.getState().sessions) {
    if (s.status !== 'planned' || s.id === focusId) continue;
    const startKey = `start:${s.id}:${s.start}`;
    if (s.start > now && s.start - now <= lead * MIN && !notified.has(startKey)) {
      notified.add(startKey);
      const mins = Math.max(1, Math.round((s.start - now) / MIN));
      const what = s.kind === 'cards' ? tx('cards', { n: s.cards || 0 }) : shortTitle(s.title);
      notify(`${tx('inMin', { kind: kindLabel(s.kind), n: mins })} · ${shortSubject(s.subject)}`, `${what}\n${hhmm(s.start)} – ${hhmm(s.end)}`, s.id);
    }
    const endKey = `end:${s.id}:${s.end}`;
    if (s.end <= now + MIN && s.end > now - 5 * MIN && !notified.has(endKey)) {
      notified.add(endKey);
      notify(tx('finished', { subject: shortSubject(s.subject) }), tx('finishedBody', { title: s.kind === 'cards' ? kindLabel('cards') : shortTitle(s.title) }), s.id);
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
  const r = await dialog.showOpenDialog(win, { title: tx('pick'), properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('cadence:version', () => app.getVersion());
ipcMain.handle('cadence:set-theme', () => { win?.setBackgroundColor(themeBackground()); });
ipcMain.handle('cadence:update-get', () => getUpdate());
ipcMain.handle('cadence:update-check', () => runUpdateCheck(true));
ipcMain.handle('cadence:update-install', () => installUpdate(quit));

// ------------------------------------------------------------------ updates

let announced = null;
async function runUpdateCheck(manual = false) {
  if (!manual && (!app.isPackaged || !settings().checkUpdates)) return getUpdate();
  const u = await checkForUpdate();
  win?.webContents.send('cadence:update', u);
  if (u.available && announced !== u.version && !manual) {
    announced = u.version;
    if (Notification.isSupported()) {
      const n = new Notification({ title: tx('update', { v: u.version }), body: tx('updateBody'), icon: path.join(ASSETS, 'icon.png') });
      n.on('click', showWindow);
      n.show();
    }
  }
  return u;
}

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
  setTimeout(() => runUpdateCheck(), 15000);
  setInterval(() => runUpdateCheck(), 6 * 3600000);
});
