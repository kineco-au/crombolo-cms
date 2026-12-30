# 1112 — A page’s time is the same on the other site after a bin or an undo

**Epic:** K — Moving content · **Priority:** must · **Size:** M · **Release:** 0.117.0
**Depends on:** —

## Story

As someone who runs two sites, one taking the other’s changes, I want a page to go live or come down on both or on neither, so that a time left on one site alone doesn’t take a page down there.

## Context

Found on 2026-12-30 by the random sequences with the second site (`1049`), while `1075` to `1077` were built. In no story before this one.

- `mixed`: `Main: bin About`, `Main: time About`. The time never reaches the other site, which says only that the page stays in the bin (seeds 545387363, 777383775).
- `mixed`: `Main: time Old`, `Main: delete Old`, `Main: undo step 2`. The other site keeps the time, so the page would come down there and not here (seed 933385643).

A page's own times go in 0.118.0 ([Main is read only](../../proposals/no-drafts-in-main.md)), and with them this fault. Until then a site of 0.117.0 has them.

## Acceptance criteria

- [ ] A test shows each fault first.
- [ ] Both sequences are kept in `tests/support/operation-sequences-kept.ts` and pass with the second site, on SQLite and Postgres.
- [ ] A time set on a page in the bin, cleared from one, or left by an undo, is on the other site what it is on this one once the change is taken, for a time to go live and a time to come down, in each language.
- [ ] Where the other site can't be given the time, the change is refused or says so, naming the page. It never ends with a time on one site alone unsaid.
- [ ] A random run of ten minutes on SQLite and five on Postgres with the second site finds nothing in times.
- [ ] No new `crombolo` command: it mends ones there are. No operation added to the pairs and sequences of `938`, but the sequences kept.
- [ ] Release notes.
