# 788 — A workspace is scheduled, and merged at its time

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 785, 787

## Story

As someone releasing a piece of work, I want to set the time its workspace is merged, so that all of it
goes live together then: pages, media, types and code.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24.

A merge is made now. A time on a request for approval (story `664`) schedules only the pages, with
everything else live at the merge, because only a page has a draft and a published version in Main. The
workspace is the draft of everything, so it is the merge that has to wait.

Story `785` first built a time on a merge as "merged now, pages live later". That was dropped for this;
its artboard's words stay.

## Proposed

- **Only what is ready is scheduled:** a workspace no workflow covers, or one approved and waiting
  (story `787`).
- ***Go live*** in the merge: *Now*, or *At a scheduled time* with a date and a time. With a time, the
  workspace waits and nothing reaches Main.
- **Read-only while it waits,** as one waiting for approval is. Taking it off the schedule opens it again.
- **Merged whole at its time,** in one transaction, as whoever scheduled it and on the rights they have
  then. It is rehearsed first; if it cannot be merged, nothing is, it says why, and they are told.
- **The time is changed, and the schedule cancelled,** by whoever may merge it.
- **Two scheduled for the same time are separate.** One that cannot be merged does not stop the other.
- **A server that was down** at the time merges when it is next up, and the workspace says it was late.
- **A page's own *Schedule publish* is as it is,** in Main and from *Publish to Main* (story `778`).

## Open decisions

1. **Not merged at its time.** Recommended: it stays scheduled, marked "not merged" with the reason, and
   nothing is tried again by itself; whoever scheduled it sets a new time or merges it. The alternative
   is to take it off the schedule and open it.
2. **Who may schedule and cancel.** Recommended: whoever may merge it; an administrator may always cancel.
3. **Whose rights at the time.** Recommended: whoever scheduled it, as they stand then, as an approval's
   merge is its sender's. One who has left or lost the right leaves it not merged, saying so.
4. **A scheduled workspace's own schedules** (story `414`), set on pages inside it. Recommended: they are
   set in Main at its merge as today, and one already past publishes then.
5. **How far ahead.** Recommended: no limit.
6. **How late is too late.** Recommended: it is merged whenever the server is next up, however late. The
   alternative is a limit past which it is left not merged.

Taken as defaults unless said otherwise: times are kept in UTC and shown in the person's own; a time in the
past is refused.

## Acceptance criteria

- [ ] A workspace with a time is not merged until then, takes no change while it waits, and at its time
      is merged whole: nothing of it is in Main a minute before, and all of it after.
- [ ] One a workflow covers is scheduled only once approved; before that the time is refused, saying why.
- [ ] Changing the time, and cancelling, by whoever may merge it. Cancelled, it is open as it was, or
      approved and waiting where it was approved.
- [ ] At its time it is rehearsed; one that cannot be merged writes nothing, says why, and its scheduler
      is told. Rights taken away since are such a reason.
- [ ] Two at the same time are merged apart, and one failing leaves the other merged.
- [ ] With several servers, one merges it, once. A server down at the time merges it when it is up.
- [ ] The change, the audit log and `Crombolo.WorkspaceMerged` are as a merge made by hand, by whoever
      scheduled it.
- [ ] Events for scheduled, taken off the schedule and not merged at its time. Scheduled carries the time
      and the workspace's key, and is raised again when the time changes. Each in `docs/webhooks.md`.
- [ ] `mergeWorkspace` in `@crombolo/crombolo/publishing` and the request under it take a time.
- [ ] **The command line:** `crombolo workspace merge --at <time>`, with `--dry-run`;
      `crombolo workspace unschedule`; `workspace list --scheduled`; the time in `workspace show`. With
      `--profile` and `-o json`. `cli:spec` updated.
- [ ] The design, drawn on the board and approved first: *Go live* in the merge (artboard 40's words,
      without the line about what will not wait), and how a scheduled workspace reads on its own page.
- [ ] Tests on SQLite and Postgres, a browser test of scheduling and cancelling, `docs/workspaces.md`,
      `docs/workflows.md`, release notes.

## Notes

- The jobs' timer looks every minute on the one server that owns the jobs (`jobs.ts`,
  `owner-jobs.ts`), and a page's schedule is claimed there so that one server acts on it.
- An approval's merge is made as its sender, rehearsed again first (`workspace-requests.ts`): the model
  for a merge made with nobody there.
- The branch `story-785` holds `7a5545fc1`, the time built the first way, with *Go live* on the merge
  screen (`merge-time-model.js`). Its screen may be worth taking; its merge is not.
- The state and its time are new, so a migration that only adds.
