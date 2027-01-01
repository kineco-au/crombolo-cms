# 1125 — People are told that Main is read only before they upgrade

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.118.0
**Depends on:** 1118, 1119, 1123, 1149

## Story

As someone who runs or edits a site, I want to know before the upgrade that Main no longer takes a change directly, so that the first day on it isn't spent looking for Save.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), accepted by the maintainer 2026-12-30: what a workspace can hold is read only in Main, and Main changes in one way, a workspace is published. Built before `1087`.

It takes things away, so it is said first and plainly. The words of guides and walkthroughs are approved by the maintainer before they are written into files.

## Plan

**What is so today.** The guides and walkthroughs are pages of the demo site, in `sites/crombolo-demo/content/pages/home/documentation/` and `…/walkthroughs/`, with their text and a Spanish copy in `sites/crombolo-demo/docs/`. About 25 of those page files speak of publishing. `docs/workspaces.md` opens by saying workspaces can be turned off. `docs/adding-a-page.md`, `docs/building-a-site-from-the-cli.md`, `docs/operations.md`, `docs/permissions.md`, `docs/configuration.md` and `docs/mcp.md` describe work done in Main.

**Who writes what.** `1120` changes commands: every example, script, template and seed that uses `--publish` or `--to-main`, and the test that finds one. This story changes prose: what a person does on a screen, and the rule. Each story before this one writes its own line in the release notes. This one puts them in order under one opening.

1. **The words first,** in one page for the maintainer: the opening of the release notes, the note to people who host, and each guide and walkthrough before and after. Nothing is written into a file until they are approved.
2. **The release notes** in the order of the first criterion. They say what a change is and what a workspace is, in the words of `1147`, and that a change staged from another site is now under changes and not workspaces (`1149`).
3. **The docs at the root.** “Which place takes what” in `docs/workspaces.md` moves to its start, as `1119` leaves it.
4. **Guides and walkthroughs,** English and Spanish, with new pictures where a screen has changed. *When the usual way won't do* and *Go back and plan ahead* change most: they are about a page's own times and publishing in Main.
5. **The demo sites and scaffolds:** what `crombolo init` writes, and its guide for agents, name a workspace.
6. **The announcement,** a draft in the report of the story. The maintainer sends it.

**The quick fix, counted** from the approved screens, on a live page: *Edit in workspace*, *New workspace*, the change, *Save*, *Publish…* in the message, *Publish* in *Scheduling*. Five clicks beside the change, so there is nothing to put to the maintainer. Today it is one. It is counted again on the built screens. Taking a live page down is two: *Unpublish…*, then *Unpublish* in *Scheduling*, and leaves no workspace (`1118`).

**Tests:** `walkthrough.test.tsx` and `agents-guide.test.ts`, the demo sites' and scaffolds' own, and the check of `1120` for old flags.

**What may break.** A walkthrough on the public site is read by people still on 0.117.0: the pages go out with the release, not before.

**Order and size.** M, not S, most of it reading and pictures. Last of the set, after `1138` too, which has a walkthrough of its own.

**Left by `1114`** (2026-12-31): the walkthroughs *Send for approval* and *Set up approvals, in the back office*, English and Spanish, tell the reader to use *Save as new workspace*, and `covered-prompt.jpg` on `/features/history` shows a dialog that is gone. The new words are approved by the maintainer before they are written in.

## Acceptance criteria

- [ ] The release notes, under *Upgrading*, say first that a site with `CROMBOLO_WORKSPACES=false` won't start until it is removed (`1114`).
- [ ] The release notes of 0.118.0 open with it: Main is read only and how a change is made now; where each person's drafts are; where a page's times went; where changes with no workspace are listed; the flags that are refused and what to write instead; what an API client must change.
- [ ] Every guide, walkthrough and template that edits or publishes in Main does it in a workspace, and `bun run generate` is clean.
- [ ] `docs/workspaces.md` opens with the rule, and no doc at the root of `docs/` describes a site that works in Main.
- [ ] The demo sites and the scaffolds work this way out of the box, shown by their tests.
- [ ] People who host are told when the release is announced, ahead of upgrading: what changes for their sites' editors and for scripts that call `crombolo`.
- [ ] The quick fix, start to finish, is counted in clicks and written in the story. If it is more than five, what would shorten it is put to the maintainer.
- [ ] No new `crombolo` command and no operation added: it is words.
