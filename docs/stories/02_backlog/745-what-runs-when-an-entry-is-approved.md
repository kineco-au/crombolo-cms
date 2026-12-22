# 745 — What runs when an entry is approved

**Epic:** J — Forms · **Priority:** should · **Size:** M · **Release:** the one after 0.108.0
**Depends on:** 742, 744

## Story

As a developer, I want to say what happens when an editor approves an entry, so that a form which
waits for approval does its work then and not when it is sent.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

Today a form with `requiresApproval` stores its entry as submitted and runs the handlers bound
to approval when an editor approves ([`forms.md`](../../forms.md), "Entries"). With no handler list,
that work is a second function beside the action, `onApproved(type, fn)`, run from the queue with
retries, where the action itself runs once in the request.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **Where approval is asked for:** `requiresApproval` on the form's type (proposed).
2. **The name and where it lives:** `onApproved`, exported from a file in `components/actions/`
   (proposed).
3. **Run where:** on the site that holds the entry, the live site for a live entry, as approve
   handlers are today (proposed).
4. **Off the live site:** what it does is intercepted by the rule the action's operations follow
   (proposed).
5. **Rejecting:** nothing runs (proposed); or `onRejected` as well.

## Acceptance criteria

- [ ] A form's type with `requiresApproval` stores an accepted entry as submitted, and the Inbox
      lists it to review.
- [ ] Approving runs the type's `onApproved` once, from the queue, retried on failure as a job is,
      with the failure shown where failed jobs are.
- [ ] A type with `onApproved` and no `requiresApproval`, or two for one type, is reported by
      `crombolo components check`.
- [ ] `crombolo entries approve` runs it as the Inbox does; run by a test.
- [ ] `docs/forms.md` and the release notes.
- [ ] Tests on SQLite and Postgres.
