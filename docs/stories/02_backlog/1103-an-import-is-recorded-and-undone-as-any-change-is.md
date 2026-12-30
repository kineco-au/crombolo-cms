# 1103 — An import is recorded and undone as any change is

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1102, 1095

## Story

As someone who imported the wrong thing, I want to undo it as I would undo anything else published, so that there is one undo to learn and one that is mended when a fault is found.

## Context

Asked for by the maintainer, 2026-12-30, after [one place for each rule](../../proposals/one-place-for-each-rule.md): the other places where one thing is done by two pieces of code. Found from the sizes of the files and the stories of 0.117.0, not from the code read line by line, which is why a reading comes first.

`1102` sets the two undos side by side. `1095` leaves an import with one plan, whichever way it is applied. This story records what that plan did as a change, and undoes it with the undo of changes.

What it takes away is a second set of records and a second undo, not a command: `crombolo site revert` stays, and does what `crombolo revert` does for the import's change.

## Acceptance criteria

- [ ] An import, staged or straight to Main, on this site or from another, leaves a change that *Changes* lists and `crombolo revert` undoes.
- [ ] `crombolo site revert` undoes the same change by the same code, and its answers, exit codes and `-o json` are as they were, but where `1102` marks a difference not meant.
- [ ] An import made before the upgrade is still undone: its records are read as they are, or a migration moves them, whichever `1102` shows is less.
- [ ] An undo cut short is finished through the journal of `1097`, as `1064` has it now.
- [ ] The tests of both undos pass, changed only where `1102` marks a difference not meant.
- [ ] The pairs and the kept sequences of `938` and `1049` pass on SQLite and Postgres, and a random run of twenty minutes on each finds nothing.
- [ ] `packages/transfer/src/revert.ts` is gone or is what reads the imports of earlier releases, and `docs/changes.md` and `docs/content-transfer.md` say there is one undo.
- [ ] No new `crombolo` command. The undo of an import joins the pairs and sequences of `938` as the undo of a change, where it is tried apart now.
