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

- [ ] A test shows each fault first, committed failing.
- [ ] The name, the text and the languages of what is set live again come from one version, as `docs/workspaces.md` says.
- [ ] Where Main has changed it since, the publish asks as it does of any item changed in both.
- [ ] The sequence is kept by name and passes for pages and the Library.
- [ ] No operation is added, so nothing else joins the pairs and sequences of 938.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
