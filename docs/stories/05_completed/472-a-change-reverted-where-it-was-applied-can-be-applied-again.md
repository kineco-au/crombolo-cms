# 472 — A change reverted where it was applied can be applied again

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 439, 457

## Story

As someone moving changes between sites, I want a change a site applied and then reverted to
apply again when it is staged again, so that putting a change back is not the last word on it.

## Context

A target site records each change it applies (`applied_change`, and the run's
`change_key`). `ChangeRepository.held()` counts any of them, whatever the run's status, so a
change applied from elsewhere and since reverted (`status = 'reverted'`) is still "held":
staging it again skips it as already there, and nothing can bring it back. Applying it again
would also have failed on its own: `applied_change.change_key` is the table's key, and a run
takes the change's key as its id.

A change made on the site itself stays held once reverted, as today: the site is where it
came from, and sending it back must not apply it there.

## Acceptance criteria

- [x] **`held()`** holds a change applied from elsewhere only while the run that applied it
      is not reverted; a change made here is held even once reverted.
- [x] **Applying again** records the change against its latest run, and a run whose key is
      taken gets an id of its own, keeping the change's key: applied, reverted and applied
      again any number of times, the latest wins.
- [x] **Tests:** reverted then staged again applies again; three rounds of apply and revert;
      a change made here, reverted and staged back, is still skipped.
- [x] `docs/changes.md` says when a reverted change is held.

## Decided (2026-12-01)

- **A revert that is itself reverted** puts the run it reverted back to `applied`, so the
  change is held again and staged again it is skipped, rather than conflicting with itself.

## Built

- **`ChangeRepository.held()`** holds a change applied from elsewhere only while its run is
  not reverted; one made here stays held once reverted.
- **`begin()`** gives a run whose change key is taken an id of its own, keeping the key;
  **`applied()`** points `applied_change` at the latest run.
- **Reverting a revert** (`changes-api.ts`) sets the reverted run back to `applied`.
- **Tests** (`change-transfer.test.ts`): reverted then staged again applies again; three
  rounds of apply and revert; a change made here, reverted and staged back, is skipped; a
  revert reverted is held again and skipped. The file's `afterEach` takes 30s, as closing
  its sites outlasted 10s under a full Postgres run.
- **Docs:** `docs/changes.md`.
