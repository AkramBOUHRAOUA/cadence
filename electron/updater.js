// Update check against the GitHub releases of the project. No extra library:
// the latest release is read from the GitHub API and the right file for this
// platform is downloaded when the user asks for it.
//
//   Windows   download the installer and run it (it closes Cadence, installs, restarts it)
//   AppImage  download the new AppImage, swap it in place and restart
//   .deb      download the package to ~/Downloads and open it (installing it needs a password)
//   macOS     download the .dmg and open it

import { app, net, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'AkramBOUHRAOUA/cadence';
let state = null; // { available, version, url, asset, installLabel, error, checkedAt }
let busy = false;

function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

function kind() {
  if (process.platform === 'win32') return 'exe';
  if (process.platform === 'darwin') return 'dmg';
  if (process.env.APPIMAGE) return 'appimage';
  return 'deb';
}

function pickAsset(assets) {
  const k = kind();
  const byExt = (ext) => assets.filter((a) => a.name.toLowerCase().endsWith(ext));
  if (k === 'exe') return byExt('.exe')[0];
  if (k === 'appimage') return byExt('.appimage')[0];
  if (k === 'deb') return byExt('.deb')[0];
  const dmgs = byExt('.dmg');
  return dmgs.find((a) => a.name.includes(process.arch)) || dmgs[0];
}

const LABEL = { exe: 'Download and install', appimage: 'Download and install', deb: 'Download and open', dmg: 'Download and open' };

export function getUpdate() {
  return state;
}

export async function checkForUpdate() {
  try {
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Cadence-updater' },
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const rel = await res.json();
    const version = String(rel.tag_name || '').replace(/^v/, '');
    const asset = pickAsset(rel.assets || []);
    state = {
      available: !!version && newer(version, app.getVersion()) && !!asset,
      version,
      url: rel.html_url,
      asset: asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size } : null,
      installLabel: LABEL[kind()],
      checkedAt: Date.now(),
    };
  } catch (err) {
    state = { available: false, error: err.message, checkedAt: Date.now() };
  }
  return state;
}

async function download(url, file) {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'Cadence-updater' } });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const tmp = `${file}.part`;
  const out = fs.createWriteStream(tmp);
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
  }
  await new Promise((r, j) => out.end((err) => (err ? j(err) : r())));
  fs.renameSync(tmp, file);
  return file;
}

/** Download and install (or open) the update. Returns { message } or { error }. */
export async function installUpdate(quit) {
  if (busy) return { message: 'Downloading the update…' };
  if (!state?.available || !state.asset) return { error: 'No update available' };
  busy = true;
  try {
    const k = kind();
    if (k === 'appimage') {
      const target = process.env.APPIMAGE;
      const fresh = await download(state.asset.url, `${target}.new`);
      fs.chmodSync(fresh, 0o755);
      fs.renameSync(fresh, target);
      app.relaunch({ execPath: target, args: process.argv.slice(1).filter((a) => a !== '--hidden') });
      quit();
      return { message: 'Restarting…' };
    }
    const dir = k === 'exe' ? app.getPath('temp') : app.getPath('downloads');
    const file = await download(state.asset.url, path.join(dir, state.asset.name));
    if (k === 'exe') {
      spawn(file, [], { detached: true, stdio: 'ignore' }).unref();
      setTimeout(quit, 500);
      return { message: 'Installing…' };
    }
    await shell.openPath(file);
    return { message: k === 'deb' ? 'The package is open in your software installer.' : 'Open the disk image and drag Cadence to Applications.' };
  } catch (err) {
    return { error: err.message };
  } finally {
    busy = false;
  }
}
