# 787 — An approved workspace can wait to be merged

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 664

## Story

As someone who sends a workspace for approval, I want it to wait once it is approved, so that I choose
when it goes into Main: now, at a time, or with the rest of a release.

## Context

From the proposal [`scheduled-releases.md`](../../proposals/scheduled-releases.md), accepted 2026-12-24.

The last approval merges a workspace (story `664`), as its sender, at that moment. Nothing can be
approved first and merged later, so work that needs approval cannot be timed, and several pieces of it
cannot be merged together.

## Proposed

- **Asked at the send.** *Send for approval* can hold the workspace once approved. Left alone, the last
  approval merges it, as today.
- **Approved and waiting.** A held workspace stays read-only after its last approval and is not merged.
  It says who approved it and when.
- **Told it is ready.** Whoever sent it, and whoever else may merge it, is told once.
- **Then merged, by whoever may merge it,** with nothing more asked of the approvers. Setting a time is
  story `788`.
- **Changing it needs approval again.** Opening it to change it, or settling a conflict that has come up
  since, takes its approvals away, and it is sent again.
- **Withdrawn or discarded** as one waiting for approval is.

## Open decisions

1. **A time on a request** (story `664`), which a workflow may allow today: the merge is made at the last
   approval and each page scheduled. Recommended: it stays for a workspace in no release, and from story
   `788` the whole merge waits for that time; approved after it, the workspace is merged at once. The
   alternatives are to take it away, or to leave it as it is.
2. **Who is told it is ready.** Recommended: its sender, in the Inbox and by e-mail where the site sends
   them, and it is listed for everyone who may merge it.
3. **A conflict found while it waits.** Recommended: it stays approved and says what is in the way; only
   settling it takes the approvals away. The alternative is to send it back at once.
4. **Whether an approver can ask for it to be held.** Recommended: no, the sender alone.
5. **How long it may wait.** Recommended: no limit, and the list of workspaces says since when.

## Acceptance criteria

- [ ] A workspace sent with the hold asked for is approved and waiting after its last approval: nothing is
      in Main, and it takes no change.
- [ ] Without it, the last approval merges it as today, and a test holds that.
- [ ] It is merged by whoever may merge it, as its sender's merge is today, the change recording each
      workflow and who approved.
- [ ] Changing it, or settling a conflict, takes its approvals away, and it has to be sent again.
- [ ] Its sender is told once that it is ready.
- [ ] Withdrawing and discarding it work as for one waiting for approval.
- [ ] An administrator's merge without approval (story `672`) is as it is.
- [ ] A request waiting at the upgrade is decided as it was sent.
- [ ] An event says a workspace is approved and waiting, with its row in `docs/webhooks.md`.
- [ ] **The command line:** `crombolo workspace send --hold`, the state in `workspace list` and
      `workspace show`, and `workspace merge` merging it. `cli:spec` updated.
- [ ] The design, drawn on the board and approved first: the choice at the send, and how an approved
      workspace reads in the list, its own page and the Inbox.
- [ ] Tests on SQLite and Postgres, `docs/workflows.md`, `docs/workspaces.md`, release notes.

## Notes

- A request's states and the last approval's merge are in `workspace-requests.ts`. The state is new, so a
  migration that only adds.
- `sentRefuses` (`workspaces.ts`) says what a workspace waiting for approval takes; the same holds here.
- Story `790` holds a workspace by its being in a release, with nothing asked at the send.
