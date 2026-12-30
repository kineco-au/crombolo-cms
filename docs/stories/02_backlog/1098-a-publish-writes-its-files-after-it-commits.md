# 1098 — A publish writes its files after it commits

**Epic:** R — Architecture and reliability · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1097

## Story

As an editor, I want a publish that is stopped to have happened or not, with nothing to put back by hand, so that what the site says was published is what is live.

## Context

Part 5 of [`docs/proposals/one-place-for-each-rule.md`](../../proposals/one-place-for-each-rule.md). A workspace's publish writes its files before it commits, so that a file that can't be written fails the publish. A note in that transaction would be gone with it if the server stopped first, which is why the note is a file on disk (`publish-journal.ts`, `788` and `1000`).

**Decided by the maintainer, 2026-12-30:**

1. A publish writes its files after it commits (`1098`), not a note committed before it.
2. The journal is a table of its own, not rows of `key_value`.
3. All of it is in 0.118.0, the six notes that work today included (`1099`).

**The order from now on.** The new files are written under other names before the commit, where failing harms nothing. The commit writes the note in the journal of `1097`. The files are renamed into place after it. A server stopped after the commit leaves a publish that stands, and the next server finishes the renames. The media files of a published change are put live this way already (`960`).

An undo of a publish, and several workspaces published together, go the same way.

## Acceptance criteria

- [ ] A file that can't be written, on a full disk or one the server may not write, fails the publish with nothing changed, in the words it has now. The tests of `1000` pass, changed only where they name the order.
- [ ] A server stopped at each stop point before the commit leaves no trace: no note, no file under another name once a server has started.
- [ ] A server stopped at each stop point after the commit leaves the publish made. Its files are in place within a minute of another server that has them running.
- [ ] The same holds for the undo of a publish, and for workspaces published together, which are all published or none.
- [ ] A journal file left on disk by 0.117.0 is finished after the upgrade. Nothing writes one any more.
- [ ] A commit whose answer was lost is still told rightly (`madeAfterAll`), and comparing the files with the site's list during a publish records no change made outside the back office.
- [ ] Between the commit and the last rename no page is drawn with types the database hasn't: shown by a test that reads the site at that stop point.
- [ ] The pairs and the kept sequences of `938` and `1049` pass unchanged on SQLite and Postgres, a random run of twenty minutes on each finds nothing, and `bun run test:stops` for five minutes on each finds nothing.
- [ ] The large benchmark of `945` is no slower than `951` would notice.
- [ ] `docs/workspaces.md`, “Stopped halfway”, says the new order.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
