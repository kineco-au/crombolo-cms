# 1121 — At the upgrade each person’s drafts in Main move into a workspace of their own

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1114

## Story

As an editor, I want the work I had saved and not published to be waiting for me after the upgrade, so that nothing I wrote is lost and none of it goes live unasked.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

Design board, approved by the maintainer 2026-12-30: <https://claude.ai/artifact/Fa4y7vGKDpJhddPk1u7YYW>, artboard 12.

**Decided by the maintainer, 2026-12-30:** at the upgrade each person's drafts move into a workspace of their own. Each person publishes theirs, goes on in it or discards it.

A draft here is a newer version saved over a live page, or over any other item that has one. A page that is not live, never published or taken down, has one version and stays in Main as it is.

## Acceptance criteria

- [ ] A migration with `release: '0.118.0'` moves every draft in Main into a workspace of whoever saved it last, one workspace for each person, named for what it is. It is undone wherever the tests rewind one.
- [ ] After it Main holds no draft, on SQLite and Postgres, and what is live is what was live.
- [ ] Each item in such a workspace compares to Main as the draft did, in each language, and publishing the workspace gives what publishing the draft would have.
- [ ] The drafts of someone no longer on the site go into one workspace of an administrator's, which says whose they were.
- [ ] A draft a time waits on goes with its time (`1122`), not here.
- [ ] A site with no drafts gets no workspace.
- [ ] Each person who had drafts is told once, as they next sign in, where they are, and can open the workspace from there.
- [ ] `crombolo upgrade --dry-run` says how many drafts move and into how many workspaces.
- [ ] The trial of an upgraded site (`954`) has drafts of two people and of one who left.
- [ ] No new `crombolo` command: `crombolo upgrade` does it, and `crombolo workspace list` shows them. No operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes, heading *Upgrading*, and the migration listed.
