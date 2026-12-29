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

- [x] A test shows each fault first, committed failing.
- [x] The undo puts the page back live, or names it where it can't.
- [x] The check finds no damage in what a person did by hand, and the row is right or the check is.
- [x] The third is settled with a kept sequence, and the wrong one of the two put right.
- [x] Each sequence kept for these passes and is off the list, and stays as a test.
- [x] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [x] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing tests showed.** All three held. The five kept sequences failed (the third for pages and media), and two of the three tests in `tests/undo-in-the-bin.test.ts`; the third there guards against saying too much.

**Taken down, what it is in binned, and the take-down undone: named.** A page in the recycle bin can't be live, and the record of the binning, which its own undo reads, truthfully says that the page wasn't. So the undo names it, before and after: *Not live again, as it is in the recycle bin: "…". Publish it once it is out.*
The bin leaves marked which version each language served, and taking a page down clears that mark. `servedBeforeBin` (`packages/data/src/repositories/documents.ts`) reads the marks, so a page the change left live as it was isn't named.

**Deleted for good out of a binned branch: the row was wrong, not the check.** To keep what is deleted, the delete reads it as it was served before it was binned (`readAsServed`). It marked every page of the branch as live for that, and took the mark off the languages of only the deleted item and what is below it. Now only those are marked.
A row an earlier release left wrong goes with a restore or a deletion of the branch. The release note says so. No migration was made for it.

**Moved into what another workspace had binned (seed 130700): the rule was wrong,** and `1071` isn't the cause: the sequence failed the same with that built. The workspace moves Deep into Target, and Main bins Target: Deep is in the bin there, with what it was moved into. The workspace takes Target out, and Deep comes with it.
Undoing that puts both back as they were, which a test compares with how Deep stood before. The rule had Target go back and Deep stay out, in something that is in the bin. `undoneThere` (`tests/support/operation-pairs.ts`) now has it go along, as it already had it come along the other way.
It says where Deep has to be, so no more may differ than before; `whole-site.ts` is unchanged.

**Operations of `938`:** none is new. The sequences are in `operation-sequences-kept.ts` and off the list of what waits.
