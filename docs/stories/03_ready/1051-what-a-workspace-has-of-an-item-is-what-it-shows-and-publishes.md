# 1051 — What a workspace has of an item is what it shows and publishes

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** 1015, 1039

## Story

As an editor, I want my workspace to keep what I have there, so that a change in Main doesn’t take its place without a word.

## Context

Found 2026-12-29 by the sequences of `938` on the branch of `1015`. Not yet looked into: one may be a rule of the test’s.

- **Library, seed 329498924, and pages, seed 329490986:** a workspace takes an item down, Main changes it, and the workspace brings it back. It then shows Main’s new text. One that was live in Main comes back right, tried by hand, which leaves items that were never live or are in Main’s bin.
- **Pages, seed 329490100:** `one workspace: unpublish Below`, `Main: move Below`, `one workspace: bin Target`, `one workspace: undo Target`, `Main: change Below`. The publish leaves Main’s new name.
- **Pages,** from the branch of `1017`, seen once: `one workspace: unpublish Down`, `Main: change Down`, `one workspace: publish Down`. The workspace shows and serves Main’s new name.
- **Media,** the same: `another: change Spare`, `another: bin Deep`, `one workspace: delete Deep`, `another: go live`, `one workspace: change Spare`, `Main: undo step 4`, `one workspace: go live`, `Main: delete Below`. Spare was changed in both and nothing was asked.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] Each is settled as a fault or as a rule of the test’s that was wrong, with why written here.
- [ ] A workspace shows and publishes what it has of an item, or asks about it as a conflict, for each that is a fault.
- [ ] Each is kept by name among the sequences.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
