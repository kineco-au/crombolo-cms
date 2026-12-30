# Scheduled releases: a workspace merged at a time, and several together

**Status:** accepted, stories `787`–`792`; decisions open in each · **Date:** 2026-12-24

Let a workspace be scheduled: it waits, read-only, and is merged whole at its time. Let several be put in
a release, which is merged or scheduled as one, so that pieces of work reviewed apart go live together or
not at all. From the maintainer, in place of the proposal to combine workspaces, which is kept below as
an alternative that was declined. Changed the same day on three points from people who host Crombolo:
only what is approved is scheduled, a release is named and not a shared time, and a page's own schedule
stays. What is said of today is from the docs and the code, not tried.

## The problem

A launch is prepared in three workspaces. What can be done with them today:

| Way | What it gives | What it lacks |
|---|---|---|
| Merge them together (`POST /workspaces/merge`, `crombolo workspace merge "A,B"`) | All merged or none, as one change. A field two of them changed differently is a conflict | Now, not at a time. Refused where a workflow covers any of them: each is sent and approved apart, and merged at its own last approval |
| A time on each request for approval (story `664`) | Each page published at that time | Only pages wait. The merge is made at the last approval, so media, Library items, types, templates and code are live from then |
| A page's own *Schedule publish* | That page | One page |

**Only a page can wait in Main.** A page has a draft and a published version there, so a merge can write
the draft and leave the live page alone. A Library item has the same two states. Media, content types,
templates and code have one: whatever Main holds is live. So "merged now, live later" shows the old pages
with the new templates, types and images until the time, publishes the pages one by one, has no one
switch to call it off, and takes along whatever is edited in Main in between.

**The workspace is already the draft of everything.** What has to wait is the merge.

## The proposal

**An approved workspace can wait** (story `787`).

- The last approval merges a workspace, as today, unless its sender asked for it to be held or it is in
  a release.
- Held, it is approved and waiting: read-only and not merged. Whoever may merge it is told it is ready,
  and merges it or sets a time.
- Changing it needs approval again, a conflict settled later included, as its approvers have not seen
  the result.

**A workspace is scheduled** (story `788`).

- Only one that is approved, or that no workflow covers, is scheduled. *At a scheduled time* in the merge
  makes it wait. Nothing reaches Main until then.
- While it waits it is read-only, as one sent for approval is. Taking it off the schedule opens it again.
- At its time it is merged whole, in one transaction, as whoever scheduled it, on the rights they have
  then: pages, media, Library items, types and code, moves and deletes together.
- The time can be changed, and the schedule cancelled, by whoever may merge it.
- Two things scheduled for the same time are separate: one that cannot be merged does not stop the other.

**What is scheduled is checked when it is scheduled** (story `789`).

- Scheduling rehearses the merge against Main and against everything scheduled before it. A conflict is
  settled first, and the workspace is not scheduled until it is.
- **A change in the way of a scheduled workspace is warned of, then allowed,** in Main directly or by
  another workspace, and whoever scheduled it is told. First proposed as held, so that it was turned
  away; changed as story `789` was planned, so that an urgent fix is never blocked.
- It is rehearsed once more at its time. If something stands in its way all the same, nothing of it is
  merged, it says why, and whoever scheduled it is told.

**A release puts workspaces together** (story `790`).

- A release has a name and the workspaces in it. A workspace is in one at most.
- Each workspace keeps its own people, review and approvals. One sent back is sent back alone.
- The release says what it is waiting for. Once every workspace in it is approved, or needs no approval,
  it is merged or scheduled: all or none, as one change, as merging several is today.
- A workspace that is late holds the release until someone takes it out, on purpose.

**What is scheduled is listed** (story `791`).

- The Workspaces page has *Scheduled*: each workspace and release, its time, who scheduled it and what
  it is waiting for. From there a time is changed or a schedule cancelled.

**The person is told where a change went** (story `792`).

- Wherever the back office makes a workspace for someone, or saves into one they are not looking at, a
  toast says so with a link to it.

**A page's own schedule stays as it is.** *Schedule publish* on a page, in Main or by a merge made in one
step (story `778`), sets the time on the page. Where changes are passed from one site to another the time
travels with the change, and the site that receives it publishes on time whether or not the first is
running.

**From the command line.**

```
crombolo workspace merge "Spring sale" --at 2027-01-04T08:00
crombolo workspace unschedule "Spring sale"
crombolo workspace list --scheduled
crombolo release new "January launch" --workspaces "Spring sale,Footer"
crombolo release show "January launch"
crombolo release merge "January launch" --at 2027-01-04T08:00 --dry-run
```

`--dry-run` says what would be merged, each conflict with Main and with what is scheduled, and what would
be held. With `--profile` and `-o json`.

## How it would work

- **States.** A workspace is open, sent, merged or discarded today. Approved and waiting, and scheduled,
  are new, with the time and who set it: a migration that only adds.
- **Read-only is there.** `sentRefuses` (`workspaces.ts`) already says what a workspace waiting for
  approval takes and refuses. One approved or scheduled takes the same.
- **The merge at its time** runs where a page's schedule does: the one server that owns the jobs looks
  every minute (`jobs.ts`, `owner-jobs.ts`). A server that was down at the time merges when it is next
  up, and the list says it was late.
- **Several as one** is `POST /workspaces/merge`, which rehearses and writes several together and names a
  field two of them changed differently.
- **Rehearsing against what is scheduled** is new: the plan for a workspace has to be made over Main as it
  will stand once the earlier ones are merged. To be tried first, as it decides the size of the rest.
- **Holding** is a third reason a write to Main is turned away, beside a workflow covering it
  (`coveredInMain`) and Main taking changes only by a merge (`mergeOnlyInMain`, `kinds-in-main.ts`). It
  uses their checkpoint, and names what holds the item as they name a workflow.
- **Events.** Listeners hear that a workspace was opened, merged or discarded (story `400`). Approved and
  waiting, scheduled, taken off the schedule and not merged at its time are new. The scheduled one
  carries the time and the keys of the workspaces, and is raised again when the time changes.
  `Crombolo.WorkspaceMerged` is as it is, with `Pages` (story `783`).
- **Story `785`** has the one request that merges a workspace, and `mergeWorkspace` for a site's own code.
  Its time on a merge, built as "merged now, pages live later" and not merged in, was dropped for this.
  The words of its artboard stay: *Go live*, *Now*, *At a scheduled time*.

## Alternatives considered

- **Merged now, pages live later.** What an approval with a time does, and what story `785` first drew.
  Declined for the reasons in "The problem".
- **Sent for approval with a time, and scheduled once approved.** One approved late would be merged by
  itself after the others. Replaced by approving first and scheduling after.
- **A shared time as the release.** Two unrelated workspaces set for the same minute would be merged as
  one, and a problem in either would stop both. Replaced by the release, which says what goes together.
- **A page's schedule as a scheduled workspace,** where Main takes changes only by a merge. The first site
  would have to be up at that minute, and the page live on the next only once the change was passed on.
  Declined.
- **A draft and a published state for everything in Main.** Types, templates, media and code each given
  two states, the live site reading one. Most of what a workspace does, built a second time. Declined.
- **No drafts in Main at all.** Workspaces always on, every change to Main a merge, each publish a
  workspace made and merged unseen, every schedule a scheduled workspace. One way of working, and in time
  less code. It breaks every site's habits and its drafts, needs the Management API and the command line
  to make workspaces unseen, and comes near the workspace of one's own that story `670` took away. Not
  declined: put off. What is proposed here is needed for it, so it can be decided with this in hand.
  Taken up on 2026-12-30, without workspaces always on: [no drafts in Main](no-drafts-in-main.md).
- **Combining workspaces into one,** the proposal this replaces: everything moved into one workspace and
  reviewed whole. It cannot be undone, widens who sees what, and needs a screen for clashes between two
  workspaces. Declined: what was wanted was published together, not reviewed as one.
- **Leave it.** Merge several together by hand at the time.

## Pros and cons

**For.**
- A release goes live in one step, types and code included, and is called off in one.
- A conflict is found by the person scheduling, not by nobody at eight on a Monday.
- Pieces of work are reviewed apart and released together, and one that is late is seen to be.
- Built mostly from parts that exist: read-only while waiting, merging several as one, the jobs' timer.

**Against.**
- Someone comes back after the last approval to set the time.
- Holding items is a new way for an edit to Main to be turned away, and has to be explained well where it
  happens.
- A release is a new thing to see, name and look after.
- A page can be scheduled two ways: its own *Schedule publish*, and its workspace's time.
- A merge with nobody watching can still fail, however well it was rehearsed.

## Stories

| Story | What | Depends on |
|---|---|---|
| `787` | An approved workspace can wait to be merged | 664 |
| `788` | A workspace is scheduled, and merged at its time | 785, 787 |
| `789` | Scheduled workspaces are checked against each other, and a change in their way is warned of | 788 |
| `790` | A release puts workspaces together | 787, 788, 789 |
| `791` | What is scheduled is listed | 788, 790 |
| `792` | A toast says where a change was saved | 716, 777 |

Each has its open decisions, and those with new screens a design to be approved first. Rehearsing against
what is scheduled (`789`) is tried before the others are promised.
