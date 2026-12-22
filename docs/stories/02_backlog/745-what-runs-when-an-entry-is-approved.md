# 745 — What runs when an entry is approved

**Epic:** J — Forms · **Priority:** should · **Size:** M · **Release:** 0.109.0
**Depends on:** 742, 744

## Story

As a developer, I want to say what happens when an editor approves an entry, so that a form which
waits for approval does its work then and not when it is sent.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

Today a form with `requiresApproval` stores its entry as submitted and runs the handlers bound
to approval when an editor approves ([`forms.md`](../../forms.md), "Entries"). With no handler list,
that work is a second function beside the action, `onApproved(type, fn)`, run from the queue with
retries, where the action itself runs once in the request.

## Decisions

Taken 2026-12-22, the first two asked on their own:

1. **Rejecting may run code too:** `onRejected(type, fn)` beside `onApproved(type, fn)`, each only
   where a site writes it. Neither runs for an entry marked as spam, and the docs say to delete junk
   or mark it, not reject it, on a form that has one.
2. **A failure shows on the entry,** once the automatic tries have run out, with *Try again*, as well
   as in Background jobs. The reason shown is an `Outcome` the code answered; anything thrown reads
   "Something went wrong.", its details in Background jobs. In the table the entry has a *Failed*
   tag beside its state.

Settled from the code, told to the maintainer. `onApproved` and `onRejected` go by the type and not
the form, since an entry may come from no form at all (story `743`):

3. **Approval is asked for** by `requiresApproval` on the form's type. A form over a type editors also
   use has none (story `744`).
4. **They are exported from `components/actions/`,** where a workspace holds them, and are no action:
   they have no address, are in no list of actions to post to, and cannot be given to `<form action>`.
5. **Run** as a job of the site that holds the entry, tried five times in all, from the answers the
   entry holds when it is decided. Reopening an entry and deciding it again runs it again, as today.
6. **Off the live site** an entry is the tester's own and nobody approves it. `intercept()` and
   `crombolo components intercept` (story `728`) try either function. An entry a site's `interceptIn`
   let be real in a workspace is decided there, its code intercepted by the same rule.

## Design

"An approved entry whose next step failed", on the board "Forms rework: screens for 0.109.0"
(https://claude.ai/artifact/NGzHCP8QmsjTCd7SkZKF5Z). Approved 2026-12-22.

## Acceptance criteria

- [ ] A form's type with `requiresApproval` stores an accepted entry as submitted, and the Inbox
      lists it to review.
- [ ] Approving runs the type's `onApproved`, and rejecting its `onRejected`, once for each decision,
      from the queue and retried as a job is. Neither runs for an entry marked as spam.
- [ ] Neither can be called from outside: a post to the address an action of its name would have is a
      404; a test of each.
- [ ] A failure is on the entry as designed, with the reason decided above, and *Try again* runs that
      step alone, for someone who may review entries, and is audited.
- [ ] A type with `onApproved` or `onRejected` and no `requiresApproval`, or two for one type, is
      reported by
      `crombolo components check`.
- [ ] `crombolo entries approve` and `reject` run them as the Inbox does, `crombolo entries show`
      says a failure and why, and `crombolo entries retry <id>` tries again; each run by a test.
- [ ] A browser test of a failure and *Try again*.
- [ ] `docs/forms.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
