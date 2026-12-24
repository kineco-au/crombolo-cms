# 797 — The tests a change affects are picked for you

**Epic:** R — Architecture and reliability · **Priority:** should · **Size:** M · **Release:** to be decided
**Depends on:** 796

## Story

As someone building a story, I want one command to run the tests my change is likely to break, so that I
neither run hundreds that cannot fail nor find the one I missed at the end of the release.

## Context

Asked for by the maintainer 2026-12-24. A story runs targeted tests and the full suite runs once at the end
of a release, so whoever builds a story chooses its test files by hand, from 749.

**What a file imports does not say enough.** Counted 2026-12-24, following static imports: a change to
`packages/server/src/server.ts` reaches 507 test files, `documents.ts` 573 and `published-cache.ts` 530,
since most tests start a server. `covered-save.js` in the back office reaches one, as its tests read or
serve it rather than import it.

**What changed together before does.** The history holds, for each source file, the test files that were
changed in the same stories.

## Decisions

Taken as defaults, the maintainer's to change:

1. **A test file is picked** if it:
   - changed on the branch, or is new;
   - imports a changed file and is one of few that do;
   - changed with a changed file in earlier stories, the most often and most recent first;
   - names a changed file's path, as tests that read source do; or
   - is one of a short list kept in the repository that any change can break: generated files, the
     migrations list, the API surface, module boundaries, raw queries.
2. **At most 40 files unless asked for more,** the likeliest kept. It says how many it left out.
3. **It is a help, not a gate.** The full suite still runs at the end of a release, and in CI on each push.
4. **SQLite in docker,** as local runs are. It names the browser and integration files it would pick, and
   does not run them.

## Acceptance criteria

- [ ] `bun run docker:test:affected` picks the files for what changed since `main`, committed or not, and
      runs them as `796` does. `--list` prints each with why, and runs nothing. `--most <n>` changes the limit.
- [ ] It names the browser and integration files a change affects, without running them.
- [ ] Tried on the last 30 finished stories, each against the history before it: how many of the test files
      each story had to change were picked, and how many files a pick holds, are written here. Below nine in
      ten, the rules are looked at again before this is closed.
- [ ] A change only to docs picks the tests that read docs. A change to nothing says so and exits 0.
- [ ] Picking takes under five seconds.
- [ ] Tests of the picking with a history made for them; `docs/testing.md`, and `AGENTS.md`, "Testing", names
      the command.

## Notes

- `scripts/test-first.ts` finds the test files changed since `main`. Its command stays.
- A story merged with `--no-ff` is one merge commit: its whole diff is what changed together. Before that
  practice, a commit is.
- A migration changed 17 to 30 test files at a time, which would tie those to every schema file: a commit
  touching very many files counts for less.
