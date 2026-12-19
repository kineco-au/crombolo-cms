# 682 — A person's open workspaces get a new owner when their rights are taken away

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 665

## Story

As an administrator taking someone's rights away, I want to hand their open workspaces to someone who
can finish them, so that work in flight is neither stranded nor sent back at its last approval.

## Context

A workspace sent for approval merges as its sender (story `665`). If the sender loses a permission
while it waits, the last approval finds it and sends the whole workspace back ("Approved, but <sender>
can no longer make all of its changes: …"), after every approver's time was spent. Decided
2026-12-19: resolve it where the rights are changed instead.

## Decisions

Taken 2026-12-19:

- **All of the person's open workspaces** are covered, sent for approval or not.
- **When an administrator saves a change that takes rights away** (a user's groups, a group's
  permissions, start pages or languages, disabling a user), every open workspace the person owns is
  listed, and the administrator searches for one person and gives them all of them at once
  (decided 2026-12-19, artboard 21). Only people who could make every change in all of them are
  found. *Reassign workspaces* saves the change to their rights and hands each over at once: the owner, and for one waiting, the request's sender, whose rights
  its merge then uses. Audited, and the new owner is told.
- **A new owner must be given** (decided 2026-12-19): the workspaces can't be left with their owner.
  Cancel keeps the rights as they were. An administrator can always be picked, so there is always
  someone to give them to.
- **Changes made elsewhere** (a sign-in service updating groups) have nobody to ask: `665`'s check
  at the last approval stays as the safety net.
- **The screen is drawn and approved before building.**

**Design:** Artboard 21 approved 2026-12-19. Words: "<owner>'s workspaces need a new owner", "New owner", "Search people", "Reassign workspaces", "Cancel".

## Acceptance criteria

- [x] Each route that takes rights away answers, before saving, which open workspaces it would
      strand and who may take each over; saving with new owners hands them over in the same change.
- [x] The back office asks in the user and group editors, as drawn.
- [x] `crombolo` commands that change a user's or group's rights refuse when they would strand a
      workspace unless given `--new-owner <user>`, who takes all of them.
- [x] Only people who could make every change in all of the workspaces are found or accepted.
- [x] Tests on both databases: a group's permission removed hands a waiting workspace over and its
      approval merges as the new owner; an open, unsent one
      changes owner; a refused new owner.
- [x] `docs/workspaces.md`, `docs/permissions.md`; release notes.

## Implementation

- **Checking:** `packages/server/src/workspace-handover.ts`. `createUserPorts`
  (`packages/server/src/adapters/users.ts`) wraps each rights-changing port method: the change is
  made in a transaction on ports built over it, with sign-outs, the page-permission cache and the
  declared group file held until it commits; each touched owner's rights are read inside it and
  their open, named workspaces checked with `mergeRefusals` (what their workflows approve
  included) and `fileRefusals`. One with a refusal it did not have before, or an owner who can no
  longer sign in, strands them all, and the change rolls back with `WorkspacesNeedNewOwner`
  unless a new owner was named; then each is handed over in the same transaction
  (`WorkspaceRepository.setOwner`, `WorkspaceRequestRepository.setSender` for a waiting one, an
  audit entry and a `workspace_handover` row, migration 144 `AddWorkspaceHandovers`).
- **Routes:** the Management API's `PUT user/{id}`, `POST user/disable`, `POST user/set-user-groups`,
  `PUT user-group/{id}`, `DELETE user-group/{id}`, `DELETE user-group` and
  `DELETE user-group/{id}/users` answer 409 `NeedsNewOwner` with `owners` (each with its
  workspaces and `candidates`) and take `Crombolo-New-Owner`; the remote protocol's
  `PATCH users/{key}` and `PATCH user-groups/{alias}` take `newOwner`.
- **Back office:** `handover-prompt.js` / `handover-prompt-model.js`, a response interceptor on
  the Management API client as 669's covered prompt, so no fork change: a refused save opens
  the dialog, one per stranded owner, and *Reassign workspaces* sends the same request again
  naming them. The Inbox has a *Workspaces* pill for handovers (`inbox-model.js`,
  `inbox-item.js`), with *Open workspace* and *Mark as read*
  (`POST crombolo/api/inbox/handovers/{id}/read`).
- **Command line:** `--new-owner <user>` on `users update`, `users disable`, `users groups update`
  and `users groups remove`; `crombolo inbox --kind handover`. A file-field change to a group
  (sections, permissions, languages) is tried in a transaction first, rolled back, and only the
  handover kept before the file is written and applied as before.
- **Tests:** `tests/workspace-handover.test.ts` (both databases), `tests/workspace-handover-cli.test.ts`,
  `tests/handover-prompt.test.ts`, `tests/browser/workspace-handover.browser.ts` (written, not run).

### Decisions taken while building

- A workspace is stranded only when the change gives it a refusal it did not have, or its owner
  can no longer sign in; then all that owner's open workspaces are listed and handed over.
- A person's own unnamed workspace is left out (story 670 removes them).
- Changes from sign-in sync or a directory (`users.managedBy`, `groups.managedBy`) are not asked.
- Several owners stranded by one change are asked one dialog at a time, and the header carries
  `owner=person` pairs; the command line's one `--new-owner` takes everyone's.
- Candidates are people who can sign in, are not API users and are not themselves stranded.
- The old owner is not kept as a member.
- The new owner is told by a new Inbox kind, `handover`, under a *Workspaces* pill.
- Deleting a user is not covered: only someone who never signed in can be deleted, so they own
  nothing.
- `crombolo inbox read` does not mark handovers read.

### Words beyond the approved ones

- Back office: *Workspaces* (Inbox pill), *Workspace* (its kind), "From <name>", *Open workspace*
  and *Mark as read* (words the Inbox already uses), "People" (the list's accessible name), and
  the board's states *Waiting for approval*, *Open*, *Sent back*.
- Refusals: "There is nobody called "<who>".", "<name> could not make every change in <owner>'s
  workspaces.", "The new owner was refused" (problem title).
- Command line: "Nothing was changed. <owner>'s workspaces need a new owner: "<name>" (<state>), …"
  with the hint "Give --new-owner <user>, who takes all of them: <e-mail addresses>."; the flag
  summaries; the inbox line "<workspace>  yours now, from <name>, <when>".
- Audit: "Reassigned from <owner> to <new owner>[, with its request for approval]".

### Differences from the board

- *Cancel* sits before *Reassign workspaces*, as in every other back-office dialog; the board
  has them the other way round.
