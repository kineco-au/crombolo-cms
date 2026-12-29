# 1055 — Publishing a page beneath one that is down in Main says so

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1017, 1039

## Story

As an editor, I want to be told when what I publish can’t be seen yet, so that I don’t think it is live.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1017`. Not yet looked into: it may be a rule of the test’s.

**Pages:** `Main: unpublish Above`, `one workspace: unpublish Item`, `one workspace: publish Item`. The publish says it is done, though what Item is in isn’t live.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] It is settled as a fault or as a rule of the test’s that was wrong, with why written here.
- [x] If it is a fault, a page published in a workspace beneath one that is down is answered as it is in Main.
- [x] It is kept by name among the sequences.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**The steps as found are a rule of the test's that was wrong.** Main has Item live beneath Above, which is down. The workspace took Item down and brought it back, so it is again as Main has it, and publishing the workspace changes nothing. Refusing it would leave no way to take back one's own taking down but to undo every
other change to the page. `793` decided it so: bringing back "undoes a take-down made there too". The rule (`publish` in `tests/support/operations.ts`) now refuses it only where Main doesn't have the page live.

**A fault beside it, found by trying more of the same.** Taken down in the workspace, and then in Main too, the page was said to be brought back, and the publish left it down. Beneath a page that is down it wasn't refused either. `bringBack` (`packages/data/src/repositories/documents.ts`) compared with Main as it was when the
workspace first touched the page. It now asks how Main has it: the page goes live with the workspace, after the question the publish already had for this (*was unpublished in Main since*), or is refused beneath one that is down, as in Main. The same in each language, and for Library items.

**What the failing tests showed** (`tests/workspace-brought-back-in-both.test.ts`): three of four failed, the page and the Library item down after the publish, and *done* where it should be refused. The fourth holds the steps as found.

2,873 sequences of three or four steps that take down, publish, move and bin, in Main and a workspace, then break no rule on SQLite. **Kept** as *taken down and brought back beneath what Main has taken down*.

**Runs,** 2026-12-29: its own tests on SQLite and Postgres (five of its six fail on SQLite without the fix), with the pairs and the workspace's merge and undo files.
