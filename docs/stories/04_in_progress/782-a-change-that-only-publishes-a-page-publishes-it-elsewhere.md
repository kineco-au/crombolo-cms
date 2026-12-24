# 782 — A change that only publishes a page publishes it where it is taken

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 383, 593
**Release:** 0.110.0

## Story

As someone who publishes a page on one site and takes the change to another, I want the page published
there too, or to be told that it was not, so that what I made live is live everywhere it should be.

## Context

Reported on 0.109.0, December 2026, by people who host Crombolo: a change whose only effect is
publishing a page that holds a draft is sent to another site and merged there. That site answers 200
with `merged: []` and publishes nothing, and nobody is told. A lesser point: the site taking it asks
for the finding `publishes-shared-draft` to be accepted where the site it was made on did not.

## What reproduced

Tried between two sites over the remote protocol, each change staged and then merged, and applied in
one step. **The report is right, and wider than it says.**

| The page where the change is taken | Published by a merged workspace, or straight in Main | By a workspace not merged yet |
| --- | --- | --- |
| Never published, the same draft | **200, nothing published** | published, once the finding is accepted |
| Live, with the same newer draft | **200, nothing published** | **200, nothing published** |
| Published already | 200, nothing to do, not said | 200, nothing to do, not said |
| Another draft | **200, nothing published, no conflict** | never published: a conflict. Live before: **200, nothing published** |
| Not there | 409, naming the change it needs | made and published |

- **An approval's change was not affected**: story 593 records what it publishes.
- **Unpublishing a whole page was not affected**: a change records that a page was taken down.
- **The finding.** A workspace that publishes a draft Main holds is asked to accept it where it is
  made too. A publish straight in Main is not, as whoever publishes there sees the draft.

## Cause

A change bundle holds each page's state before and after. `published` in both is read from the page as
it stands when the bundle is made, not as it stood at each version, unless the change recorded the
page's place. Merges recorded one for a page taken down and approvals for a page published; a merge or
a person's own publish recorded none. So a change that only published said the page was published
before and after, with the same content: nothing to do. For a page live before with a newer draft, the
two states cannot tell a publish at all.

## Decisions

Taken as defaults:

1. **The bundle says it:** `publishes: { cultures }` on a page, read from the version the change left,
   which is a publish or is not. It is right for changes made before the upgrade, with no migration.
   Additive: 0.109.0 ignores it. For a page never published before, `before.published` is now
   false too, which 0.109.0 already acts on.
2. **Only what the change published is published:** the same content, in the languages it published.
   Another draft there is a conflict, as story 593 has it.
3. **A merge that changes nothing is still a merge**, 200, with `nothingToDo: true`: a refusal would break
   hosts that take a change twice.
4. **The finding is left as it is.** In one step a site accepts it itself, as story 593 decided, since the
   draft is exactly what the change published. Staged and then merged, whoever merges it is asked.

## Acceptance criteria

- [x] A test first shows it, over the remote protocol: a change that only publishes a page, taken by
      another site, publishes nothing there.
- [x] The page is published there and named in `merged`, whether it was live before or never, and
      whether a workspace or a person published it.
- [x] Only the languages the change published are published there.
- [x] Another draft there is a conflict, and the page stays as it is.
- [x] A page a workflow covers there waits for approval, and publishing needs the rights it did.
- [x] A change that only unpublishes a page does so there.
- [x] A merge that changes nothing says so, in the answer and from `crombolo workspace merge`.
- [x] A bundle made by 0.109.0 is still taken, and is told when it does nothing.
- [x] `docs/changes.md`, `docs/remote-protocol.md` and the release notes say so.

## Implementation

- **The bundle** (`ChangeBundlePage.publishes`, `packages/transfer/src/change-bundle.ts`): set as a change
  is exported, from the kind and languages of the version it left; for a workspace not merged yet from what
  it published, and for page edits since a point from what was published since.
- **Staging** (`stagePage`, `packages/server/src/change-transfer.ts`): the branch story 593 added for approvals
  takes any change that says it publishes. It goes through the workspace and its merge as before, so rights and
  workflows are asked as they were.
- **The answer:** `nothingToDo` on a merge's outcome (`workspace-merge-run.ts`), so on `PUT changes`, on
  the merge routes and in `crombolo workspace merge`, with `-o json` too. Words added, in the command line
  alone: "merged: it changed nothing in Main" and "it would change nothing in Main".
- **Tests:** `tests/change-transfer.test.ts` (each case above; 10 of its 13 failed before the fix, three
  for `nothingToDo` alone; the one on languages was not run against the old code, its set-up being wrong then), `tests/approvals.test.ts` (a covered page), `tests/workspace-cli.test.ts`, and
  `tests/integration/change-transfer.integration.ts` between two running sites. Rights were not given a test
  of their own here: `tests/merge-permissions.test.ts` still passes.

Found and left:

- A change that edits a page in languages as well as publishing it still publishes every language where it is
  taken, whichever were published where it was made: read in the code, not tried.
- One language of several unpublished is not carried by a change: read in the code, not tried.
- A change staged with a conflict on a page's publish can still be merged: it leaves the page out, and is held
  as applied. The answer now says `nothingToDo` when that was all it held.
- The back office says "merged into Main" for a merge that changed nothing.
