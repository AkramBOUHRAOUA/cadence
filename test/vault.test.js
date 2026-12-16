import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseNote, scanVault, setChecklistItem } from '../src/vault.js';

const NOTE = `---
matiere: Algorithmique
chapitre: "1 - Tris"
tags: [algo, resume]
---

# Cours 1 – Tris

## Je sais faire
- [ ] Écrire la **dichotomie**.
- [x] Simuler quicksort.

---

## Mini-exercices #flashcards/algo
Complexité ?::O(log n)
\`\`\`
a::b inside code is ignored
\`\`\`
`;

test('parses frontmatter, title, checklist and flashcards', () => {
  const n = parseNote(NOTE);
  assert.equal(n.data.matiere, 'Algorithmique');
  assert.equal(n.data.chapitre, '1 - Tris');
  assert.deepEqual(n.data.tags, ['algo', 'resume']);
  assert.equal(n.title, 'Cours 1 – Tris');
  assert.deepEqual(n.checklist.map((c) => [c.text, c.checked]), [['Écrire la **dichotomie**.', false], ['Simuler quicksort.', true]]);
  assert.equal(n.flashcards, 1);
});

test('reads notes saved with Windows line endings', () => {
  const n = parseNote(NOTE.replace(/\n/g, '\r\n'));
  assert.equal(n.title, 'Cours 1 – Tris');
  assert.equal(n.checklist.length, 2);
  assert.equal(n.checklist[1].checked, true);
});

test('scans a vault and writes a tick back to the note', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-vault-'));
  fs.mkdirSync(path.join(root, 'algo', 'resumes'), { recursive: true });
  fs.mkdirSync(path.join(root, '_private', 'resumes'), { recursive: true });
  fs.writeFileSync(path.join(root, 'algo', 'resumes', '01 - Tris.md'), NOTE);
  fs.writeFileSync(path.join(root, '_private', 'resumes', 'x.md'), NOTE);
  const settings = { vaultPath: root, unitsFolder: 'resumes', checklistHeading: 'Je sais faire' };
  const v = scanVault(settings);
  assert.equal(v.ok, true);
  assert.equal(v.units.length, 1);
  const u = v.units[0];
  assert.equal(u.order, 1);
  assert.equal(u.mastery, 0.5);
  setChecklistItem(settings, u.id, u.checklist[0].line, u.checklist[0].text, true);
  assert.equal(scanVault(settings).units[0].mastery, 1);
  assert.throws(() => setChecklistItem(settings, '../outside.md', 0, 'x', true));
  assert.throws(() => setChecklistItem(settings, u.id, u.checklist[0].line, 'changed text', false));
  fs.rmSync(root, { recursive: true, force: true });
});
