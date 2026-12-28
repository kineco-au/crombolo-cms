# 979 — An answer given to an import is kept

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone importing a file, I want *keep this site’s* to keep it, so that text I said to keep isn’t overwritten.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

- **Staged:** `--resolve-all` is never read, so `keep-local` and `skip` for everything stage the file’s side of everything. Answers for a name or a place are gathered and not used, and one field answered *take the file’s* leaves out a page that was kept whole (`leftByAnswers` in `packages/server/src/bundle-install.ts`).
- **Straight to Main:** an answer is read only where both sides changed. A page answered `keep-local` still has its other fields, name and place taken. The advice given for `move-refused` is an answer that is never read, so the import stays refused (`packages/transfer/src/check.ts`).

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Each answer, for one field, a name, a place, a whole item or everything, does what the docs say, staged and straight to Main, with the narrower answer winning.
- [ ] Every answer the check advises lets the import go on.
- [ ] An answer that names nothing in the file is refused by name.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
