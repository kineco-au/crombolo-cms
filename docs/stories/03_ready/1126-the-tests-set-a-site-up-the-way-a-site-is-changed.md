# 1126 — The tests set a site up the way a site is changed

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** —

## Story

As a developer, I want every test to put its pages, media and types into Main the way a site does, so that closing Main to direct changes doesn't break a thousand tests that weren't about that.

## Context

Part of [`docs/proposals/no-drafts-in-main.md`](../../proposals/no-drafts-in-main.md), found in planning on 2026-12-30 and built first, before `1119` closes Main. About 343 of the 1,076 test files make or publish a page straight in Main through the Management API as their set-up, and 39 already run with `mainWorkspaceOnly` set.

A test's set-up isn't what it tests. One helper makes what a test needs in Main, through a workspace that is published, or through the repositories where a test is below the API. The tests that are about a direct change to Main are another matter: each is rewritten for a workspace or goes, in `1119`, `1123` and `1124`.

## Plan

**The count,** by reading `main` on 2026-12-30 (1,084 test files). A file can be in several rows, and patterns miss what is built from parts, so the run of step 4 has the last word.

| How a test writes what it needs | Files |
|---|---|
| Management API writes of pages, media, Library items, types or code in the file itself | 437, 287 of them never naming a workspace |
| Through a site made in `tests/support/` (`waiting-workspaces`, `workspace-operations`, `operation-site`, `content-site` and others) | 241, 91 of them no other way |
| Repositories that write, below the API | 93, 31 of them no other way |
| Commands with `--publish` or `--to-main` | 49 |
| Any of these | 602 |
| `mainWorkspaceOnly` named | 34 |
| `asBefore669` named in the test itself (more take it from `waiting-options.ts`) | 20 |

**About the write itself,** by name: `main-merge-only`, `covered-*`, `kinds-in-main`, `publish-to-main*`, `publishing*`, `writers-to-main`, `every-change-has-a-place` (`1119`, and `1120` for the commands); `workspace-main-drafts*`, `scheduled-drafts`, `scheduled-release-drafts` (`1123`); `schedule-cleared*`, `scheduled-times-kept` (`1122`); `operation-pairs-*`, `operation-sequences` (`1124`).

1. **The helper,** `tests/support/in-main.ts`. `inMain(h, async (main) => { … }, { accept?, reason? })` opens one workspace, gives `main`, a client of the same shape as `Harness` whose requests carry `Crombolo-Workspace`, and publishes once when the function returns. A set-up is moved by wrapping it and dropping its publish requests. `reason` publishes without approval, for a site with a workflow. Commit it alone, first, so that `1119` to `1124` write their tests with it.
2. **Short forms on it:** `pagesInMain`, `mediaInMain`, `libraryInMain`, `typesInMain`, each taking a list, with the languages and `live` or `down`. What a workspace makes goes live when it is published and can't be taken down in it, so `down` is a second workspace. A page never published can't be made this way any more: that one is written by `DocumentRepository`, in the same file.
3. **The shared sites first,** as they carry 241 files, then the rest by area, in commits that each pass. Tests on repositories alone stay as they are: nothing they call is refused.
4. **The guard is in the harness.** `clientOf` in `harness.ts` sees every request. It refuses a write to Main of an operation in `WORKSPACE_OPERATIONS` unless the site was made with `writesMain: '<story>'`. That option names each file still about a direct change, and `1119`, `1123` and `1124` empty it. Commands don't pass the harness: `1120`'s check for the two flags covers them.
5. **Measured:** the ten slowest files, before and after. One publish for a whole set-up is what keeps the time down.

The setting doesn't refuse blueprints, the dictionary or languages today, so a run with it set finds none of those. The guard does; dictionary set-ups are moved for `918`, and languages are left (`946`).

**What may break:** a test that counts changes, audit entries or versions sees the publish of its set-up. Read the count after the set-up, or write by the repository.

**Order and size.** L. Before everything in this set; step 1 is the first day's work.

## Acceptance criteria

- [ ] The story counts first, from the code: the test files that write to Main as set-up, by how they do it, and those that are about the write itself. The count is in this doc, and corrected from a run with the guard on.
- [ ] One helper in `tests/support/` puts pages, media, Library items and types into Main, live or down, in the languages asked for, and every set-up that wrote to Main directly uses it. It costs a test no more than a tenth more time, measured on the ten slowest files that use it.
- [ ] With `mainWorkspaceOnly` set for the whole suite, what still fails is only what is about a direct change to Main, and each such file is listed here with the story that takes it: `1119`, `1120`, `1122`, `1123` or `1124`.
- [ ] Nothing in `packages/` changes in this story, and the suite passes as it is, on SQLite and Postgres, with the setting off.
- [ ] `docs/testing.md` says how a test sets a site up, and a guard test fails for a new test that writes to Main as set-up another way.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`: it changes tests alone.
