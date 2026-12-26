# 842 — An approver accepts what a workspace takes away

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** to be decided
**Depends on:** 832

## Story

As an editor whose workspace removes a field, I want to send it for approval, and as its approver I want to see what
would be lost and accept it, so that the person who decides is the one who knows the cost.

## Context

*Send for approval* checks the workspace first and is disabled while anything must be accepted. It names those things and
has nowhere to accept them, so a workspace that removes a field, a type or a language can't be sent from the back office
at all. `crombolo workspace send --accept` is the only way.

**Decided** (2026-12-26): sending doesn't ask. The approver ticks each one before approving. With several stages or
workflows, the first to approve ticks; later ones see who accepted it and can still reject it.

An approver already accepts or rejects each item, by stage (story `666`); this builds on that.

## Acceptance criteria

- [ ] The design is approved: the list on the send screen, and the ticks on the request.
- [ ] A workspace with something to accept can be sent. The send screen lists it, saying that an approver will be asked.
      Conflicts and refusals still stop it.
- [ ] The request lists what must be accepted, with the counts of story `832`, and *Approve* waits until each is ticked.
- [ ] Ticked once, later stages and workflows see who accepted it and when, and need not tick it again.
- [ ] Rejecting it sends the workspace back, as rejecting an item does.
- [ ] What is lost is worked out again at each approval: a count that has grown, or something new, must be ticked again.
- [ ] Any approver of the request may tick what no workflow covers.
- [ ] A workspace whose every workflow is skipped asks the sender, since nobody else will be asked.
- [ ] A request accepted by its sender from the command line stands, and shows approvers what was accepted.
- [ ] Publishing at a set time uses what was accepted, and stops if more would be lost by then.
- [ ] `crombolo workspace send` no longer needs `--accept`; `crombolo approvals approve` takes `--accept` and says what is
      left to accept; both here and with `--profile`, with `-o json`, each run by a test.
- [ ] `docs/workflows.md` says so, with tests on SQLite and Postgres and release notes.
