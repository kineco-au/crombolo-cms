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

- [x] A form's type with `requiresApproval` stores an accepted entry as submitted, and the Inbox
      lists it to review.
- [x] Approving runs the type's `onApproved`, and rejecting its `onRejected`, once for each decision,
      from the queue and retried as a job is. Neither runs for an entry marked as spam.
- [x] Neither can be called from outside: a post to the address an action of its name would have is a
      404; a test of each.
- [x] A failure is on the entry as designed, with the reason decided above, and *Try again* runs that
      step alone, for someone who may review entries, and is audited.
- [x] A type with `onApproved` or `onRejected` and no `requiresApproval`, or two for one type, is
      reported by
      `crombolo components check`.
- [x] `crombolo entries approve` and `reject` run them as the Inbox does, `crombolo entries show`
      says a failure and why, and `crombolo entries retry <id>` tries again; each run by a test.
- [x] A browser test of a failure and *Try again*.
- [x] `docs/forms.md` and the release notes.
- [x] Tests on SQLite.
- [x] Postgres is run by CI on the push to `main`.

## Implementation

Described in [`forms.md`](../../forms.md), "What runs when an entry is decided". Where it is:

- **`packages/render/src/entry-decisions.ts`**: `onApproved`, `onRejected`, `DecidedEntry`,
  `DecidedContext`, and `decisionOf`, which says what a function was made to run on. It runs only as
  `handEntry` hands it an entry, by the gate `formAction`'s functions have (`onlyHanded`).
- **`loadActions`** keeps them apart from the actions, as `decisions`, and refuses two for one type.
- **`packages/server/src/entry-decisions.ts`**: `createEntryDecisions` finds the type of an entry and what
  runs for it, queues the site's job (`ENTRY_DECIDED_JOB`) in the transaction that decides, runs it, and
  says and retries what failed. `decisionProblems` is what `components check` adds.
- **`requiresApproval`** is a setting of a form's type (`FormTypeSettings`), and `EntryForm.reviewed`
  follows it for a component and for an entry no form sent; `reviewedForms` is every form with entries to
  review.
- **`form-entries-routes.ts`**: `retry`, `listedEntries` and `openedEntry`, through which every list and
  entry says `failed`. The command's route is `form-entries/retry`, capability `form-entry-retries`.
- **`tests/entry-decisions.test.ts`**, cases in `form-entries-cli`, `form-entries-approvals`, `intercept`,
  `action-interceptions` and `form-types` tests, and `tests/browser/entries.browser.ts`. No migration.

What a reader would not expect:

- **A failure is not stored on the entry.** It is a failed `job` that carries exactly what the entry's
  latest decision would, its id, state and `update_date`: nothing clears a failed job away, and one tried
  again, from Background jobs too, or decided since, matches nothing. Whatever writes an entry's
  `update_date` after a decision would hide its failure; only a decision does today.
- **The job carries no answers.** They are read from the entry as it runs, since an entry's answers are not
  changed once stored. Deleting an entry leaves none behind in the queue, and what had not run yet never
  does.
- **A site job reaches members only as `members.actAs`,** so an `onApproved` that registers one needs it
  set, and says so on the entry where it is not.
- **The reason is an outcome's field errors before its message:** `members.register` says "This member could
  not be registered." and, of the e-mail address, "Another member has that e-mail address."
- **An outcome's error in the job begins `Refused: `,** which is how the entry tells it from what was
  thrown; a thrown one that begins so is kept as `Error: Refused: …`.
- **A decision made again in another's place stops its tries, not its first run,** which each decision has.
- **Asking the live site's entries for less** (`manage=false`, beside `sensitive=false`) keeps the reason
  from someone who may not review entries here. It also stops them deciding or deleting there, which they
  could.

For the stories after it:

- **`747`**: `requiresApproval` is for the type designer too, with `minimumSubmitSeconds` and `maxEntries`.
- **`751`**: an approve handler becomes an `onApproved`, which runs for no spam and not when an approved entry is
  approved again, as a handler does.
- **`752`**: `approved` in `form-entries-routes.ts` goes with the forms' handlers.
