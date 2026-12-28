# 987 — A user group arrives with the places it works in

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.117.0
**Depends on:** —

## Story

As an administrator, I want a group I move to another site to reach the same places, so that its people don’t sign in to nothing.

## Context

Found by the reading of `942`, 2026-12-28, and confirmed in the code a second time. Not yet reproduced.

A group with all of the pages or media has no start page to name, so the file says none, and it is read as *no access* (`exportPeople` in `packages/transfer/src/people-apply.ts`). Where it starts in the Library isn’t carried at all. A start page this site lacks becomes none too. Nothing says so. `393` wants a group to do what it could before, no more and
no less.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A group arrives with all, one place or none for pages, media and the Library, as it had.
- [ ] A start page this site lacks gives no access, and is named by the check.
- [ ] A file from an earlier release, which can’t tell all from none, gives none and says so.
- [ ] Nobody gives a group more by importing it than they could by editing it.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
