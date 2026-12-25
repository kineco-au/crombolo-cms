# 834 — A site bundle staged again keeps edits made in its workspace

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** to be decided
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

- [ ] There is a way to ask for it on `changes/from-site`, and what a staging does today stays what it does unasked.
- [ ] With it, a source's new staging is merged into its open workspace, measured from what that source staged there
      last. What was edited there since, and the bundle did not change, is kept.
- [ ] Where both changed the same thing, nothing in that workspace changes, and the answer is a `409` listing each
      conflict, so the caller can stage into another. All or nothing.
- [ ] What the source staged last and its new bundle no longer changes goes back to Main's, unless someone edited it
      there.
- [ ] A workspace that is locked, sent for approval, approved or scheduled is refused in the same way, saying which.
- [ ] The rights are those of staging into that workspace now: not somebody else's, unless it is shared to work in.
- [ ] The answer says whether it updated a workspace or opened one, and whether edits were kept.
- [ ] `check=true` says which it would be, and writes nothing.
- [ ] The source's base is still its last publish.
- [ ] `crombolo changes stage` has the same option, in a site's own folder and with `--profile`, with `--dry-run` and
      `-o json`, and a test runs it.
- [ ] It is in `docs/changes.md` and `docs/remote-protocol.md`, with tests on SQLite and Postgres and release notes.
