# 967 — Workspaces published together keep each other’s work

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who publishes several workspaces at once, I want to be told where one undoes another, so that nobody’s edits go without a word.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

Each workspace is checked against Main before anything is written. After the first, each is planned again, and of what that finds only the access findings and three kinds are read (`ASKED_AGAIN` in `packages/content/src/workspace-merge-run.ts`). Conflicts aren’t.

- **One edits a page and the other deletes it:** the edits are published and deleted in one go, or never arrive, and the answer is success. `913` closed only an edit after the page was put in the bin.
- **Both move a page, or both set its times:** the last wins. **One takes it down and the other publishes it:** nothing is said.

Published one after the other, or in a release, each is refused or asked about. `docs/workspaces.md` promises the same here.

## Acceptance criteria

- [x] A test shows each fault first, committed failing.
- [x] Publishing several together refuses or asks whatever publishing them one after the other in that order would, naming both workspaces, and writes nothing.
- [x] It covers edits, deletions, the bin, moves, orders, times, live and not live, for pages, media, Library items and the dictionary.
- [x] The preview says it before anyone presses Publish. `crombolo workspace publish "A,B"` says the same.
- [x] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.

## Implementation

**What the failing test showed** (`tests/published-together.test.ts`): every pair of an edit, the bin, a deletion, a move, an order, a taking down and a time is tried on one item, first together and then one after the other. For pages, media and Library items the second is refused or asked about after an edit then the bin or a
deletion, after the bin then a deletion, a move or an order, after a deletion then an edit, a move or a taking down, and after two moves; two times ask too. Together, every one of these was published and said nothing. An edit after the bin was asked about since `913`, and the dictionary was refused, but
neither named the first workspace. `crombolo workspace publish "Edits,Tidy"` said it would publish both.

**One check, run again** (`runWorkspaceMerge` in `workspace-merge-run.ts`). There was already a second plan of each workspace after the first, made inside the transaction with the earlier ones written. It is now held to `mergeBlockersOf`, everything a publish alone is held to, and to the check of times. The list of kinds
asked again (`ASKED_AGAIN`) is gone. No more of the site is read than before.

**Which workspace did it** (`madeBy`): those before it that touched the item, or all of them where that can't be told. A file or the dictionary is planned a second time without the others, only once it is refused, to tell whether they are why.

**In a release** what was settled between its workspaces stays settled, a deletion included. Someone who may open only one of the two is not told the other's name.

**Not refused either way:** two orders of the same pages, where the last one stands, and an edit beside a taking down. **Refused together only:** a time held for a page an earlier one deletes. One after the other, the time goes with its page.
