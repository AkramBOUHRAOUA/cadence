# Cadence

**A desktop study planner that plans itself.** Cadence reads your university timetable (any iCal link, such as an ADE export) and your course notes in an [Obsidian](https://obsidian.md) vault, then fills your free time with study sessions: learning chapters in order, spaced reviews, and exam preparation. If you don't tick a session off, it moves that session to a later slot without being asked.

![Planner view](docs/planner.png)

- **A real desktop app** (Electron): its own window, a tray icon, a notification before each session, and an option to start at login.
- **No runtime dependencies.** The planning engine is plain Node.js, and the interface is vanilla JavaScript with no build step.
- **Local-first.** Nothing leaves your machine except the calendar download. Your data is a JSON file in `~/.config/Cadence/data`.
- **Two-way Obsidian sync.** Progress comes from checklists inside your notes, and ticking an item in the app writes it back to the note.

## Features

| | |
|---|---|
| 📅 **Timetable sync** | Subscribe to one or more `.ics` links (ADE / university ENT, Google, Outlook…) or import a file. The server fetches them, so there are no CORS problems, and refreshes them on a schedule. |
| 📚 **Reads your vault** | Every note in `<vault>/<subject>/resumes/` becomes a chapter. Its *"Je sais faire"* checklist (the heading is configurable) measures how well you know it. |
| 🧠 **Automatic planning** | Sessions go into free slots around classes, lunch, travel buffers and your own busy blocks, with daily limits for class days and free days. |
| 🔁 **Self-rescheduling** | A session not marked done by the end of its slot becomes *missed*. The chapter gets a priority boost and the plan rebuilds itself. |
| 🎯 **Exam-aware** | The closer an exam, the more its subject is planned. In the final week, unlearnt chapters come first, then past-paper sessions. |
| 🗓️ **Spaced repetition** | Once a chapter's checklist is fully ticked, it gets reviews after 1, 3, 7, 14 and 30 days. |
| ✅ **Planning note** | The plan is also written to `_planner/Planning.md` in your vault. Tick a session there and Cadence marks it done. |
| 🎨 **Dracula theme** | A dark interface with a week calendar, a *today* panel, per-subject progress, and a detail drawer for each session. |

![Session drawer](docs/session.png)

![Courses view](docs/courses.png)

## Install

Download `cadence_x.y.z_amd64.deb` (Debian/Ubuntu) or `Cadence-x.y.z.AppImage` from the releases page, then:

```bash
sudo apt install ./cadence_1.0.0_amd64.deb      # then open "Cadence" from your app menu
```

### From source

```bash
git clone https://github.com/AkramBOUHRAOUA/cadence.git
cd cadence
npm install
npm start          # run the desktop app (on Ubuntu 24.04+ from source: npm start -- --no-sandbox)
npm run dist       # build dist/*.deb and dist/*.AppImage
npm run web        # optional: the same app in a browser, on http://localhost:4747
```

### First run

Open **Settings**:

1. **Vault folder**: click *Browse…* and pick your Obsidian vault.
2. **Calendar links**: one `.ics` URL per line.
   - *ADE (Aix-Marseille Université ENT):* open your timetable, click **Export agenda** (the export icon), choose iCal and copy the generated link.
3. **Exams & time off**: add your exam dates and anything that should never get a study session (job, sport…).

When you close the window, Cadence keeps running in the tray, so reminders and re-planning still work. Quit from the tray menu, or with Ctrl+Q.

## Vault layout

```
vault/
├── algo/
│   └── resumes/
│       ├── 01 - Arrays and sorting.md
│       └── 02 - Lists.md
├── databases/
│   └── resumes/…
└── _planner/Planning.md      ← written by Cadence (folders starting with _ are ignored)
```

A chapter note can be anything. Cadence uses:

- the leading number of the file name, to learn chapters **in order**;
- the frontmatter `matiere:` field, as the subject's display name;
- the checklist under the configured heading, as **mastery**:

```markdown
## Je sais faire
- [x] Write a binary search and give its complexity.
- [ ] Simulate quicksort by hand on a 5-cell array.
```

- the length of the note, to estimate how many 50-minute learn sessions it needs (1 to 4).

## How the planner decides

Each run is deterministic. With the same inputs you get the same plan, so the plan only moves when something actually changes.

1. Past sessions that were never ticked become **missed**. Pinned sessions, finished ones and the session in progress are kept; every other future session is rebuilt.
2. Free time for the next *N* days = your study window − classes (± buffer) − lunch − busy blocks − kept sessions, capped per day.
3. Slots are filled earliest-first with the highest-scoring candidate:
   - **learn**: the next unfinished chapters of each subject, in order;
   - **review**: learnt chapters whose spaced-repetition date has come;
   - **exam prep**: during the last 7 days before an exam, once its chapters are learnt.
4. The score combines subject difficulty, exam proximity, missed sessions, time since the subject was last studied, and a boost when you had a class in that subject in the last 2 days. It also penalises studying the same subject twice in a row, so subjects alternate.

The engine lives in [`src/planner.js`](src/planner.js) and is covered by tests.

## Development

```bash
npm test        # node:test suites for the iCal parser, the vault reader and the planner
```

```
electron/main.js     desktop shell: window, tray, notifications, start at login, private app:// scheme
electron/preload.cjs bridge between the shell and the page
src/core.js          state, API routes, background sync loop
server.js            optional web mode (same core over HTTP + Server-Sent Events)
src/ics.js           iCalendar parser (folding, TZID, all-day, DAILY/WEEKLY RRULE, EXDATE)
src/vault.js         reads chapter notes, writes checklist ticks back
src/planner.js       scheduling engine
src/timetable.js     fetches calendars, matches classes to subjects by keyword
src/note.js          two-way Planning.md note
public/              single-page front end (vanilla JS modules + CSS)
```

Environment variables: `CADENCE_DATA` (data folder) and, for web mode, `PORT` (default `4747`) and `HOST` (default `127.0.0.1`).

## License

[MIT](LICENSE) © Akram Bouhraoua
