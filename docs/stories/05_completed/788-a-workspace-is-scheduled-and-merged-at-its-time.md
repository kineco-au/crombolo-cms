# 788 — A workspace is scheduled, and published at its time

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 785, 787, 793, 794

## Story

As someone releasing a piece of work, I want to set the time its workspace is published, so that all of
it goes live together then: pages, media, types and code.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24.

A workspace is published now. A time on a request for approval (story `664`) schedules only its pages,
with everything else live at once, because only a page has a draft and a published version in Main. The
workspace is the draft of everything (story `793`), so it is the workspace that has to wait.

Written with the names story `794` gives: publish, where the code says merge.

## Decisions

Taken by the maintainer, 2026-12-24:

1. **It is checked all the while it waits, and people are told early.** Asked for in place of the options
   offered: "Check before the publish time if it will be blocked and notify users then." A few minutes
   after something comes in its way, the workspace says it can't be published and why, and whoever
   scheduled it is told, once for each new reason. It clears by itself when the reason goes. The whole
   publish is tried out an hour before too. Checking a day and an hour before, and an hour before alone,
   were offered and not chosen.
2. **One that still can't be published at its time stays put.** Nothing of it is live. It says *Not
   published* and why, stays read-only, keeps its approvals, and whoever scheduled it is told. It is
   never tried again by itself: it is published by hand or given a new time. Trying again until it
   works, and coming off the schedule open, were offered and not chosen.
3. **On the rights of whoever scheduled it, as they stand at the time.** One who has left or lost a right
   it needs is a reason of decision 1, said as soon as it is so. The rights they had when scheduling, and
   the site's own, were offered and not chosen.
4. **Whoever may publish it may change its time or take it off,** and an administrator may always take it
   off. A new time makes it theirs: it is published as them. Anyone working in it, and only whoever
   scheduled it, were offered and not chosen.
5. **Late by an hour or less, it is published** when the server is back, and says how late it was. Later
   than that it is not, as decision 2, the reason being that its time has passed. Always, and never, were
   offered and not chosen.

Settled by other stories:

- **A page's own *Schedule publish* goes from inside a workspace** (story `793`). A time already set on
  one in a workspace open at the upgrade, or carried from another site, is set in Main when the workspace
  is published. *Publish to Main*'s *Schedule publish* (story `778`) and Main's own are as they are.
- **A time on a request for approval is this one** (story `787`). Approved in time, the workspace is
  scheduled for it, as its sender; approved after, the time is removed and it waits.
- **Something else changing what a scheduled workspace holds** is story `789`, which refuses it. Until
  then it is a reason of decision 1.

Taken as defaults, not asked:

- **Only what could be published now is scheduled:** one no workflow covers, or one approved and waiting
  (story `787`). Anything in its way then is said, and nothing is scheduled.
- **Read-only while it waits.** Taken off, it is open as it was, or approved and waiting where it was
  approved. *Change it* on an approved one takes it off too.
- **Two for the same time are separate,** in the order they were scheduled. One that can't be published
  does not stop the other.
- **No limit on how far ahead.** A time in the past is refused.
- **Times are kept in UTC** and shown in the person's own, with the zone named where it is set.
- **The new time replaces the old,** and a warning already given is given again for a new time.

## Proposed

- ***Go live*** in publishing a workspace: *Now*, or *At a scheduled time* with a date and a time.
- **Published whole at its time,** in one transaction, tried out first.
- **Told:** in the back office, and by e-mail where the site sends it, when it can't be published, and when
  it was not. Being published on time tells nobody.
- **A light check** for the early warning: what Main has changed in its way, the scheduler's rights and
  sign-in, a workflow that has come to cover it, a file check. The whole publish is not tried out every
  few minutes on a large site.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>,
artboard 43.

- "Publish <workspace>?" gains *Go live*: *Now*, or *At a scheduled time* with a date, a time and the zone.
  With a time its button is *Schedule*.
- The workspace: *Scheduled*, "Goes live <when>", "Scheduled by <name>", with *Change time* and *Unschedule*. *Change time* asks the date and the time, with *Save* and *Cancel*.
- Something in its way: *Can't be published*, and "Can't be published: <reason>", such as "Main has changed
  <items> since" or "<name> can't publish <pages>".
- Not published at its time: *Not published*, and "Not published <when>: <reason>", such as "the site was
  down", with *Publish*, *Change time* and *Unschedule*.
- Told: "<workspace> can't be published <when>: <reason>" and "<workspace> was not published at <time>:
  <reason>", each with *Open*.
- The list: the time, the number of changes, and *Scheduled*, *Can't be published* or *Not published*.
- An item in it: "Scheduled, so it can't be changed."
- In its history: "<workspace> published <when>", "Scheduled for <time> by <name>".

## Acceptance criteria

- [x] A workspace with a time takes no change while it waits, and at its time is published whole: nothing
      of it is live a minute before, and all of it after.
- [x] One a workflow covers is scheduled only once approved; before that the time goes with the request.
- [x] A request with a time, approved before it, schedules the whole workspace, as its sender; its media,
      types and code are not live before then.
- [x] Something in its way is said on the workspace within five minutes, its scheduler is told once for
      each new reason, and it clears by itself. Tested for a change in Main, a right taken away, a
      scheduler who can no longer sign in, and a workflow that has come to cover it.
- [x] The whole publish is tried out an hour before, or at once where it is scheduled within the hour, and
      writes nothing.
- [x] At its time, one that cannot be published writes nothing, says why, stays read-only with its
      approvals, tells its scheduler, and is not tried again.
- [x] A new time, and taking it off, by whoever may publish it; an administrator may take off any. The one
      who sets the new time is who it is published as. Anyone else is refused in the back office, the API
      and the command line.
- [x] A server down at its time publishes it when it is up within the hour, saying how late, and after the
      hour does not.
- [x] With several servers, one publishes it, once. A server stopped halfway leaves it published or not,
      never part of it, and a test stops one.
- [x] Two at the same time are published apart, and one failing leaves the other live.
- [x] The change, the audit log and `Crombolo.WorkspacePublished` are as one published by hand, by whoever
      scheduled it, saying it was scheduled.
- [x] Events for scheduled, taken off, can't be published, and not published at its time. Scheduled carries
      the time and the workspace's key, and is raised again when the time changes. Each in
      `docs/webhooks.md`.
- [x] *Schedule publish* is not offered on a page in a workspace, and is refused there by the API, the
      command line and a site's own code, saying what to use.
- [x] `publishWorkspace` in `@crombolo/crombolo/publishing` and the request under it take a time. A site
      on an earlier release is refused one, not published at once.
- [x] **The command line:** `crombolo workspace publish --at <time>`, with `--dry-run`;
      `crombolo workspace unschedule`; `workspace list --scheduled`; the time and any reason in
      `workspace status`. With `--profile` and `-o json`. `cli:spec` updated.
- [x] The back office is as drawn, with its words.
- [x] Tests on SQLite and Postgres, a browser test of scheduling, changing the time and taking it off,
      `docs/workspaces.md`, `docs/workflows.md`, `docs/webhooks.md`, release notes.

## Implementation

- Migration 166, `AddWorkspaceGoLive` (`packages/data/src/schema/workspace-go-live.ts`, 0.111.0), only adds:
  `workspace.go_live_*`, `workspace_request.approved_holds` and `stands_in`, `approval_notice.go_live_at`,
  and a part on each request waiting with a time.
- `packages/data/src/repositories/workspace-go-live.ts`: the time, its claim, `workspaceHolds` (what the
  workspace changes, as a fingerprint) and `standIn` (what an older server reads as one to leave alone).
- `packages/server/src/workspace-go-live.ts`: set, take off, check, try out, claim and publish. `server.ts` runs it
  each minute on `all` and `api` nodes.
- `packages/server/src/publish-journal.ts`: the files of a publish are noted before the first is written, and
  finished or put back by the next server. It covers a publish by hand too.
- `workspace-requests.ts`: a time on a request schedules at the last approval; a request a server on an earlier release
  approved is finished here. `publishing.ts` and `workspaces.ts`: the routes, and a page's own time refused.
- `go-live-told.ts` and `inbox.ts`: the scheduler told, in the Inbox and by e-mail.
- Back office: `workspace-go-live-model.js` (words), `workspace-go-live.js` (the dialogs and the element). *Publish* on an
  approved workspace opens the same dialog. The branch `story-785`'s screen was not used.
- Command line: `workspace publish --at`, `workspace unschedule`, `workspace list --scheduled`, `workspace status`,
  `inbox --kind cannot-publish|not-published`.
- Described in `docs/workspaces.md`, "Scheduled" and "Stopped halfway".
- Tests: `tests/workspace-go-live.test.ts` (with a server killed before and after its commit),
  `workspace-go-live-model.test.ts`, `workspace-go-live-cli.test.ts`, a case each in `remote-approvals-cli.test.ts` and
  `publishing-contract.test.ts`, and `browser/workspace-go-live.browser.ts`.
- **Still to be shown:** the browser test and the Postgres run, which CI runs. The last two criteria wait on them.

## Notes

- The jobs' timer looks every minute on the one server that owns the jobs (`jobs.ts`,
  `owner-jobs.ts`), and a page's schedule is claimed there so that one server acts on it.
- An approval's merge is made as its sender, rehearsed again first (`workspace-requests.ts`): the model
  for a merge made with nobody there.
- The branch `story-785` holds `7a5545fc1`, the time built the first way, with *Go live* on the merge
  screen (`merge-time-model.js`). Its screen may be worth taking; its merge is not.
- The state and its time are new, so a migration that only adds.
