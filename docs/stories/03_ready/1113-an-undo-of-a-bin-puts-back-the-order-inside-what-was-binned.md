# 1113 — An undo of a bin puts back the order inside what was binned

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want the pages inside one I bring back to be in the order I left them, so that an undo leaves the site as it was.

## Context

Found on 2026-12-30 by the random sequences (`938`), on one site alone, while `1075` to `1077` were built.

`pages`: `Main: bin Item`, `Main: sort Newer`, `Main: undo step 1`. The order inside Item isn't put back (seed 314187545). `1071` and `1084` mended the order of what an undo puts back beside its siblings; this is the order beneath it.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Acceptance criteria

- [ ] A test shows each fault first.
- [ ] The sequence is kept in `tests/support/operation-sequences-kept.ts` and passes for pages, media and Library items, on SQLite and Postgres.
- [ ] An undo of a bin, of a deletion and of a move puts what was beneath the item in the order it had, whatever was sorted elsewhere since.
- [ ] Where something beneath it was sorted on purpose since the bin, in Main or by a workspace published since, that order stands, and the undo says so.
- [ ] No new `crombolo` command: it mends ones there are. No operation added to the pairs and sequences of `938`, but the sequences kept.
- [ ] Release notes.
