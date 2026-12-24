# 790 — A release puts workspaces together

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 787, 788, 789, 794

## Story

As someone releasing several pieces of work, I want to say which workspaces go together, so that they are
reviewed apart and go live as one, or not at all.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24.

Several workspaces can be published as one today, all or none (`crombolo workspace publish "A,B"`), where no workflow covers any of them. Nothing says beforehand that
they belong together, shows what they are waiting for, or lets ones that need approval join in.

A shared time was considered as the link and declined: two unrelated workspaces set for the same minute
would stand or fall together.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **It is called a release.** *Launch* and *group* were offered and not chosen.
2. **Anyone who may open a workspace makes one; whoever may publish a workspace adds it and takes it out,**
   and an administrator always may. Publishing or scheduling the release needs the right to publish every
   workspace in it. Anyone working in a workspace adding it, and one person running each release, were
   offered and not chosen.
3. **Taking a workspace out of a scheduled release leaves the rest scheduled,** and the confirmation says
   so. The rest are tried out together again at once. Unscheduling the release, and refusing while it is
   scheduled, were offered and not chosen.
4. **Releases have a top-level tab, *Releases*, last in the row, always shown** where workspaces are on
   (taken with story `791`). Shown only once used, and tabs on the Workspaces page, were offered and not
   chosen.
5. **A conflict between its workspaces is settled as they are put together,** both values side by side, as
   the release is made or a workspace added. The value picked is written into the other workspace, which
   **needs approval again** if it was approved. The release keeping the choice, with both still approved,
   was offered and not chosen.

Settled by other stories:

- **At its time, the rights, a blocked release and one that is late** are as a workspace's (story `788`),
  for the whole release: one workspace that can't be published stops all of it, and is named.
- **What clashes with others scheduled,** and a change in its way, are as a workspace's (story `789`).
- **Who sees what** (story `784`): someone who may not open a workspace in it sees whose it is, not its
  name.

Taken as defaults, not asked:

- **A name and nothing else.** Two open releases do not share a name.
- **A workspace needing no approval** is in it as that. Nobody has to say it is finished: whoever publishes
  the release does.
- **Adding to a scheduled release** takes only a workspace that could be published now, tried out with the
  rest. Anything else is refused until the release is unscheduled.
- **A workspace is read-only while its release is scheduled,** as one scheduled alone is.
- **A time on a request** (story `787`) is not offered in a release, and one already there goes as it is
  added, after asking. One already scheduled alone is unscheduled the same way.
- **A conflict can be left for later.** The release is made, and is not ready until it is settled. One that
  comes up later, as a workspace goes on being changed, is settled on the release's page the same way.
- **Nothing is written until *Create* or *Add*.** Cancelled, no workspace has changed.
- **Picking a value needs the right to change the other workspace.** Without it that value can't be picked.
- **Taken out later,** a workspace keeps the value it was given.
- **One waiting for approval** that is settled so is treated as one changed while it waits, as today.
- **Published, it is kept** with its change. Deleted, its workspaces are left as they are. One whose last
  workspace is taken out, discarded or deleted stays, empty.
- **Undoing it** is undoing its change (story `353`), all of it.

## Proposed

- **A release has a name and the workspaces in it.** A workspace is in one at most.
- **Each workspace keeps its own people, review and approvals.** One sent back is sent back alone.
- **A workspace in a release waits once approved** (story `787`), with nothing asked at the send, and is
  not published alone until it is taken out.
- **The release says what it is waiting for,** workspace by workspace.
- **Ready when each is approved or needs no approval.** Then it is published now or scheduled: all or
  none, as one change.
- **A late workspace holds the release** until someone takes it out.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 45 and 47.

- *New release* is a view in the *Releases* tab, not a dialog: a name, and the workspaces the person may
  publish, to tick. One in another release says "In release <name>" and can't be ticked. None need be.
  *Create* opens the release; with none ticked it says "No workspaces". A name in use: "<name> is already
  used".
- *Add workspace* on a release lists the same. A workspace's own page has *Add to release*, and in one says
  "In release <name>" with *Take out*.
- A release says "Waiting for <n> workspaces", *Ready* or *Scheduled*, and each workspace in it
  *Approved*, "Waiting for <stage>" or *No approval needed*, with *Take out*.
- *Publish* offers *Now* or *At a scheduled time*, as a workspace's does. *Schedule*, beside it, goes
  straight to the time.
- Taken out while scheduled: "<n> workspaces stay scheduled for <date>."
- As two that clash are ticked, "<n> conflict", the item and field, and each value with whose it is. Picking
  one says "<other workspace> will need approval again", where it was approved. *Add workspace* and *Add to
  release* do the same.
- One left, or that comes up later: "<workspace> and <workspace> both change <item>: <field>" on the
  release, with *Settle*.

## Acceptance criteria

- [ ] A release is made, named, renamed and deleted, and workspaces added and taken out, by those decision
      2 names and refused to anyone else, in the back office, the API and the command line. A workspace in
      one release is refused by another, saying which to those who may see it.
- [x] A release is made with its workspaces in one step, all or none: one that can't be added makes no
      release. `crombolo release new <name> --add <workspaces>` does the same.
- [x] It says, for each workspace, what it waits for, to each person as far as they may see.
- [x] A workspace in a release is approved and waiting after its last approval, and is refused a publish
      of its own, by every way there is of publishing one, saying which release it is in.
- [x] One sent back or withdrawn leaves the others as they are, and the release not ready.
- [x] A ready release is published as one change, all or none; one not ready is refused, naming what it
      waits for. A server stopped halfway leaves all of it or none.
- [x] It is scheduled, given a new time and unscheduled as a workspace is; at its time all of it is
      published or none, and it says why.
- [x] Taken out of a scheduled release, a workspace is as it was before, the rest stay scheduled, and are
      tried out again within five minutes.
- [x] Two workspaces changing the same field are named as a release is made with them or one is added, and
      settled there by picking a value. The other workspace then holds that value, needs approval again
      if it was approved, and the picked one is untouched.
- [ ] Left unsettled, or come up later, it holds the release: not ready, refused a publish and a schedule,
      and settled on its page. Cancelling changes nothing.
- [x] `crombolo release new` and `add` name each conflict and take the answers (`--take <workspace>`);
      without them the release is made and says it waits for them. `--dry-run` names them and writes
      nothing.
- [x] Two releases at one time are published apart, and one failing leaves the other published.
- [x] `Crombolo.WorkspacePublished` is raised for each workspace as today. Events for a release made,
      changed, scheduled (with its time and its workspaces' keys, again when the time changes),
      unscheduled, can't be published, published and not published, each in `docs/webhooks.md`.
- [x] The Management API and the remote protocol have each operation.
- [x] The *Releases* tab is a section of its own, given by user group. At the upgrade each group that has
      *Workspaces* has it.
- [ ] **The command line:** `crombolo release new`, `list`, `show`, `rename`, `add`, `remove`, `settle`
      (with `--take`), `publish` (with `--at` and `--dry-run`), `unschedule` and `delete`, with `--profile` and `-o json`. `cli:spec`
      updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test of a release made, waited for and published,
      `docs/workspaces.md`, `docs/workflows.md`, `docs/permissions.md`, a walkthrough as approved, release
      notes.

## Notes

- Publishing several as one, with its plan, its conflicts and one change for all, is there. This adds what
  comes before it.
- New tables, so a migration that only adds.
- The right to publish several is each workspace's own (story `650`).

## Implementation

How it works is in [`docs/workspaces.md`](../../workspaces.md#releases-story-790), "Releases".

- **Rows:** `workspace_release`, and `release_id` and `release_added_at` on `workspace` (migration 168, `AddWorkspaceReleases`).
- **Server:** `releases.ts` (the rules and the timer's part), `release-routes.ts`, `workspace-give.ts` (a value written into the
  other workspace), and the refusal of a workspace published alone in `workspace-merge-run.ts`.
- **Command line:** `packages/cli/src/commands/release/`.
- **Back office:** `releases-section.js`, `release-parts.js`, `releases-model.js`, `releases-client.js` and `releases-state.js`. The list
  is plain: story `791` puts what is scheduled before it.
- **Tests:** `releases.test.ts`, `releases-scheduled.test.ts`, `releases-cli.test.ts`, `releases-model.test.ts` and
  `browser/releases.browser.ts`.

Choices made where the story left them open:

- **A release not published at its time** keeps its reason, and its workspaces can be changed again. A workspace scheduled alone stays read only.
- **A scheduled release is not deleted or settled** until it is unscheduled.
- **Turning a workflow off** leaves a workspace waiting in a release approved, not published.
- **A conflict in what can't be written so,** such as a page one deletes, is said and settled in the workspaces.

Not shown yet, so not ticked: what is seen in the back office (its browser test is written and has not been run), `--profile` against a hosted site, and the
tests on Postgres.
