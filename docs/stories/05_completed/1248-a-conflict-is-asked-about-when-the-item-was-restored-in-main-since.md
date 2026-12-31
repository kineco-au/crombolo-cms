# 1248 — A conflict is asked about when the item was restored in Main since

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an editor, I want to be asked before my change replaces somebody else's, so that nobody's work goes without a person having chosen it.

## Context

Found 2026-12-31 by six minutes of random sequences on SQLite, seed 145165766, for media. It fails the same without the story that was being built. It isn't traced.

Two workspaces rename *Deep*, and one of them moves it too. *Deep* is deleted in Main. The first workspace is published, its change going to the item in the recycle bin. The second's publish asks which name to keep, is answered, and is then refused, as *Deep* is in the recycle bin. *Deep* is restored in Main. The second is published again, and nothing is asked.

The rules of the sequences say that a conflict answered at a publish that was then refused isn't expected again while Main has the item as it was (`1051`, `docs/testing.md`). Here Main has restored it since.

## Implementation

**The site was right, and the rule was wrong.** Followed step by step, for media and for pages:

- The refused publish asked which name to keep, Main's being *Changed 2*, and was answered with the workspace's. The answer is kept: the workspace's change is from then on one made to *Changed 2*.
- Restored in Main, *Deep* is *Changed 2* still. The second publish replaces the name the person chose over, so nobody's work went unasked.

The rule dropped the answer because it compared the whole item, and *Deep* was no longer in the recycle bin. It now remembers each field asked about with what Main had there, and the answer counts while Main has that (`answersNow` in `tests/support/operation-rules.ts`). It is narrower too: an answer about the name no longer excuses another field of the same item that nobody was asked about.

`tests/operation-rules.test.ts` holds it, for a page answered about while in the recycle bin and then restored: published without being asked again; named again in Main, it is asked about again; and where nobody is asked then, that is said as a fault. The sequence is kept in `tests/support/operation-sequences-kept.ts`. The site didn't change, so there is no release note.

## Acceptance criteria

- [x] It is said here whether the site or the rule was wrong, and what shows it.
- [x] A name or value of Main's that nobody has chosen over isn't replaced by a publish without being asked about, after the item was deleted and restored too. A test shows any fault first.
- [x] The sequence passes and is off `tests/support/operation-pairs-waiting.ts`, and stays as a test, on SQLite and Postgres.
- [x] No operation is added, so nothing joins the pairs and sequences of `938`, and no new `crombolo` command.
- [x] Release notes, if the site changed.
