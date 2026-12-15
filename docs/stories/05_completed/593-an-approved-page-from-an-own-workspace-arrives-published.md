# 593 — An approved page from a person's own workspace arrives published

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 397, 413

## Story

As a host that applies each announced change to a serving copy, I want the change an
approval passes on to hold the page as it was published, so that a page an editor
published from their own workspace and an approver let through goes live there, not as a
draft.

## Context

Found by a host on 2026-12-14, on a running site, by a run that repeats.

With `CROMBOLO_WORKSPACES_REQUIRED`, an editor's publish of a page under a workflow merges
that page alone into Shared as a draft (`397`), recording a change of kind `merge`
(`Published "<page>"`, finished, one page), and sends the request. When it is approved,
`passOnApproval` (`413`) finds that merge as the editor's newest change holding the page
and raises `Crombolo.ChangePublished` naming it, with `ApprovedBy` and `From:
"own-workspace"`.

But the merge's change holds the page as the merge left it: a draft. The approval's
publish is recorded nowhere in it. A host that takes the change
(`changes/{id}/bundle`) and applies it to the serving copy, as `docs/changes.md` says to,
applies a draft: the page is saved there, not published. And since the serving copy now
holds that change's key, nothing about the page is left to promote either: it stays a
draft there until someone edits and publishes it again.

Seen (2026-12-14): the event named the merge change; the bundle staged and merged cleanly
on the serving copy; the page there read `Draft` five minutes later, and still did. The same
on every run.

Story 413's test for this case (`tests/approvals.test.ts`, "from a person's own
workspace…") checks the announcement only, not what the change holds.

`docs/workflows.md` already promises the outcome: "What goes live is the version approved,
so what is sent is what is published."

## What the code shows

Read 2026-12-15, not run.

- `passOnApproval` (`packages/server/src/content-events.ts`) finds the editor's newest
  change holding the page (`ChangeRepository.closeHolding`), closes it if open, keeps an
  approval's times in it (`scheduleIn`), and announces it. Nothing records the approval's
  publish or take-down in any change.
- A change holds a page at an event (`content_transfer_change.event_id`), and its bundle
  reads the page as of that event (`stateOf` in `change-transfer.ts`), `published`
  included. A direct edit's own publish records the page after the publish
  (`publishedBy`), so its change holds it live. An approval's publish is the system's
  write, not a person's (`ownEdit`), so nothing records it.
- So it is wider than the merge. **A direct edit in Shared, approved, is the same:**
  `closeHolding` closes the editor's open change without reading the page again, so it
  holds the last save, a draft. **A take-down** records no place (published → not), so a
  host keeps the page live. A timed approval's times are kept, so it alone works.
- Story 413's tests check the announcement and never the change's bundle.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **An approval records a change of its own.** Made by the editor, approved by the
   approver, holding what the approval did to the page: published, taken down, or its
   times. The editor's change stays as it was when it finished; nothing is rewritten after
   it closed, so a host that already took it can take the approval's too.
2. **Both are announced, in order,** in the approval's transaction: the editor's change
   (their content, a draft) then the approval's (from that draft to what the approval
   did, naming the approver and the workflow). A host taking announcements in order ends
   with the page as the approval left it.

## Plan

1. **A new source, `approval`,** beside `edit`, `merge`, `revert` (`ChangeSource` in
   `packages/data/src/repositories/changes.ts`; `change_kind` is `varchar(16)`, so no
   migration). Named `Approved "<page>"`, made by the editor, with the approver kept on
   the change, finished when made.
2. **`ChangeRepository.approvalOf(editor, approver, page, what)`** makes it in the
   transaction: the page recorded with `before_event_id` the editor's change's
   `event_id` for the page (or the page's event before the approval's when no change
   holds it), and `event_id` the event after the approval's write; for a take-down a
   `places/<key>` item, published then and not now; for a timed approval its
   `schedules/<key>` item, and `scheduleSetBy` names this change, so the publish that
   fires later names it too (`414`).
3. **`passOnApproval` announces two,** in order: the editor's change as it is announced
   now, less `approvedBy`; then the approval's, with `approvedBy`, `workflow`, `kind`
   (`unpublish` or `schedule` where it is one) and `from: "own-workspace"` where the
   editor's was a merge. Where no change of the editor's holds the page, the approval's
   alone. Its times stop being written into the editor's change.
4. **The changes list, the change screen and `crombolo changes`** show an approval's
   change as any other, its name saying so; reverting it undoes the approval's publish
   (the page back as it was) and leaves the editor's change standing.
5. **Tests** (`tests/approvals.test.ts`, both databases): for an own workspace's publish,
   a direct edit's, a take-down and a timed approval, each approval's announcements are
   the editor's change then the approval's, and each change's bundle, applied in order on
   a second site, leaves the page there as the approval left it: live, taken down, or
   scheduled. A host that took the editor's change before the approval takes the
   approval's alone. 413's existing tests are changed to expect two announcements.
6. **Docs:** `docs/workflows.md` and `docs/changes.md` say an approval passes on two
   changes and what each holds; the webhook's payload docs name the `approval` source;
   the release notes say hosts get a second `Crombolo.ChangePublished` per approval, and
   that approvals before the upgrade are not replayed.

**Upgrade note.** A host listening for `Crombolo.ChangePublished` gets two per approved
page from this release. One that takes each change it is told of, in order, needs nothing
more.

## Acceptance criteria

- [x] An editor's publish in their own workspace of a page under a workflow, once approved,
      raises `Crombolo.ChangePublished` naming a change whose bundle, applied on a second
      site, leaves the page published there
- [x] The same for an approved take-down (the page unpublished there) and a timed approval
      (the schedule set there)
- [x] The same for a direct edit in Shared approved, which holds a draft today too
- [x] Each approval announces the editor's change then the approval's own, in order; a
      host that took the editor's change earlier takes the approval's alone
- [x] `crombolo changes` lists an approval's change, and the page's History tab shows the
      approval (the back office has no screen of every change: its Merged list is of merges
      only); reverting it
      undoes the approval and leaves the editor's change
- [x] `docs/workflows.md` and `docs/changes.md` say which changes an approval announces and
      what each holds
