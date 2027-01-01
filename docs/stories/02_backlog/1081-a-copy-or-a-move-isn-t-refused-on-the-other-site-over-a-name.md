# 1081 — A copy or a move isn't refused on the other site over a name

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.120.0
**Depends on:** 1049, 1119, 1123, 1124

## Story

As an editor, I want a page I copied to arrive like any other, so that I needn't rename it first.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **A Library item copied beside itself** is refused as at the same address. Library items have none.
- **A page or media item moved or copied** beside one of its name is refused there, though the first site took it.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

**Moved to 0.118.0 by the maintainer, 2026-12-30,** with the rest of what was not started, so that 0.117.0 goes out. Until it is fixed the release notes of 0.117.0 say what is known.

## Plan

**In the code today** (`packages/server/src/change-transfer.ts`, read and not run)

- `stagePage` asks `sameAddress` of anything made that isn't a page. Media and Library items have no address, and a site takes two of one name, so the question is wrong for both.
- **Pages** are asked once all are staged (`namesMet`), by `739`: two pages of one name beneath one parent are a conflict unless both came with the change.
- Two of the three kept page sequences rename a page in a draft in Main. After `1119` there is none. The third, a move undone beside a copy, is then a publish, which gives the page a free name (`namesAtMerge`).
- So for pages it is left with two of one name that a site has already: from an import, or from before the upgrade.

**What is changed, in order**

1. `sameAddress` is asked of blueprints only.
2. A page that is made, moved or renamed names those beside it that had its name on the first site (`beside`, their keys). `namesMet` leaves those out. Any other page of that name is a conflict, as now.
3. Leave step 2 out if, once `1119` and `1124` are in, no sequence and no import can bring two pages of one name about. Say here which it was.

**Tests.** The kept sequences, off the list, failing first, with the page ones as `1124` has them. `tests/change-names-carried.test.ts`: a media item and a Library item of a name there already; a page made there by hand at the same address, still a conflict. Both databases.

**What may break.** An import still asks a person about a media or Library item of a name in use (`name-collision`, `docs/content-transfer.md`): that is another question, and stays. A change from 0.117.0 has no `beside`, and is asked as now.

**Goes after** `1119` and `1124`; it shares no function with `1078` to `1080` but `stagePage`. Before `1090`.

**Size:** S.

**From `1119` on,** the kept sequence *a move undone beside a copy of one name* is no longer refused over the name: by reading, since `7b8e5c29a`, as the undo's publish gives the page a free name. It was not run commit by commit. It still waits, for `1079`: what the undo puts back goes last on the other site.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] What the first site took is taken by the second where the same things are beside it, named as the first named it.
- [ ] Two pages that would answer at one address there are still a conflict (`739`).
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
