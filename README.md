# Cadence

Cadence is a desktop study planner for Linux, Windows and macOS. You give it your class timetable (an iCal link) and an Obsidian vault with your course notes, and it fills the gaps in your week with study sessions. If you skip a session, it doesn't just sit there marked as late. It gets moved to the next free slot that works.

I wanted something that knows when I'm in class, knows which chapters I still haven't gone through, and stops me from leaving everything until the week before the exams. Calendar apps don't know anything about your notes, and to-do apps don't know when you're free, so I wrote this.

![Planner view](docs/planner.png)

## What it does

**Reads your timetable.** You paste one or more `.ics` links (ADE, which a lot of French universities use, works fine, and so do Google or Outlook calendar links) or import a file. Cadence downloads it every few hours. Study sessions never land on a class, your lunch break, or the 15 minutes before and after a class.

**Reads your notes.** Every note in `<vault>/<subject>/resumes/` counts as a chapter. If the note has a checklist under a heading like "Je sais faire" (you can change the heading), the ticked items are how Cadence knows how well you know that chapter. Ticking an item in the app writes the `[x]` into the note, and ticking it in Obsidian shows up in the app.

**Plans and re-plans.** Chapters are learnt in order, subjects are mixed across the day, and once a chapter's checklist is fully ticked it comes back for short reviews after 1, 3, 7, 14 and 30 days. When a session ends and you haven't marked it done, it's counted as missed and the plan is rebuilt with that chapter a bit higher up.

**Knows about exams.** Add an exam and its subject gets more time the closer the date gets. In the last week it puts unfinished chapters first, then sessions for past papers. It also spots events in your timetable that look like exams and offers to add them.

**Tells you if you're on track.** Each exam gets a status: on track, tight or behind. To work that out, Cadence plans all the way to the exam and checks whether every chapter fits before it. If it doesn't, it tells you how many sessions are missing and tries more study time per day until it finds the smallest increase that fixes it. Then one click raises your limits by that much.

**Lets you move things by hand.** Drag a session to another time or day, or drag its bottom edge to make it longer or shorter. A session you moved stays where you put it when the plan is rebuilt.

**Has a focus timer.** Press Start on a session and you get a countdown with the chapter's checklist next to it, so you can tick things off as you go. When the time is up the session is marked done, the time you actually spent is saved, and a break timer starts.

**Plans your flashcards.** If you use the Spaced Repetition plugin in Obsidian, Cadence reads the cards in your notes and the dates the plugin stored for them, and adds a short flashcard session on the days cards are due. New cards only come in once their chapter has been learnt.

**Handles real life.** You can add busy blocks (a job, sport, a trip), either weekly or one-off. A long block like a work day is treated the same as a day of classes, so you only get a couple of hours in the evening. If an event in your timetable doesn't actually apply to you, open it and click "I'm free during this". There's also a "Done for today" button for the days when it's not happening.

**Shows how it's going.** The Statistics page has hours per week, time per subject, a calendar of the days you studied, your streaks, and the chapters you keep skipping.

**Fits how you work.** You can tell it you study better in the morning, the afternoon or the evening, pick a lighter day in the week, and limit how many reviews come in a row. There are three themes (the original Dracula one, plus a light and a dark "professional" one) and the interface is in English or French.

**Lives in the tray.** It's a normal desktop app with its own window. It sends a notification 5 minutes before a session and another at the end asking if you finished. Closing the window keeps it running in the tray. It can also start when you log in, and it checks GitHub for new versions: on Windows and with the AppImage it installs them itself, with the `.deb` it downloads the new package and opens it for you.

There's also a `Planning.md` note written into your vault (in `_planner/`) with the next 7 days, so you can tick sessions off from Obsidian too.

![Session details](docs/session.png)

The exam page in the light theme, with the on-track check:

![Exams in the light theme](docs/exams.png)

The focus timer in the dark theme:

![Focus timer](docs/focus.png)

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

## How the notes should look

Something like this:

```
vault/
├── algo/
│   └── resumes/
│       ├── 01 - Arrays and sorting.md
│       └── 02 - Lists.md
├── databases/
│   └── resumes/
└── _planner/Planning.md      (written by Cadence, folders starting with _ are skipped)
```

The number at the start of the file name sets the order. The `matiere:` field in the frontmatter, if there is one, becomes the subject's name. The length of the note decides how many 50-minute sessions it gets (1 to 4). And the checklist is what counts as progress:

```markdown
## Je sais faire
- [x] Write a binary search and give its complexity.
- [ ] Simulate quicksort by hand on a 5-cell array.
```

A note without a checklist still works. Progress then just comes from the sessions you've finished.

## How it picks what to study

Every time something changes, the planner goes through the same steps:

1. Sessions whose time has passed without being ticked become missed. Finished sessions, pinned ones and the one happening right now stay where they are. Everything else in the future gets thrown away and planned again.
2. It works out the free time for the next 14 days: your study hours, minus classes and busy blocks (with a gap around them), minus lunch, with a daily limit (2 hours on days with classes or work, 4 on free days by default).
3. It fills that time from the earliest slot onwards, starting with the part of the day you prefer. For each slot it scores the options (the next chapter of each subject, reviews that are due, flashcards, exam prep) and takes the best one. The score goes up with exam proximity, subject difficulty, missed sessions, how long since you last touched the subject, and whether you had a class in it in the last two days. Learning also gets a boost when a subject still has a lot left to learn for the number of days before its exam, so reviews of subjects you already know can't crowd it out. Doing the same subject twice in a row is penalised.

The same inputs always give the same plan, so it only moves when something really changed. All of this is in `src/planner.js`.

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
