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

- [ ] A test first shows today's behaviour: two pages of one name merged on one site, the second's
      change refused on a copy with the same history.
- [ ] A page made, renamed or moved beside one of the same name takes a free name, saying so, and
      a site never ends up holding a change that a site with the same history must
      refuse for a page of the same name at the same address, through the back office, the
      Management API, `crombolo content` commands and a merge.
- [ ] `crombolo upgrade check` names each pair a site already holds; the old change, staged with
      a rename of one of them, passes on to a copy with the same history.
- [ ] Tests on SQLite and Postgres between two real sites.
- [ ] `docs/changes.md`, `docs/workspaces.md` and the release notes.
