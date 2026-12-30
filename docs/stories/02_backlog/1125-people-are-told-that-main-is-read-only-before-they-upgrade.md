# 1125 — People are told that Main is read only before they upgrade

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.118.0
**Depends on:** 1118, 1119, 1123

## Story

As someone who runs or edits a site, I want to know before the upgrade that Main no longer takes a change directly, so that the first day on it isn't spent looking for Save.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

It takes things away, so it is said first and plainly. The words of guides and walkthroughs are approved by the maintainer before they are written into files.

## Acceptance criteria

- [ ] The release notes of 0.118.0 open with it: Main is read only and how a change is made now; where each person's drafts are; where a page's times went; the flags that are refused and what to write instead; what an API client must change.
- [ ] Every guide, walkthrough and template that edits or publishes in Main does it in a workspace, and `bun run generate` is clean.
- [ ] `docs/workspaces.md` opens with the rule, and no doc at the root of `docs/` describes a site that works in Main.
- [ ] The demo sites and the scaffolds work this way out of the box, shown by their tests.
- [ ] People who host are told when the release is announced, ahead of upgrading: what changes for their sites' editors and for scripts that call `crombolo`.
- [ ] The quick fix, start to finish, is counted in clicks and written in the story. If it is more than five, what would shorten it is put to the maintainer.
- [ ] No new `crombolo` command and no operation added: it is words.
