# 1077 — Who may see a page goes with it to the other site

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.117.0
**Depends on:** 1049

## Story

As somebody with pages for members, I want them to be for members on every copy of the site, so that nobody reads them without signing in.

## Context

Found by the second site of `1049`, 2026-12-30, by random runs, and reproduced by the sequences kept for it on SQLite and Postgres.

- **A members-only page copied** is open to anyone on the other site.
- **Made for members and put in the bin by one change:** the rule is lost there, so the page is open to anyone once it is taken out.
- **Made for members, and the page they sign in on deleted by the same change:** *could not be staged here*, with no reason a person could act on.

`tests/support/operation-second-waiting.ts` holds each fault with its fewest steps, under this story's number. The code is `packages/server/src/change-transfer.ts` unless said otherwise. Where the cause is given it was read in the code, not proven.

## Acceptance criteria

- [ ] A test shows each fault first, committed failing.
- [ ] A copy of a page for members is for the same members on the other site, in one change and in a workspace taken while open.
- [ ] A rule set by a change that also bins the page is there when the page is taken out of the bin.
- [ ] Where the rule can't be put there, the page is not made public: it is refused, naming the page and why.
- [ ] The release notes carry it under `### Security`, with how to find a page already carried without its rule, if one can be found.
- [ ] Each sequence kept for these passes and is off the list, and stays as a test.
- [ ] The rules of what may differ (`tests/support/whole-site.ts`) are not loosened to get there; one that is wrong is put right here, with why.
- [ ] No operation is added; the pairs and sequences of 938 already carry these to a second site.
- [ ] No new `crombolo` command. The docs say so where they describe it, with tests on SQLite and Postgres and release notes.
