# 789 — What is scheduled is held, and checked when it is scheduled

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 788

## Story

As someone scheduling a workspace, I want to settle anything in its way now, and to know nothing will get
in its way before its time, so that it is merged when nobody is watching.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24.

Story `788` rehearses a scheduled workspace at its time. Main can change while it waits, and so can what
else is scheduled, so a conflict would be found at the time, by nobody.

## Proposed

- **Scheduling rehearses the merge** against Main and against everything already scheduled, as Main will
  stand once each is merged. A conflict is settled first, as before any merge, and the workspace is not
  scheduled until it is.
- **What a scheduled workspace changes is held** until its time:
  - a change to such an item in Main directly is turned away, naming what holds it and until when;
  - so is a merge, now or scheduled, that changes it;
  - other workspaces go on changing it, and meet this when they are merged or scheduled.
- **Everywhere Main is written:** the back office, the Management API, the remote protocol and a change
  passed from another site, an import, the site's own code and the command line.
- **Taken off the schedule,** it holds nothing.

## Open decisions

1. **What holding does.** Recommended: the change is refused, naming the scheduled workspace and its time,
   and whoever may merge that workspace can take it off the schedule from there. The alternative is a
   warning that lets the change through and takes the workspace off the schedule.
2. **What counts as the same item.** Recommended: a page, a media item, a Library item, a type or a file,
   whole, so a change to any field of a held page is turned away. The alternative is field by field, as
   conflicts are found, which lets more through and is harder to explain.
3. **An administrator.** Recommended: held for them too, as Main taking changes only by a merge is; they
   can take the workspace off the schedule.
4. **A change passed from another site** that touches a held item. Recommended: it is staged with that
   named as a conflict, as any other is, and never applied over it.
5. **Things with no item of their own:** a new page under a held one, a new order of pages, the recycle
   bin. Recommended: a held page's children can be added and ordered; the page itself is not moved or
   deleted.

## Acceptance criteria

- [ ] A workspace that conflicts with Main, or with one already scheduled before or after it, is not
      scheduled, and each conflict is named with what it is with.
- [ ] Two scheduled workspaces that change different things are both merged at their times with no
      conflict, whichever was scheduled first.
- [ ] A direct change in Main to something a scheduled workspace changes is turned away, in the back
      office with what holds it and a way to it, and by the Management API, the remote protocol, an
      import and the command line with the same words.
- [ ] A merge, now or scheduled, of another workspace that changes it is turned away the same way, and
      its dry run says so.
- [ ] Something a scheduled workspace does not change is changed as today.
- [ ] Off the schedule, merged or discarded, a workspace holds nothing.
- [ ] A test for each way round it: an administrator, an API client, a service account, a push, a change
      from another site, the site's own code, undoing a change (story `353`) and a page rolled back (story `691`).
- [ ] **The command line:** `--dry-run` on `workspace merge` says what would be held and what holds
      anything in its way; `crombolo workspace show` lists what a scheduled one holds. No new command.
- [ ] The words for a held item, approved first.
- [ ] Tests on SQLite and Postgres, `docs/workspaces.md`, `docs/remote-protocol.md`, release notes.

## Notes

- **To be tried first:** rehearsing a merge over Main as it will stand once others are merged. The plan
  for several merged as one (`POST /workspaces/merge`) is made over all of them together and names a field
  two changed differently; whether it can be made for one over the others, in order of time, decides the
  size of this. If it cannot, come back to the maintainer before building the rest.
- Holding is a third reason a write to Main is turned away, beside a workflow covering it
  (`coveredInMain`, `workspace-requests.ts`) and Main taking changes only by a merge (`mergeOnlyInMain`,
  `kinds-in-main.ts`). It belongs at their checkpoint.
- `WorkspaceRepository.drafts` (story `784`) already works out which workspaces change an item.
