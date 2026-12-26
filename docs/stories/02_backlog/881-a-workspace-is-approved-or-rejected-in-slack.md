# 881 — A workspace is approved or rejected in Slack

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** the one after 0.116.0
**Depends on:** 879, 880

## Story

As an approver, I want to approve or reject from the message that tells me, so that a change isn't held up until I next open the back office.

## Context

Accepted by the maintainer, 2026-12-26, from [the proposal](../../proposals/slack.md), which has the design, Slack's rules and the alternatives.

The rules are those of `664`, `666`, `842` and `849`, through the same functions as the back office and the command line.

**Decided** (2026-12-26): every workflow can be decided in Slack once the site is connected. Each has a switch to turn that off.

## Acceptance criteria

- [x] The design is approved: boards 24 to 31, 2026-12-26.
- [ ] *Approve* and *Reject* do what the Inbox's do, as the linked person, and are refused where it would refuse them, in its words.
- [ ] A workflow with the switch off still tells its approvers, with *Review* alone, and a press on an older message is refused. The switch is in the workflow's
      settings, in its file and in `crombolo workflows`.
- [ ] *Reject* asks for a reason and sends the workspace back with it as the note.
- [ ] An item can be rejected alone, with a comment that starts its thread.
- [ ] What the workspace takes away is accepted before it is approved. Where there is too much to list, only *Review* is offered.
- [ ] The person's rights are read at the press: out of the group, disabled or unlinked, they are refused.
- [ ] Two people pressing at once count as they do in the back office. A press on a request already decided says who decided it, and does nothing.
- [ ] An approval counts for the request it was shown for, never one sent since.
- [ ] Decided anywhere, the message says who and when, and has no buttons.
- [ ] Publishing without approval isn't offered, and is refused if asked for.
- [ ] The audit log says who, and that it was in Slack.
- [ ] No other new command: `crombolo approvals` decides the same.
- [ ] A security review of this and `879` is done, and what it finds is fixed.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
