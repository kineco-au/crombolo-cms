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

- [x] A test shows each fault first, committed failing.
- [x] Each is settled as a fault or as a rule of the test’s that was wrong, with why written here.
- [x] A workspace shows and publishes what it has of an item, or asks about it as a conflict, for each that is a fault.
- [x] Each is kept by name among the sequences.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed** (`tests/workspace-keeps-its-text.test.ts`: 4 of 10 failed, those of items never live and items down in Main, for pages and the Library). One fault and two wrong rules:

- **Taken down in the workspace, changed in Main, set to go live (the first and third): a fault.** `#publishInWorkspace` named its event after Main's newest version where the workspace had none of its own. It takes the version the workspace began from.
- **`unpublish Below`, then binning and undoing Target (the second): the test's rule was wrong.** Undoing Target made the rules forget that Below had been taken down before Main renamed it. Only Main changed the name, so the publish is right to leave Main's. An undo now leaves what is below as its own steps left it (`dropBase`, `tests/support/operation-sequences.ts`).
- **Spare, changed in both (the fourth): the test's rule was wrong.** It was asked about at the first publish and answered with the workspace's, and that publish was refused for something else. The answer still held at the second. The rules count it as asked while Main's item is unchanged (`goLive`, `tests/support/operation-pairs.ts`).

**Operations** (`938`): none is added. The sequences are kept as *never live, taken down there, changed in Main, then set to go live*, *down, taken down there, changed in Main, then set to go live*, *taken down, and what it was moved into binned and undone* and *changed in both, and asked about by a publish that was refused*.
