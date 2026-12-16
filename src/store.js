// JSON persistence. Everything lives in one data folder (default ./data).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const DATA_DIR = path.resolve(process.env.CADENCE_DATA || path.join(ROOT, 'data'));
const STATE_FILE = path.join(DATA_DIR, 'state.json');
export const UPLOAD_FILE = path.join(DATA_DIR, 'uploaded.ics');
export const CACHE_FILE = path.join(DATA_DIR, 'timetable-cache.json');

export const DEFAULT_SETTINGS = {
  vaultPath: '',
  unitsFolder: 'resumes',
  checklistHeading: 'Je sais faire',
  calendarUrls: [],
  refreshHours: 6,
  dayStart: '08:30',
  dayEnd: '21:30',
  studyDays: [1, 2, 3, 4, 5, 6, 0],
  lunchStart: '12:00',
  lunchEnd: '13:30',
  sessionMinutes: 50,
  reviewMinutes: 25,
  breakMinutes: 10,
  bufferMinutes: 15,
  maxMinutesClassDay: 120,
  maxMinutesFreeDay: 240,
  maxPerSubjectPerDay: 2,
  horizonDays: 14,
  exportNote: true,
  noteFolder: '_planner',
  notifyMinutes: 5,
  launchAtLogin: true,
  closeToTray: true,
  theme: 'dracula',            // dracula | light | dark
  language: 'en',              // en | fr
  preferredTime: 'any',        // any | morning | afternoon | evening
  lightDay: -1,                // weekday with a lighter load (-1 = none)
  lightDayMinutes: 60,
  maxReviewsInRow: 3,
  flashcards: true,
  flashcardMinutes: 20,
  newCardsPerDay: 20,
  checkUpdates: true,
};

export const PALETTE = ['#bd93f9', '#ff79c6', '#8be9fd', '#50fa7b', '#ffb86c', '#f1fa8c', '#ff5555', '#a4b9ef', '#d6acff', '#69ff94', '#ffd3a8', '#9aedfe'];

function emptyState() {
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, subjects: {}, exams: [], busy: [], sessions: [], ignoredEvents: [], dismissedExamEvents: [], focus: null };
}

export function loadState() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STATE_FILE)) return emptyState();
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    const st = { ...emptyState(), ...raw };
    st.settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
    return st;
  } catch (err) {
    const backup = `${STATE_FILE}.broken-${Date.now()}`;
    fs.copyFileSync(STATE_FILE, backup);
    console.error(`[store] state.json unreadable (${err.message}); saved a copy to ${backup}`);
    return emptyState();
  }
}

export function saveState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  replaceFile(tmp, STATE_FILE);
}

export function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  replaceFile(tmp, file);
}

// On Windows a rename over a file that an antivirus or backup tool has open
// can fail with EPERM/EBUSY: fall back to copying.
function replaceFile(tmp, file) {
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
    fs.copyFileSync(tmp, file);
    fs.rmSync(tmp, { force: true });
  }
}

export const newId = () => Math.random().toString(36).slice(2, 10);
