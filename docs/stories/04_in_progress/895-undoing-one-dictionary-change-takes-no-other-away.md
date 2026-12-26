# 895 — Undoing one dictionary change takes no other away

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 864

## Story

As someone undoing a change, I want only that change undone, so that nobody else's work goes with it.

## Context

Found by reading while building `864`, 2026-12-26; neither is reproduced yet. The maintainer asked for every bug found to be fixed in 0.116.0.

1. The dictionary's *Import* in the back office isn't recorded as a change. Undoing an earlier dictionary change afterwards takes the import away and says nothing.
2. Two people with open edits to one file at the same time: each edit is kept as the whole text before and after, so undoing one can take part of the other.

## Acceptance criteria

- [ ] A test shows each first, or the story says why it isn't one.
- [ ] An import in the back office is one change of its own, as `crombolo dictionary import` is since `864`, and can be undone.
- [ ] Undoing a change to a file that somebody else has changed since, or during, never takes theirs: it is refused, naming the change in the way, as a later change
      to the same file is refused today.
- [ ] The same for every file a change can hold, not only the dictionary.
- [ ] No new command. The docs say so, with tests on SQLite and Postgres and release notes.
