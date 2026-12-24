# Scheduled releases: a workspace merged at a time, and several together

**Status:** proposed · **Date:** 2026-12-24

Let a workspace be scheduled: it waits, read-only, and is merged whole at its time. Several scheduled for
the same time are merged as one, so a release made of several pieces of work goes live together or not at
all. From the maintainer, in place of the proposal to combine workspaces, which is kept below as an
alternative that was declined. What is said of today is from the docs and the code, not tried.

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

**A workspace is scheduled.**

- *At a scheduled time*, in the merge and in *Send for approval*, makes the workspace wait. Nothing
  reaches Main until then.
- While it waits it is read-only, as one sent for approval is (story `664`). Taking it off the schedule
  opens it again.
- At its time it is merged whole, in one transaction, as whoever scheduled it, on the rights they have
  then: pages, media, Library items, types and code, moves and deletes together.
- The time can be changed, and the schedule cancelled, by whoever may merge it.

**Several together are a release.**

- Workspaces scheduled for the same time are merged as one, all or none, as merging several is today.
- There is nothing else to a release: it has no name and no record of its own. It is the workspaces that
  share a time.

**Conflicts are settled when it is scheduled.**

- Scheduling rehearses the merge against Main and against every workspace already scheduled. A conflict
  is settled first, as before any merge, and the workspace is not scheduled until it is.
- **What a scheduled workspace changes is held.** Until its time, those items are not changed in Main
  directly, and no other merge changes them ahead of it, without the person being told which scheduled
  workspace holds them. Other workspaces go on working on them, and meet it when they are merged or
  scheduled.
- It is rehearsed once more at its time. If something stands in its way all the same (rights taken away,
  a file changed on disk), nothing of that time is merged, the workspaces say why, and whoever scheduled
  them is told.

**What is scheduled is listed.**

- The Workspaces page has *Scheduled*: each workspace, its time, who scheduled it, and what it would do,
  with the ones that share a time shown together. From there a time is changed or a schedule cancelled.

**A workflow comes first.**

- A workspace a workflow covers is sent for approval with its time, as today, where the workflow allows
  a time (`scheduling`). Once approved it joins the schedule, in place of being merged at the last
  approval with only its pages scheduled.
- Approved after its time has passed, it is merged at once, as today.

**The person is told where a change went.**

- Wherever the back office makes a workspace for someone, or saves into one they are not looking at, a
  toast says so with a link to it: *Save as new workspace*, *Save into workspace*, a page a workflow
  covers kept for approval, a publish that could not be merged, and a schedule set from a page (open
  decision 6).
- It names the workspace and opens it. The words are to be approved with the design.

**From the command line.**

```
crombolo workspace merge "Spring sale" --at 2027-01-04T08:00
crombolo workspace merge "Spring sale,Footer" --at 2027-01-04T08:00 --dry-run
crombolo workspace list --scheduled
crombolo workspace unschedule "Spring sale"
```

`--dry-run` says what would be merged, each conflict with Main and with what is scheduled, and what would
be held. With `--profile` and `-o json`.

## How it would work

- **A state of its own.** A workspace is open, sent, merged or discarded today. `scheduled` is a fifth,
  with its time and who set it: a migration that only adds.
- **Read-only is there.** `sentRefuses` (`workspaces.ts`) already says what a workspace waiting for
  approval takes and refuses. A scheduled one takes the same.
- **The merge at its time** runs where a page's schedule does: the one server that owns the jobs looks
  every minute (`jobs.ts`, `owner-jobs.ts`). A server that was down at the time merges when it is next
  up, and the list says it was late.
- **Several as one** is `POST /workspaces/merge`, which rehearses and writes several together and names a
  field two of them changed differently.
- **Rehearsing against what is scheduled** is new: the plan for a workspace has to be made over Main as it
  will stand once the earlier ones are merged. To be tried first, as it decides the size of the rest.
- **Holding** is a third reason a write to Main is turned away, beside a workflow covering it
  (`coveredInMain`) and Main taking changes only by a merge (`mergeOnlyInMain`, `kinds-in-main.ts`). It
  uses their checkpoint, and names the workspace as they name a workflow.
- **Events.** Listeners hear that a workspace was opened, merged or discarded (story `400`). Scheduled,
  taken off the schedule and not merged at its time are new, each with a row in `webhooks.md`.
  `Crombolo.WorkspaceMerged` is as it is, with `Pages` (story `783`).
- **Story `785`** has the one request that merges a workspace, and `mergeWorkspace` for a site's own code.
  Its time on a merge, built as "merged now, pages live later" and not merged in, is dropped for this:
  the artboard's words stay (*Go live*, *Now*, *At a scheduled time*) and the line about what will not
  wait goes, as everything waits.

## Alternatives considered

- **Merged now, pages live later.** What an approval with a time does, and what story `785` first drew.
  Declined for the reasons in "The problem".
- **A draft and a published state for everything in Main.** Types, templates, media and code each given
  two states, the live site reading one. Most of what a workspace does, built a second time. Declined.
- **No drafts in Main at all.** Workspaces always on, every change to Main a merge, each publish a
  workspace made and merged unseen, every schedule a scheduled workspace. One way of working, and in time
  less code. It breaks every site's habits and its drafts, needs the Management API and the command line
  to make workspaces unseen, and comes near the workspace of one's own that story `670` took away. Not
  declined: put off. Everything proposed here is needed for it, so it can be decided with this in hand.
  Making workspaces always on is a small step of its own on the way.
- **A named release:** a thing with a name that workspaces are added to. More to see, and more to manage.
  The list shows what shares a time, which is the same information. Put off until someone misses it.
- **Combining workspaces into one,** the proposal this replaces: everything moved into one workspace and
  reviewed whole. It cannot be undone, widens who sees what, and needs a screen for clashes between two
  workspaces. Declined: what was wanted was published together, not reviewed as one.
- **Leave it.** Merge several together by hand at the time.

## Pros and cons

**For.**
- A release goes live in one step, types and code included, and is called off in one.
- A conflict is found by the person scheduling, not by nobody at eight on a Monday.
- Built mostly from parts that exist: read-only while waiting, merging several as one, the jobs' timer.
- Nothing a site does today breaks, except an approval with a time (open decision 4).

**Against.**
- Holding items is a new way for an edit to Main to be turned away, and has to be explained well where it
  happens.
- A page can now be scheduled two ways: its own *Schedule publish* in Main, and its workspace's time.
- A merge with nobody watching can still fail, however well it was rehearsed.
- Long-lived scheduled workspaces hold what they change for as long as they wait.

## Recommendation

Worth doing, in this order: a workspace scheduled and merged at its time; the checks against what is
scheduled, with holding; the list; approvals joining the schedule; the toast. Rehearsing against what is
scheduled is tried before anything is promised.

## Open decisions

1. **What holding does.** Recommended: the change is refused, naming the scheduled workspace and its time,
   and whoever may merge that workspace can take it off the schedule. The alternative is a warning that
   lets the change through and takes the workspace off the schedule.
2. **Not merged at its time.** Recommended: nothing of that time is merged, each workspace says why and
   stays scheduled as "not merged", and whoever scheduled it is told; nothing is tried again by itself.
3. **Who may schedule and cancel.** Recommended: whoever may merge the workspace; an administrator may
   always cancel.
4. **An approval with a time.** Recommended: it joins the schedule once approved, changing story `664`'s
   "merged at the last approval". Requests waiting at the upgrade keep the old way.
5. **Whose rights at the time.** Recommended: whoever scheduled it, as they stand then, as an approval's
   merge is its sender's.
6. **A schedule set from a page.** Where Main takes changes only by a merge, *Schedule publish* on a page
   makes a workspace and merges it at once, with the time on the page (story `778`). Recommended: it makes
   the workspace and schedules that, with the toast, so nothing of it is live early. Elsewhere a page's
   own schedule stays.
7. **The toast after a publish made in one step,** where the workspace is merged and closed at once.
   Recommended: none, as the change is in Main.
8. **Which release.** Recommended: the one after 783 to 786, as a group.

Taken as defaults unless said otherwise: times are kept in UTC and shown in the person's own; a time in the
past is refused; a release has no name.

## Outline of the work

1. **A workspace is scheduled, and merged at its time.** The state and its migration; read-only while it
   waits; the merge by the jobs' timer, late where the server was down; changing the time and cancelling;
   the merge view's *Go live* and `workspace merge --at`, `unschedule` and `list --scheduled`;
   `mergeWorkspace` with a time for a site's own code; the events; the audit log. Drawn and approved first.
2. **What is scheduled is checked together.** Rehearsed against Main and the schedule; the same time
   merged as one; items held, in the back office, the Management API, the remote protocol, imports and
   the command line; what happens when it cannot be merged at its time.
3. **The list.** *Scheduled* on the Workspaces page, with the ones that share a time together. Drawn and
   approved first.
4. **An approval joins the schedule.** *Send for approval* with a time, the Inbox saying when it would
   go live, and what waits at the upgrade.
5. **A toast where a workspace is made for someone,** with a link. Its words approved first.
6. **A page's schedule, where Main takes changes only by a merge,** if open decision 6 is taken.
- **Docs:** `workspaces.md`, `workflows.md`, `webhooks.md`, the command-line reference, the release notes
  and a walkthrough of a release.
