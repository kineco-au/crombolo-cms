# 1084 — An undo brings a page back live, and a deletion out of the bin leaves the rest whole

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** 1049

## Story

As an editor, I want an undo to put a page back as it was, so that I needn't look whether visitors can see it.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **Taken down, what it is in binned, and the take-down undone:** the page isn't live again once out of the bin, and the undo doesn't say so (`change-undo.ts`).
- **An item deleted for good out of a binned branch:** `crombolo content check` says another there is damaged. It goes once the branch is restored.
- **Moved by a workspace into what another workspace had binned:** `mixed` seed 130700, on media: `one workspace: move Deep`, `another: bin Target`, `another: go live`, `one workspace: move Target`, `one workspace: undo Target`. Deep ends in the bin where the rule of `938` has it out. Whether Crombolo or the rule is wrong is to be found out; `1071` is close to it.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

These are on one site alone.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] The undo puts the page back live, or names it where it can't.
- [ ] The check finds no damage in what a person did by hand, and the row is right or the check is.
- [ ] The third is settled with a kept sequence, and the wrong one of the two put right.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
