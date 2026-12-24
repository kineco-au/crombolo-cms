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

- [x] `bun run docker:test:affected` picks the files for what changed since `main`, committed or not, and
      runs them as `796` does. `--list` prints each with why, and runs nothing. `--most <n>` changes the limit.
- [x] It names the browser and integration files a change affects, without running them.
- [x] Tried on the last 30 finished stories, each against the history before it: how many of the test files
      each story had to change were picked, and how many files a pick holds, are written here. Below nine in
      ten, the rules are looked at again before this is closed.
- [x] A change only to docs picks the tests that read docs. A change to nothing says so and exits 0.
- [x] Picking takes under five seconds.
- [x] Tests of the picking with a history made for them; `docs/testing.md`, and `AGENTS.md`, "Testing", names
      the command.

## Implementation

`scripts/test-affected.ts` picks on the host; `affected()` is the picking, over a change, the history and the
files' text. Each test gets a score from:

- what changed with the same files before, a story's commits taken as one by the number in their messages. It counts
  half as much every 30 stories, and less for one that changed many tests. A new file goes by others new in its folder;
- the names and quoted text the changed lines share with the test, most for those taken away;
- importing a changed file, naming it, or being called as it is, each more where few do;
- how often the test changes at all;
- for a new migration, naming the one that was last, as a test that rewinds the database does.

Tests changed on the branch come first, then the five in `ALWAYS`. The shared words are beyond the rules in
"Decisions": without them the 126 older stories below fell from 86% to 77%, a story on average. A likeliness too small to
matter is not picked, so a small change runs fewer than 40.

### The trial

Each story was picked for from the files it changed outside `tests/`, with the history and the files as they were
before its first commit. Counted are the unit tests it then changed that were there already; the 48 that the last 28
made themselves cannot be picked. Of those 30, one changed no older test and two were one commit, which leaves 28.

| Stories | Picked, at 40 | A story on average | At 100 | Could be, at 40 |
| --- | --- | --- | --- | --- |
| The last 30 (28) | 209 of 492, 42% | 61% | 322, 65% | 324, 66% |
| The 80 before, which the weights were set on (72) | 387 of 472, 82% | 89% | 437, 93% | 472 |
| The 70 before those (54) | 319 of 524, 61% | 82% | 399, 76% | 451, 86% |

**Below nine in ten.** The rules were looked at again and changed little. The maintainer accepted the
figure 2026-12-24: it is a help, and the whole suite is still what a release is held to. A pick held 39 files on average, 13 to 40.

- Three stories needed more tests than a pick holds: `794` (142), `793` (81) and `752` (65). Without them it is 126 of
  204, 62%. The 20 stories that changed ten or fewer: 49 of 83, 59%.
- Missed of the last 30, by name: workspaces and approvals 78 of 116, the command line's 40 of 57, the back office's
  16 of 31, forms 14 of 53, those that undo migrations 11 of 38, others 124 of 197.
- The first measure of the last 30, before anything was changed for it, was 184 of 492 (37%). It missed 33 of the 38
  that undo migrations, so the rule for a new migration was added. It raised both older sets too (370 to 387, 313 to
  319), but the 42% is no longer a measure on stories never looked at.
- Tried on the older stories and dropped, for a point or less either way or worse: likeness to whole earlier stories, tests that
  change together, other weights (fitted on half and tried on the other half), a slower or faster fading of history,
  rarer words only.
- Browser files, the eight likeliest: 25 of 53. Integration files: 25 of 35.

**Story `795`'s two misses would not have been picked:** `content-pages` came 104th and `cli-seed` 308th. Its third
test, `seed`, came 11th.

The command's own first run, 2026-12-24: 40 files in 49 seconds, 1000 passed, 3 skipped and 2 failed, both on words
`794` changed and not on this story.

Picking takes 0.6 to 0.8 seconds here; for the largest of these stories, 228 files changed, 1.1 beside reading the files.

## Notes

- `scripts/test-first.ts` finds the test files changed since `main`. Its command stays.
- A story merged with `--no-ff` is one merge commit: its whole diff is what changed together. Before that
  practice, a commit is.
- A migration changed 17 to 30 test files at a time, which would tie those to every schema file: a commit
  touching very many files counts for less.
