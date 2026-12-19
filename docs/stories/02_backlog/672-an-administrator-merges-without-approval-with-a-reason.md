# 672 — An administrator merges without approval, with a reason

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 1.0
**Depends on:** 671

## Story

As an administrator in an emergency, I want to merge without waiting for approval and leave a
record of why, so that a workflow never stops an urgent fix and never gets bypassed quietly.

## Context

From the proposal [`approvals-per-workspace.md`](../../proposals/approvals-per-workspace.md), accepted 2026-12-19; every decision named here was taken then.

Design board, approved 2026-12-19: <https://claude.ai/artifact/9x9PyZHA1QM4N7p1TKDVQ8>, artboards 3, 5 and 10.

## Decisions

- **Only an administrator,** and only with a reason they type.
- **Where:** on a waiting workspace, in Main's prompt, and on the command line.
- **The trail:** the audit log and the change both say merged without approval, who and why; each
  skipped workflow's approvers are told, in their Inbox and by e-mail where they have it on.
- **A site can turn it off.**
- **Words, approved:** "Publish without approval", "Not approved", "Reason".

**Decided 2026-12-19:** on unless a site turns it off.

## Acceptance criteria

- [ ] *Publish without approval* is shown to administrators only, on a waiting workspace and in
      Main's prompt; the dialog lists the workflows not yet approved and stays disabled until a
      reason is typed. The server refuses an empty reason and anyone who is not an administrator.
- [ ] The merge rehearses as any other and is refused by a conflict or a finding not accepted.
- [ ] The change and the audit log carry the reason; the workspace's request closes as merged
      without approval, not as approved.
- [ ] Each skipped workflow's current approvers are told once.
- [ ] A site setting turns it off, in `crombolo.config.ts` and its environment variable,
      documented in `docs/configuration.md`; with it off the button is not shown and the route
      refuses.
- [ ] `crombolo workspace merge <workspace> --without-approval --reason <text>`, and the same two
      flags on the commands that change content in Main.
- [ ] A CI rule and an API client can never break glass.
- [ ] Tests on both databases: the refusals; the record; approvers told; the setting off.
- [ ] `docs/workflows.md`, `docs/audit-log.md`; release notes.
