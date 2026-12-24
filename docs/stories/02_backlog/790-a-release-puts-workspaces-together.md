# 790 — A release puts workspaces together

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** to be decided
**Depends on:** 787, 788, 789

## Story

As someone releasing several pieces of work, I want to say which workspaces go together, so that they are
reviewed apart and go live as one, or not at all.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24.

Several workspaces can be merged as one today, all or none (`POST /workspaces/merge`,
`crombolo workspace merge "A,B"`), where no workflow covers any of them. Nothing says beforehand that
they belong together, shows what they are waiting for, or lets ones that need approval join in.

A shared time was considered as the link and declined: two unrelated workspaces set for the same minute
would stand or fall together.

## Proposed

- **A release has a name and the workspaces in it.** A workspace is in one at most.
- **Each workspace keeps its own people, review and approvals.** One sent back is sent back alone, and
  the others stay as they are.
- **A workspace in a release waits once approved** (story `787`), with nothing asked at the send.
- **The release says what it is waiting for:** each workspace still being changed, waiting for approval,
  approved, or needing none.
- **Ready when every workspace is approved or needs no approval.** Then it is merged now or scheduled
  (story `788`): all or none, as one change, a conflict between two of them settled first.
- **A late workspace holds the release** until someone takes it out, on purpose.
- **A workspace in a release is not merged alone** until it is taken out.
- **Checked as one** when scheduled, and warned of as one (story `789`).
- **Two releases, or a release and a workspace, at the same time are separate.**

## Open decisions

1. **What it is called.** Recommended: a *release*. The alternatives are a *group* or a *set*. *Bundle*
   is taken by what goes between sites.
2. **Who may make one, and add and take out.** Recommended: anyone who may open a workspace makes one;
   whoever may merge a workspace adds it and takes it out; an administrator may always.
3. **Taking a workspace out of a scheduled release.** Recommended: the release stays scheduled with the
   rest, and the confirmation says so; the workspace is approved and waiting, or open, as it was. The
   alternative is that it takes the release off the schedule.
4. **Adding to a scheduled release.** Recommended: only a workspace that is ready, checked as story `789`
   checks; anything else is refused until the release is taken off the schedule.
5. **Who sees what.** Recommended: a release's name and time are seen by everyone who sees any workspace
   in it; each person sees by name only the workspaces they may see, and the others as whose they are
   (as story `784` does).
6. **Who merges and schedules a release.** Recommended: someone who may merge every workspace in it, as
   merging several is today.
7. **A release that is merged, or emptied.** Recommended: merged, it is kept with its change and listed
   with the merged workspaces; emptied or abandoned, it is deleted and its workspaces left as they are.
8. **A description, or people of its own.** Recommended: neither; a name and nothing else.

## Acceptance criteria

- [ ] A release is made, named, renamed and deleted, and workspaces added and taken out. A workspace in
      one release is refused by another, saying which.
- [ ] It says, for each workspace, what it waits for, to each person as far as they may see.
- [ ] A workspace in a release is approved and waiting after its last approval, and is refused a merge of
      its own.
- [ ] One sent back or withdrawn leaves the others as they are, and the release not ready.
- [ ] A ready release is merged as one change, all or none; one not ready is refused, naming what it
      waits for.
- [ ] It is scheduled, its time changed and cancelled, as a workspace is; at its time all of it is merged
      or none, and it says why.
- [ ] A conflict between two of its workspaces is named when it is merged or scheduled, and settled in the
      workspace.
- [ ] Two releases at one time are merged apart, and one failing leaves the other merged.
- [ ] `Crombolo.WorkspaceMerged` is raised for each workspace as today. Events for a release made,
      changed, scheduled (with its time and its workspaces' keys, again when the time changes), taken off
      the schedule, merged and not merged, each in `docs/webhooks.md`.
- [ ] The Management API and the remote protocol have each operation.
- [ ] **The command line:** `crombolo release new`, `list`, `show`, `rename`, `add`, `remove`, `merge`
      (with `--at` and `--dry-run`), `unschedule` and `delete`, with `--profile` and `-o json`. `cli:spec`
      updated.
- [ ] The design, drawn on the board and approved first: making one, its page, adding a workspace from
      the workspace and from the release, and what a workspace in one says.
- [ ] Tests on SQLite and Postgres, a browser test of a release made, waited for and merged,
      `docs/workspaces.md`, `docs/workflows.md`, a walkthrough, release notes.

## Notes

- Merging several as one, with its plan, its conflicts and one change for all, is there. This adds what
  comes before it.
- New tables, so a migration that only adds.
- The permission to merge several is each workspace's own (story `650`).
