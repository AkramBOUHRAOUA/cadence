// Reads course chapters from an Obsidian vault and writes checklist ticks back.
//
// Expected layout (configurable folder name):
//   <vault>/<subject>/<unitsFolder>/<NN - Chapter title>.md
// Each chapter note may contain a checklist section (default heading
// "Je sais faire"): its ticked items are the chapter's mastery.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function expandHome(p) {
  if (!p) return '';
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function normalize(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

function parseFrontmatter(text) {
  if (!text.startsWith('---')) return { data: {}, bodyStart: 0 };
  const end = text.indexOf('\n---', 3);
  if (end < 0) return { data: {}, bodyStart: 0 };
  const data = {};
  for (const line of text.slice(3, end).split('\n')) {
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!m) continue;
    let v = m[2].trim();
    if (v.startsWith('[') && v.endsWith(']')) {
      v = v.slice(1, -1).split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    } else {
      v = v.replace(/^["']|["']$/g, '');
    }
    data[m[1]] = v;
  }
  const bodyStart = text.indexOf('\n', end + 4);
  return { data, bodyStart: bodyStart < 0 ? text.length : bodyStart + 1 };
}

const CHECK_RE = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*)$/;

export function parseNote(text, checklistHeading = 'Je sais faire') {
  text = text.replace(/\r\n/g, '\n'); // notes saved on Windows
  const { data, bodyStart } = parseFrontmatter(text);
  const lines = text.split('\n');
  const bodyLine = text.slice(0, bodyStart).split('\n').length - 1;
  let title = '';
  const checklist = [];
  const wanted = normalize(checklistHeading);
  let inChecklist = false;
  let checklistLevel = 0;
  let inCode = false;
  let flashcards = 0;
  let reviewed = 0;
  const cardDue = [];
  for (let i = bodyLine; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) { inCode = !inCode; continue; }
    if (inCode) continue;
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      if (!title && level === 1) title = h[2].trim();
      if (inChecklist && level <= checklistLevel) inChecklist = false;
      if (wanted && normalize(h[2]).includes(wanted)) { inChecklist = true; checklistLevel = level; }
      continue;
    }
    if (inChecklist && /^---+\s*$/.test(line)) { inChecklist = false; continue; }
    if (inChecklist) {
      const m = CHECK_RE.exec(line);
      if (m) checklist.push({ line: i, text: m[4].trim(), checked: m[2] !== ' ' });
    }
    if (line.includes('::') && !line.trim().startsWith('>')) flashcards++;
    else if (/^\s*\?{1,2}\s*$/.test(line)) flashcards++; // multi-line card separator
    // Spaced Repetition plugin schedule: <!--SR:!2026-12-20,3,250!2026-12-24,6,270-->
    for (const sr of line.matchAll(/<!--SR:([^>]*)-->/g)) {
      reviewed++;
      for (const m of sr[1].matchAll(/!(\d{4})-(\d{2})-(\d{2}),/g)) cardDue.push(new Date(+m[1], +m[2] - 1, +m[3]).getTime());
    }
  }
  const words = text.slice(bodyStart).split(/\s+/).filter(Boolean).length;
  return { data, title, checklist, words, flashcards, cards: { due: cardDue.sort((a, b) => a - b), newCount: Math.max(0, flashcards - reviewed) } };
}

export function learnSessionsFor(words) {
  return Math.min(4, Math.max(1, Math.round(words / 1500)));
}

function readNote(root, rel, settings) {
  const full = path.join(root, rel);
  const stat = fs.statSync(full);
  const text = fs.readFileSync(full, 'utf8');
  const note = parseNote(text, settings.checklistHeading);
  const name = path.basename(rel, '.md');
  const orderMatch = /^(\d+)/.exec(name);
  const checked = note.checklist.filter((c) => c.checked).length;
  const total = note.checklist.length;
  return {
    id: rel,
    file: rel,
    subject: rel.split('/')[0],
    name,
    title: note.title || name,
    order: orderMatch ? parseInt(orderMatch[1], 10) : 999,
    matiere: typeof note.data.matiere === 'string' ? note.data.matiere : '',
    chapter: typeof note.data.chapitre === 'string' ? note.data.chapitre : '',
    checklist: note.checklist,
    checked,
    total,
    mastery: total ? checked / total : null,
    words: note.words,
    flashcards: note.flashcards,
    cards: note.cards,
    learnTotal: learnSessionsFor(note.words),
    mtime: stat.mtimeMs,
  };
}

/** Scan the vault. Returns { ok, error, root, units, signature }. */
export function scanVault(settings) {
  const root = expandHome(settings.vaultPath);
  if (!root) return { ok: false, error: 'No vault configured', root, units: [], signature: '' };
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    return { ok: false, error: `Vault not found: ${root}`, root, units: [], signature: '' };
  }
  const units = [];
  const folder = settings.unitsFolder || 'resumes';
  const sig = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
    const dir = path.join(root, entry.name, folder);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith('.md')) continue;
      const rel = `${entry.name}/${folder}/${f}`;
      try {
        const unit = readNote(root, rel, settings);
        units.push(unit);
        sig.push(`${rel}:${unit.mtime}`);
      } catch (err) {
        console.warn(`[vault] cannot read ${rel}: ${err.message}`);
      }
    }
  }
  units.sort((a, b) => a.subject.localeCompare(b.subject) || a.order - b.order || a.name.localeCompare(b.name));
  return { ok: true, error: null, root, units, signature: sig.join('|') };
}

/** Cheap change detection: mtimes only. */
export function vaultSignature(settings) {
  const root = expandHome(settings.vaultPath);
  if (!root || !fs.existsSync(root)) return '';
  const folder = settings.unitsFolder || 'resumes';
  const sig = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
    const dir = path.join(root, entry.name, folder);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith('.md')) continue;
      try {
        sig.push(`${entry.name}/${folder}/${f}:${fs.statSync(path.join(dir, f)).mtimeMs}`);
      } catch { /* file vanished */ }
    }
  }
  return sig.join('|');
}

export function resolveInVault(settings, rel) {
  const root = path.resolve(expandHome(settings.vaultPath));
  const full = path.resolve(root, rel);
  if (!full.startsWith(root + path.sep) || !full.endsWith('.md')) throw new Error('Path outside the vault');
  return full;
}

/** Tick or untick one checklist line, after checking it is still the same item. */
export function setChecklistItem(settings, rel, line, expectedText, checked) {
  const full = resolveInVault(settings, rel);
  const text = fs.readFileSync(full, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(eol);
  const m = CHECK_RE.exec(lines[line] ?? '');
  if (!m || m[4].trim() !== expectedText) {
    throw new Error('The note changed since it was read: refresh and try again');
  }
  lines[line] = `${m[1]}${checked ? 'x' : ' '}${m[3]}${m[4]}`;
  fs.writeFileSync(full, lines.join(eol));
}
