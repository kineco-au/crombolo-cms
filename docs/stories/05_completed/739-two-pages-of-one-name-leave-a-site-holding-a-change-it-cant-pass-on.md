# 739 — Two pages of one name beside each other leave a site holding a change it can't pass on

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** M
**Depends on:** none

## Story

As someone moving changes between copies of a site, I want a site never to take a change that a
copy with the same history must refuse, so that a conflict is met by whoever made it, when they
make it, and not by whoever moves changes later.

## Context

Asked for by another session, 2026-12-22, seen on 0.107.0. Read against the code the same day.

1. Site A, whose Main takes changes only by a merge: a workspace makes a root page "Team" and
   merges it. Its change is pulled and merged on site B, which then has "Team" under the same key.
2. On A, a second workspace makes another root page "Team", a new key, and merges it. A takes it:
   `POST /document` and the merge both succeed, and Main holds two root pages named "Team". Only a
   copy takes a free name among its siblings (`uniqueName` in
   `packages/data/src/repositories/documents.ts`); a page made or renamed keeps its name.
3. The second change staged on B is a conflict: `"Team" was made here too, as "Team", at the same
   address.` (`sameAddress` in `packages/server/src/change-transfer.ts`, called where the target
   lacks the page's key).

`sameAddress` reads the clash as a page made on B on its own, but the page it meets came from A,
which holds both. A took a change it cannot pass on and said nothing; the person who merged the
second page is told nothing, and whoever moves changes later meets the conflict. Two siblings of
one name also share one address on A itself.

Not yet checked: whether renaming either page in a later change lets both be staged together, or
whether the first conflict stops the set.

## Decisions

Taken 2026-12-22, each asked on its own:

1. **A page made, renamed or moved beside one of the same name takes a free name,** as a copy
   does ("Team (1)"): in Main, in a workspace, and at a merge, where a page Main gained since
   shows. Through the back office, the Management API, the `crombolo content` commands and a
   site import alike.
2. **A site already holding two is named, not changed:** `crombolo upgrade check` lists each pair
   by name and place, and its owner renames one. A test shows the change it holds, staged with
   that rename, passes on.

## Acceptance criteria

- [x] A test first shows today's behaviour: two pages of one name merged on one site, the second's
      change refused on a copy with the same history.
- [x] A page made, renamed or moved beside one of the same name takes a free name, saying so, and
      a site never ends up holding a change that a site with the same history must
      refuse for a page of the same name at the same address, through the back office, the
      Management API, `crombolo content` commands and a merge.
- [x] `crombolo upgrade check` names each pair a site already holds; the old change, staged with
      a rename of one of them, passes on to a copy with the same history.
- [ ] Tests on SQLite and Postgres between two real sites. *Ran on SQLite only; Postgres is left
      to CI.*
- [x] `docs/changes.md`, `docs/workspaces.md` and the release notes.

## Implementation

- **The rule** is `packages/data/src/page-names.ts`, pure, kept by `DocumentRepository` on every
  write: `#create`, `#update`, `move`, `restore`, `rollback`. `keepNames` leaves names as given, for
  what has settled them already: a staged change, a merge, an import, an exact undo. `pagesBelow`
  reads the pages at a place, Main's or as a workspace has them (its own, renamed, moved in, moved
  away, waiting to go). A name is compared in its language, whatever its case; a page in no
  language is beside every language's.
- **Restore and rollback** follow the rule, a restore being a move out of the bin and a rollback of
  a name a rename. Sorting, publishing and a save that leaves the name alone never rename.
- **A move** that renames writes a version of its own (`rename`), published with it where the page was
  live with nothing unpublished and the person may publish it; otherwise a draft.
- **A merge** settles its pages' names against what Main will hold once all of it is done
  (`namesAtMerge`), and its change records the names saved.
- **Between sites** staging keeps every name. `namesMet` in `change-transfer.ts` looks for a clash once
  a change is staged whole, in the workspace as it then is; the page is staged beside the other,
  a conflict, and the merge is refused (`same-address`) until one has another name. Before, the page was
  left out and the merge went without it. A page renamed or moved is held to the same, not only one
  made. What came in one change or file with two of one name keeps both (`together`).
- **An import** gives a page beside one here that its file does not carry a free name (`check.ts`,
  `namesInFile` for one staged); `name-collision` is `auto` for a page. A replace keeps the file's.
- **A change undone** gives back a name a page has since as a free one (`revert.ts`).
- **`upgrade check`** lists the pages from `pagesOfOneName`, reading only.
- **The scratch store** names a page as the real write would, beside the live pages and the visit's.

- **Moved, and published as it is** in the same workspace, a page goes live under the free name it takes: it was given
  to the draft alone, and the change was refused on another site.

**Words a person sees.** `There is already a page called "Team" there, so this one is called "Team
(1)".`, with `in da-DK` after "there" for a language. Staging: `"Team" is at the address of another page
here.` for a page renamed or moved. A merge: `"Team" is at the address of another page here: rename one of them
first.` `upgrade check`: `names    2 pages under /Home are called "Staff": rename one of them (<key>, <key>)`.

**Not done.** `workspace pull --from` brings changes one at a time, so it stops at an old change of a
pair even where a later one renames it: the two are staged together over HTTP (`&into=`), or one of
the pages is renamed on the copy.

**Tests.** `tests/page-names.test.ts` (between two sites, one after the other),
`tests/page-names-cli.test.ts`, and cases in `tests/linked-workspaces.test.ts`,
`tests/content-import.test.ts`, `tests/content-check.test.ts`, `tests/interceptable-scratch.test.ts`. Pages given other names or
expectations where the rule changed what they made: `large-change-sets`, `workspace-designers`,
`content-blueprints-cli`, `content-pages`, `content-workspace-cli`, `node-ref`. The full SQLite suite: 8,240 pass, 30
skipped, 8 failures, of which six were those files' and `keys-per-workspace`'s, since fixed and
passing, and two come from stories before this one (`packaging`: the CLI's manifest does not name
`@crombolo/common`; `settings-list`: `CROMBOLO_KINDS`). Not run: Postgres, the browser suite and
the integration suite.
