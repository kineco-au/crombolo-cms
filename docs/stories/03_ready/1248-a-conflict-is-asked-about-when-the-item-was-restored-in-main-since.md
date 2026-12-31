# 1248 — A conflict is asked about when the item was restored in Main since

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want to be asked before my change replaces somebody else's, so that nobody's work goes without a person having chosen it.

## Context

Found 2026-12-31 by six minutes of random sequences on SQLite, seed 145165766, for media. It fails the same without the story that was being built. It isn't traced.

Two workspaces rename *Deep*, and one of them moves it too. *Deep* is deleted in Main. The first workspace is published, its change going to the item in the recycle bin. The second's publish asks which name to keep, is answered, and is then refused, as *Deep* is in the recycle bin. *Deep* is restored in Main. The second is published again, and nothing is asked.

The rules of the sequences say that a conflict answered at a publish that was then refused isn't expected again while Main has the item as it was (`1051`, `docs/testing.md`). Here Main has restored it since.

## Plan

1. **Tell fault from rule.** See whether the answer of the refused publish was kept and used, and whether the name the person chose over is still the one Main has. If both hold, nobody's work went unasked and the rule is wrong. If a name was replaced that nobody was asked about, the site is.
2. **Where the site is wrong,** a test that fails, then the mend. **Where the rule is wrong,** the rule, with why written here.

## Acceptance criteria

- [ ] It is said here whether the site or the rule was wrong, and what shows it.
- [ ] A name or value of Main's that nobody has chosen over isn't replaced by a publish without being asked about, after the item was deleted and restored too. A test shows any fault first.
- [ ] The sequence passes and is off `tests/support/operation-pairs-waiting.ts`, and stays as a test, on SQLite and Postgres.
- [ ] No operation is added, so nothing joins the pairs and sequences of `938`, and no new `crombolo` command.
- [ ] Release notes, if the site changed.
