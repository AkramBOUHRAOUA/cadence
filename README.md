<p align="center">
  <img src="build/icons/128x128.png" width="96" alt=""><br>
  <b>Cadence</b><br>
  A study planner that knows when you're in class.
</p>

<p align="center">
  <a href="https://github.com/AkramBOUHRAOUA/cadence/releases"><img src="https://img.shields.io/github/v/release/AkramBOUHRAOUA/cadence" alt="Latest release"></a>
  <a href="https://github.com/AkramBOUHRAOUA/cadence/actions"><img src="https://github.com/AkramBOUHRAOUA/cadence/actions/workflows/release.yml/badge.svg" alt="Build status"></a>
</p>

<p align="center">
  <a href="#install">Install</a> •
  <a href="#setting-it-up">Setup</a> •
  <a href="docs/NOTES.md">Note format</a> •
  <a href="docs/PLANNER.md">How it plans</a>
</p>

![Planner view](docs/planner.png)

Give it your timetable (an iCal link) and an Obsidian vault with your course notes, and it fills the gaps in your week with study sessions. Skip one and it moves to the next free slot that works.

Calendar apps don't know anything about your notes, and to-do apps don't know when you're free, so I wrote this.

## What it does

- Keeps sessions off your classes, lunch and busy blocks. ADE, Google and Outlook links all work.
- Treats each note as a chapter and its checklist as your progress. Ticks sync both ways with Obsidian.
- Brings finished chapters back for review after 1, 3, 7, 14 and 30 days.
- Tells you whether every chapter fits before each exam, and how many sessions are missing if not.
- Lets you drag sessions around. The ones you move stay put when the plan is rebuilt.
- Schedules flashcards from the Obsidian Spaced Repetition plugin.
- Sits in the tray, reminds you 5 minutes before a session, and updates itself on Windows and with the AppImage.

| Exams, light theme | Focus timer |
|---|---|
| ![Exam page](docs/exams.png) | ![Focus timer](docs/focus.png) |

## Install

Everything is on the [releases page](https://github.com/AkramBOUHRAOUA/cadence/releases).

On Windows, download `Cadence-Setup-x.y.z.exe` and run it. It installs for your user only (no admin needed) and adds Cadence to the Start menu and the desktop. The installer isn't signed, so the first time Windows shows a "Windows protected your PC" screen: click "More info", then "Run anyway".

On Debian or Ubuntu, download the `.deb` and install it:

```bash
sudo apt install ./cadence_1.3.1_amd64.deb
```

Then open Cadence from your app menu. There's also an AppImage for other distributions, which needs `libfuse2` on recent Ubuntu versions.

On a Mac, download the `.dmg` for your processor (`arm64` for Apple Silicon, `x64` for Intel) and drag Cadence to Applications. I don't pay for an Apple developer account, so the app isn't notarized and macOS will refuse to open it the first time. On macOS 15 and later, try to open it once, then go to System Settings, Privacy & Security, scroll down and click "Open Anyway". On older versions, right-click the app, choose Open, and confirm.

If macOS says the app "is damaged and can't be opened" (that happens with 1.3.0), it isn't actually damaged. Run this once in the Terminal and open it again:

```bash
xattr -cr /Applications/Cadence.app
```

To run it from source you need Node.js 20 or newer:

```bash
git clone https://github.com/AkramBOUHRAOUA/cadence.git
cd cadence
npm install
npm start           # on Ubuntu 24.04 from source: npm start -- --no-sandbox
npm run dist        # builds the .deb and the AppImage into dist/
npm run dist:win    # builds the Windows installer (run it on Windows)
npm run dist:mac    # builds the .dmg (run it on a Mac)
npm run web         # same app in a browser at http://localhost:4747, handy for development
```

## Setting it up

Go to Settings:

1. Vault folder: click Browse and pick your Obsidian vault.
2. Calendar links: paste your `.ics` link, one per line. In ADE it's the "Export agenda" button, then choose iCal and copy the link it gives you.
3. Then go to "Exams & time off" and add your exam dates and anything you can't move.

Class titles are matched to subjects with keywords. If a class isn't coloured, open its subject in the Courses page and add a word from the class title.

## Code

```
electron/main.js       window, tray, notifications, start at login
electron/preload.cjs   bridge between the window and the main process
electron/updater.js    checks GitHub releases and installs updates
src/core.js            state, API routes, background sync
src/planner.js         the scheduling
src/ics.js             iCal parser (line folding, time zones, all-day events, weekly/daily repeats)
src/vault.js           reading notes and writing checklist ticks back
src/timetable.js       downloading calendars, matching classes to subjects
src/note.js            the Planning.md note
server.js              web mode (npm run web)
public/                the interface, plain JavaScript and CSS (public/js/i18n-fr.js has the French text)
```

The planner, the iCal parser and the note reader have tests: `npm test`. They run on Linux, Windows and macOS on every push, and pushing a version tag builds the installers for all three and attaches them to the release (see `.github/workflows/release.yml`).

The desktop app talks to the core through a private `app://` scheme, so it doesn't open any network port. Your data stays in `~/.config/Cadence/data` on Linux, `%APPDATA%\Cadence\data` on Windows and `~/Library/Application Support/Cadence/data` on macOS. The only things it downloads are your calendar and, if you leave the option on, the list of releases on GitHub.

## License

MIT, see [LICENSE](LICENSE).
