# 834 — A site bundle staged again keeps edits made in its workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.113.0
**Depends on:** —

## Story

As someone fixing a detail in a workspace a pipeline staged, I want the pipeline's next staging to keep my edits, so that
I don't lose work to a build I wasn't watching.

## Context

Asked for by people who host Crombolo, 2026-12-25. Checked in `docs/changes.md` and the code at 0.112.0:

- **`PUT changes/from-site`** stages a site bundle from a `source`, measured from that source's last publish. *Staging
  again from the same source replaces the workspace it staged before*: edits made there since are lost.
- **`PUT changes?stage&into=`** already merges a packed change three ways into a workspace that holds other work.
- **A workspace staged from a source** is replaced only by its owner or an administrator; anyone else's staging is put
  beside it (story `658`).

## Decided

Planned 2026-12-25 with the maintainer.

- **Only when asked:** `--keep-edits` on `crombolo changes stage`, and the same on `changes/from-site`. Without it the
  workspace is replaced, as today.
- **A conflict refuses the whole staging:** nothing in the workspace changes, and each conflict is listed.

## Plan

1. **What each staging wrote** is kept with the workspace, as the text to compare with: `change_source` already holds the
   bundle's items for a source (`sources.staged`). Whether that is enough is checked first.
2. **The comparison:** what the source staged last, the new bundle, and the workspace as it is now, item by item and
   field by field, all in one transaction.
3. **The option** on the request, the remote protocol and the command, with `check`.
4. **Docs and release notes.**

## Acceptance criteria

- [x] There is a way to ask for it on `changes/from-site`, and what a staging does today stays what it does unasked.
- [x] With it, a source's new staging is merged into its open workspace, measured from what that source staged there
      last. What was edited there since, and the bundle did not change, is kept.
- [x] Where both changed the same thing, nothing in that workspace changes, and the answer is a `409` listing each
      conflict, so the caller can stage into another. All or nothing.
- [x] What the source staged last and its new bundle no longer changes goes back to Main's, unless someone edited it
      there.
- [x] A workspace that is locked, sent for approval, approved or scheduled is refused in the same way, saying which.
- [x] The rights are those of staging into that workspace now: not somebody else's, unless it is shared to work in.
- [x] The answer says whether it updated a workspace or opened one, and whether edits were kept.
- [x] `check=true` says which it would be, and writes nothing.
- [x] The source's base is still its last publish.
- [x] `crombolo changes stage` has the same option, in a site's own folder and with `--profile`, with `--dry-run` and
      `-o json`, and a test runs it.
- [x] It is in `docs/changes.md` and `docs/remote-protocol.md`, with tests on SQLite and Postgres and release notes. (Postgres runs in CI.)

## Implementation

- **What was staged last** was already kept: `change_source_staged` holds the source's snapshot for each workspace. It now
  also holds which staged change it became, whether it pruned, and the order of its pages. No migration: a workspace staged
  before this is measured from the snapshot it has, but for the order of its pages, left as it is with a note.
- **The comparison** is `staging-again.ts`, over the linked workspaces' `reconcile` (story `730`), which learned what a
  source that no longer changes something takes back. `workspace-end.ts` reads a workspace for both.
- **One transaction** under the schema and tree locks. A refusal and `check` undo it. After writing, the workspace is
  read again: an edit that would be lost refuses it too.
- **Refused as well:** anything the site could not stage as it came, such as a page Main changed too that the workspace had
  not touched. On a page it holds already, Main's change is a note, settled in the workspace's conflicts.
- **A page the source no longer brings** stays, with a note, while an edit, a page made beneath it, a link to it or a
  comment needs it.
- **`into` naming no open workspace of the person's** opens one, as without the option, and leaves the earlier staging.
- **The command** looks for `staging-keeps-edits` first, and sends nothing to a site without it.
- **Gaps:** a staged workspace is locked until opened to work in, so a second `--keep-edits` before that is refused. A list
  of blocks is one field, so edits to different blocks conflict. A media file replaced under the same address is written
  just after the commit.
- **Left for CI:** Postgres.
