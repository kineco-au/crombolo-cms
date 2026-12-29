# 1056 — A copy made in a workspace holds what the workspace has

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1017, 1039

## Story

As an editor, I want a copy to hold what I see beneath the page I copy, so that nothing I didn’t copy is in it.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1017`: seen once, on an earlier commit, and not tried again.

**Pages:** `one workspace: copy Members`, `Main: move Members`, `one workspace: copy Target`. Something extra is there.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] It is tried again on `main` first, and settled as a fault or as a rule of the test’s that was wrong, with why written here.
- [x] If it is a fault, a copy holds what the workspace shows beneath the page, and nothing else, for pages and Library folders.
- [x] It is kept by name among the sequences.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**It fails still, and the test's rule was wrong.** The workspace copies Members into Target, Main moves Members into Target, and the workspace copies Target. Target then shows two pages called Members, and its copy holds a copy of each: what the workspace shows, and nothing else. The rule (`matched` in
`tests/support/operations.ts`) looked for each page's copy by name and text and took the same copy for both, so the other was *something else*. It now takes each copy once.

`tests/operation-rules.test.ts` puts one page too many into a copy to show that the rule still finds it.

A Library folder isn't copied, in Main or in a workspace, so there is nothing to try there. A Library item has nothing below it; copied in the workspace beside one that Main moved or copied to the same folder, it is right.

**Kept** as *copied into what Main moves the same into, and that copied*. No change to the site.

**Runs,** 2026-12-29: the kept sequence and `tests/operation-rules.test.ts` on SQLite and Postgres.

Nothing changed for people running a site, so there is no release note.
