# 789 — Scheduled workspaces are checked against each other, and a change in their way is warned of

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 788

## Story

As someone scheduling a workspace, I want to settle what clashes with others already scheduled, and
others to be warned before they change what it changes, so that it is published when nobody is watching.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24.
It had what is scheduled held, so that nothing else could change it. The maintainer chose a warning
instead (decision 3): an urgent fix is never blocked by a release weeks away.

Story `788` checks a scheduled workspace against Main while it waits and tells whoever scheduled it. It
does not look at what else is scheduled, and whoever makes the change in its way is not told.

**Tried in the code first, 2026-12-24, by reading it.** Several workspaces can already be rehearsed as
one over Main and undone (`runWorkspaceMerge` with a list and `rehearse`): different fields of one page
go together, and a field two changed differently is named. So one workspace is checked with everything
scheduled before it by the rehearsal there is.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **Two scheduled workspaces may change the same page,** where they change different fields. A field both
   changed differently is a conflict, as with Main. A page belonging to one at a time was offered and not
   chosen.
2. **A conflict with one scheduled before it is settled as it is scheduled,** both values side by side:
   its own, which then replaces the other's at its time, or the other's, and it leaves the field alone.
   The answer stands while the other's value does. Changed, or the other unscheduled, it is checked again
   and its scheduler told. The later always winning, and refusing until the first is live, were offered
   and not chosen.
3. **A change in the way of a scheduled workspace is warned of, then allowed:** in Main directly, or by
   publishing another workspace. Gone ahead with, the scheduled one can't be published until it is
   settled, and its scheduler is told at once. A command or a program is refused unless it says to go
   ahead. Turning the change away, and allowing it unsaid, were offered and not chosen.
4. **Scheduling one before another it clashes with is the same:** warned, then allowed, and the later
   one's scheduler settles it. The one going first settling for both, and refusing it, were offered and
   not chosen.

Settled by other stories:

- **Settling an approved workspace takes its approvals away** (story `787`), here too.
- **Whose workspace, not which** (story `784`): someone who may not open the scheduled workspace is told
  who scheduled the change and when, not the workspace's name, and is not shown its value.

Taken as defaults, not asked:

- **The same field** is a page's or a Library item's field in one language, its name, address, place,
  access or being live; a media item's field or its file; a type, a template or a file as a merge
  compares them. Deleting or moving a page a scheduled one changes is in its way, and so is a new address
  the same as one it makes.
- **A change that comes to the same value** is in nobody's way.
- **Saving a draft in Main** is not in its way until it is published. Media, types and settings are live
  once saved, so saving them is.
- **An administrator** is warned as anyone is.
- **An import and a change from another site** staged into a workspace are warned of as that workspace is
  published. One written straight into Main is refused unless told to go ahead.
- **The site's own code,** writing on its own, is let through and the scheduler is told: there is nobody
  to ask.
- **Once warned, the same change is not asked again** as it goes on to save.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>,
artboard 44.

- A change in Main: "<workspace> changes this on <date>", naming what, with *Publish anyway* or *Save
  anyway*, and *Cancel*. To someone who may not open it: "<name> changes this on <date>".
- Publishing or scheduling another workspace: "<workspace> changes these on <date>: <items>", with
  *Publish anyway* or *Schedule anyway*.
- Settling as it is scheduled: "<n> conflict with <workspace>", each value with whose it is and "Goes live
  <date>", then *Schedule*.
- The later one, when that changes: "Can't be published: <workspace> changes <items> before it", with
  *Settle*, *Change time* and *Unschedule*. The same words where its scheduler is told.

## Acceptance criteria

- [ ] Two scheduled workspaces that change different fields of one page both go live at their times, with
      nothing to settle, whichever was scheduled first.
- [ ] One that changes the same field as one scheduled before it is not scheduled until that is settled.
      Keeping its own, it goes live at its time over the other's; taking the other's, it leaves it alone.
- [ ] The answer stands while the other's value does. Where the other's value changes, or it is
      unscheduled, given a later time or not published, the later one is checked again within five minutes
      and its scheduler told.
- [ ] Scheduled before one it clashes with, it warns, is scheduled once told to go ahead, and the later
      one can't be published until its scheduler settles it.
- [ ] A direct change in Main in the way of a scheduled workspace warns before anything is written, in
      the back office for a page's publish, its schedule, an unpublish, a move, a delete, media, a Library
      item, types, code and settings. Gone ahead with, it is made and the scheduler told at once.
- [ ] Publishing another workspace in its way warns the same, in its dry run too, and so do the last
      approval of a workspace and *Publish to Main*.
- [ ] The Management API, the remote protocol, an import, a push and the command line are refused with a
      `409` that says what and when, and go ahead when told to. A test of each, with a service account and
      an administrator.
- [ ] Someone who may not open the scheduled workspace learns neither its name nor its value, in the
      warning, the API's answer and the conflict.
- [ ] Undoing a change (story `353`) and rolling a page back (story `691`) warn as any change does.
- [ ] A site with nothing scheduled answers a save as fast as before, and a test holds that nothing is
      read for it but whether anything is scheduled.
- [ ] A server restarted between two scheduled for the same minute publishes each once, in order.
- [ ] **The command line:** `--accept scheduled` on the commands that write to Main goes ahead;
      `workspace publish --dry-run` names what is in the way of what, and `workspace status` what a
      scheduled one is waiting on. `cli:spec` updated.
- [ ] The back office is as drawn, with its words.
- [ ] Tests on SQLite and Postgres, a browser test of the warning and of settling, `docs/workspaces.md`,
      `docs/remote-protocol.md`, release notes under breaking changes: a program that writes to Main can
      now be refused.

## Notes

- The warning is a third thing asked of a write to Main, beside a workflow covering it (`coveredInMain`,
  `workspace-requests.ts`) and Main taking changes only from a workspace (`mergeOnlyInMain`,
  `kinds-in-main.ts`), at their checkpoint, which every writer passes. It needs the fields a write
  changes, which those two do not.
- A settled answer is kept with the other's value as it was, as a conflict with Main keeps its base.
- `WorkspaceRepository.drafts` (story `784`) works out which workspaces change an item.
