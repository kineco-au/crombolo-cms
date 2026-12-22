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

Open, to be asked before building:

1. **Where it is stopped:** a page made, renamed or moved beside one of the same name takes a free
   name, as a copy does, in a workspace and at its merge (where a page Main gained since shows)
   (proposed); or it is refused there, naming the other page; or staging stops calling it a
   conflict when the source itself holds the page it meets.
2. **A site already holding two:** how the change it holds is passed on, and whether
   `crombolo upgrade check` names the pairs.

## Acceptance criteria

- [ ] A test first shows today's behaviour: two pages of one name merged on one site, the second's
      change refused on a copy with the same history.
- [ ] Per decision 1, a site never ends up holding a change that a site with the same history must
      refuse for a page of the same name at the same address, through the back office, the
      Management API, `crombolo content` commands and a merge.
- [ ] Per decision 2, what a site already holding two does.
- [ ] Tests on SQLite and Postgres between two real sites.
- [ ] `docs/changes.md`, `docs/workspaces.md` and the release notes.
