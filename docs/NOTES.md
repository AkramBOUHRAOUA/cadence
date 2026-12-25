# How the notes should look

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
