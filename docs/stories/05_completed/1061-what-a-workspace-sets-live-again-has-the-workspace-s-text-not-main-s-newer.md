# 1061 — What a workspace sets live again has the workspace's text, not Main's newer

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1051

## Story

As an editor, I want a page I took down and set to go live again in my workspace to hold the text it had there, so that a change in Main doesn't take its place without a word.

## Context

Found by the sequences of `938` on the branch of `1055`, 2026-12-29. Replayed on SQLite, and the same with and without the fix of `1055`.

**Pages and Library:** `Main: unpublish Deep`, `one workspace: unpublish Deep`, `Main: change Deep`, `Main: publish Deep`, `one workspace: publish Deep`. The workspace then has and serves Main's new text, where the rule expects what it had.

`#publishInWorkspace` (`packages/data/src/repositories/documents.ts`) uses Main's newest text where the workspace has none of its own. `1051` mended the same for the name, which is now read from the version the workspace began from. The name and the text must not come from two versions.

To settle first: whether the workspace should keep its version, as 1051 decided of the name, or whether the rule is wrong.

## Acceptance criteria

- [x] A test keeps it. It passed from the start: `1051` had mended it before this was picked up.
- [x] The name, the text and the languages of what is set live again come from one version, as `docs/workspaces.md` says.
- [x] Where Main has changed it since, the publish asks as it does of any item changed in both.
- [x] The sequence is kept by name and passes for pages and the Library.
- [x] No operation is added, so nothing else joins the pairs and sequences of 938.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**It no longer fails: `1051` mended it.** The workspace had *Changed 1: Deep*, which is Main's new name over the workspace's own text. The text was read from the version the workspace began from already, and only the name wasn't. It was found on a branch without `1051`. With both joined, the steps as filed and as first found pass, for pages and the Library, so no failing test was committed.

**The workspace keeps its version,** as `1051` decided of the name. `tests/workspace-keeps-its-text.test.ts` holds the name, the text and what is live there to one version, and the same in one language and in every language of a page.

**What the publish asks.** Where only Main changed the text, nothing: Main's is live already, and the workspace changed none of it, so it stays. Where the workspace changed it too, it is a conflict. Where Main has a newer draft, the publish asks before that goes live.

**Kept** as *down, taken down there, changed and published in Main, then set to go live* and *changed in another, down, taken down there, the other published, then set to go live*.

**Operations of `938`:** none is new. Nothing changed for people running a site, so there is no release note of its own.

**Runs,** 2026-12-29: its own tests, the kept sequences and the undo, revert, replace and workspace files on SQLite and Postgres; the pairs all on SQLite, and those of a workspace, and of pages and the Library across, on Postgres. Five minutes of sequences on each found nothing of this story's.
