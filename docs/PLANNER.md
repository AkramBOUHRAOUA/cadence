# How it picks what to study

Every time something changes, the planner goes through the same steps:

1. Sessions whose time has passed without being ticked become missed. Finished sessions, pinned ones and the one happening right now stay where they are. Everything else in the future gets thrown away and planned again.
2. It works out the free time for the next 14 days: your study hours, minus classes and busy blocks (with a gap around them), minus lunch, with a daily limit (2 hours on days with classes or work, 4 on free days by default).
3. It fills that time from the earliest slot onwards, starting with the part of the day you prefer. For each slot it scores the options (the next chapter of each subject, reviews that are due, flashcards, exam prep) and takes the best one. The score goes up with exam proximity, subject difficulty, missed sessions, how long since you last touched the subject, and whether you had a class in it in the last two days. Learning also gets a boost when a subject still has a lot left to learn for the number of days before its exam, so reviews of subjects you already know can't crowd it out. Doing the same subject twice in a row is penalised.

The same inputs always give the same plan, so it only moves when something really changed. All of this is in [`src/planner.js`](../src/planner.js).
