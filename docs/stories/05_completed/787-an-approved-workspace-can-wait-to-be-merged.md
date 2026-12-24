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

## Decisions

Taken by the maintainer, 2026-12-24:

1. **The sender or any approver holds it.** The sender when sending; an approver, at any stage, when
   approving. Only the sender, only the last approver, and a setting on the workflow were offered and not
   chosen. A workspace in a release (story `790`) is always held.
2. **A conflict leaves it approved.** Where Main has changed in its way, merging or scheduling it says
   what is in the way and writes nothing. It stays approved and read-only until someone opens it to
   settle that, which takes its approvals away. Sending it back at once, and keeping the approvals where
   Main's value is taken, were offered and not chosen.
3. **Its sender and whoever held it are told** when it is ready, in the back office and by e-mail where
   the site sends them. Everyone who may merge it sees it as approved.
4. **A time on a request stays,** where the workflow allows one and the workspace is in no release. Once
   approved, the workspace is scheduled for that time and merged whole then (story `788`). **Approved
   after its time, the time is removed:** the workspace is approved and waiting, and is not merged by
   itself. Until story `788` is built a time works as it does today.

Taken as defaults, not asked:

- **A hold stays** once anyone has asked for it, until the workspace is merged by hand, withdrawn or sent
  back.
- **No limit on how long it waits.** The list says since when.
- **Changing it needs approval again,** from the start, as one sent back and sent again does.
- **Requests waiting at the upgrade** are decided as they were sent.

## Proposed

- **Asked at the send, or at an approval.** *Send for approval* can hold the workspace once approved,
  and so can anyone approving it. Left alone, the last approval merges it, as today.
- **Approved and waiting.** A held workspace stays read-only after its last approval and is not merged.
  It says who approved it, who held it, and since when.
- **Told it is ready:** its sender and whoever held it.
- **Then merged, by whoever may merge it,** with nothing more asked of the approvers. Setting a time is
  story `788`.
- **Changing it needs approval again.** Opening it to change it, or to settle a conflict that has come
  up since, takes its approvals away, and it is sent again.
- **Withdrawn or discarded** as one waiting for approval is.

## Design

Drawn and approved by the maintainer, 2026-12-24, with its words: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>,
artboard 41.

- *Send for approval*: the group is *Go live*, with *When approved*, *At a scheduled time* and *Hold once
  approved*. It was *Publish*, with *When approved* and *At a time*.
- The Inbox: *Hold once approved* above *Approve*; where it is held already, "Held once approved, by
  <name>".
- The workspace: *Approved*, "Approved by <workflows>, <when>", "Held by <name>", with *Publish* and
  *Change it*. "Main has changed since: <items>" and "Its time has passed: <time>" where they apply.
- *Change it* asks: "Change <name>?", "It will need approval again."
- Told: "<name> is approved and ready to publish", with *Open*.

## Acceptance criteria

- [x] A workspace held by its sender, or by an approver at any stage, is approved and waiting after its
      last approval: nothing is in Main, and it takes no change.
- [x] Without it, the last approval merges it as today, and a test holds that.
- [x] It is merged by whoever may merge it, as its sender's merge is today, the change recording each
      workflow and who approved.
- [x] Where Main has changed in its way, merging it writes nothing and says what is in the way, and it
      stays approved. Opening it to change it or to settle that takes its approvals away, after asking,
      and it has to be sent again.
- [x] Its sender and whoever held it are each told once that it is ready, by e-mail too where the site
      sends them.
- [x] A request with a time, approved after that time, is approved and waiting with no time, and is not
      merged.
- [x] Withdrawing and discarding it work as for one waiting for approval.
- [x] An administrator's merge without approval (story `672`) is as it is.
- [x] A request waiting at the upgrade is decided as it was sent.
- [x] An event says a workspace is approved and waiting, with its row in `docs/webhooks.md`.
- [x] **The command line:** `crombolo workspace send --hold`, `crombolo approvals approve --hold`, the state in `workspace list` and
      `workspace status` (there is no `workspace show`), and `workspace merge` merging it. `cli:spec` updated.
- [x] The back office is as drawn, with its words.
- [x] Tests on SQLite and Postgres, `docs/workflows.md`, `docs/workspaces.md`, release notes.

## Notes

- A request's states and the last approval's merge are in `workspace-requests.ts`. The state is new, so a
  migration that only adds.
- `sentRefuses` (`workspaces.ts`) says what a workspace waiting for approval takes; the same holds here.
- Story `790` holds a workspace by its being in a release, with nothing asked at the send.

## Implementation

- Migration 163, `AddWorkspaceHolds` (`packages/data/src/schema/workspace-holds.ts`, 0.111.0), only
  adds: `workspace_request.held_by`, `approved_at`, `passed_at`, `approval_notice.kind`.
- `workspace-requests.ts`: the state `approved`; `approvedWhole` decides between the merge and the
  wait; `mergeHeld`, `reopen`; `withdraw` takes an approved one too. `workspaces.ts`: the routes,
  `sentRefuses` for an approved one, `POST {key}/reopen`.
- Merged by a member or an administrator who may make each of its changes themselves, what was
  approved excepted; written as its sender.
- `approved-ready.ts` tells its sender and holder; `Crombolo.ApprovalReady` is raised once.
- Back office: `workspace-approved.js`, with the words in `workspace-request-model.js`.
- Command line: `--hold`, `workspace reopen --yes`. There is no `workspace show`: the state is in
  `workspace status`.
- A site not offering `workspace-holds` is refused a hold by the command line, as it would merge.
- Described in `docs/workflows.md`, "Held once approved".
- Tests: `tests/workspace-holds.test.ts`, `workspace-holds-model.test.ts`, and a case each in
  `workspace-requests-cli.test.ts` and `browser/workspace-send.browser.ts`.
